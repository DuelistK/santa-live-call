// 통화 종료 직후 전체 대화록을 DeepSeek으로 1회 경량 JSON 요약해 부모님용 AI 비밀 리포트를 생성하는 API
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getExistingSessionUser } from "@/lib/auth";
import type { GiftWishDetail, MissionPromiseStatus } from "@/types/santa";

const AI_SUMMARY_TIMEOUT_MS = 8500;
const RATE_LIMIT_COOLDOWN_MS = 4000;
const recentCallsByKey = new Map<string, number>();

const ALLOWED_CONFIDENCE = new Set<GiftWishDetail["confidence"]>(["high", "medium", "low"]);
const ALLOWED_PROMISE_STATUS = new Set<MissionPromiseStatus>([
  "committed",
  "hesitant",
  "not_discussed",
]);

function cleanLine(raw: unknown, maxLen: number, fallback = ""): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.replace(/[\r\n\t\x00-\x1f\x7f]+/g, " ").trim().slice(0, maxLen);
  return cleaned || fallback;
}

/** 3글자 한글 이름이면 성을 빼고 이름만 전달해 아동 개인정보 노출을 최소화한다 */
function extractFirstNameForPrompt(rawName: string): string {
  const trimmed = cleanLine(rawName, 20);
  if (!trimmed || trimmed === "우리 아이" || trimmed === "착한 어린이") return "우리 아이";
  if (trimmed.length === 3 && /^[가-힣]{3}$/.test(trimmed)) {
    return trimmed.slice(1);
  }
  return trimmed;
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const stripped = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    const direct = JSON.parse(stripped);
    if (direct && typeof direct === "object" && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    // fallback: 첫 '{' ~ 마지막 '}' 구간 파싱 시도
  }
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const sliced = JSON.parse(stripped.slice(start, end + 1));
      if (sliced && typeof sliced === "object" && !Array.isArray(sliced)) {
        return sliced as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

interface SummarizeBody {
  childName?: string;
  childAge?: string;
  praise?: string;
  mission?: string;
  giftHint?: string;
  detectedGifts?: string[];
  transcript?: Array<{ speaker?: string; text?: string }>;
}

export async function POST(req: NextRequest) {
  try {
    const user = await getExistingSessionUser(req);
    if (process.env.NODE_ENV === "production" && !user?.isMember) {
      return NextResponse.json(
        { enhanced: false, code: "LOGIN_REQUIRED", error: "보호자 로그인 후 이용할 수 있어요." },
        { status: 401 }
      );
    }

    const rateKey = user?.id || "local-dev";
    const now = Date.now();
    const lastTs = recentCallsByKey.get(rateKey) || 0;
    if (now - lastTs < RATE_LIMIT_COOLDOWN_MS) {
      return NextResponse.json({ enhanced: false, code: "RATE_LIMITED" }, { status: 429 });
    }
    recentCallsByKey.set(rateKey, now);
    if (recentCallsByKey.size > 500) {
      for (const [k, ts] of recentCallsByKey) {
        if (now - ts > 60_000) recentCallsByKey.delete(k);
      }
    }

    const apiKey = process.env.DEEPSEEK_API_KEY || "";
    if (!apiKey || apiKey.startsWith("your_")) {
      console.warn("[report/summarize] 건너뜀: DEEPSEEK_API_KEY 미설정");
      const res = NextResponse.json({ enhanced: false, code: "AI_NOT_CONFIGURED" });
      return user ? attachSessionCookie(res, user) : res;
    }

    const body = (await req.json()) as SummarizeBody;
    const rawTurns = Array.isArray(body.transcript) ? body.transcript : [];
    const turns = rawTurns
      .slice(-40)
      .map((t) => ({
        speaker: t?.speaker === "child" ? "아이" : "산타",
        text: cleanLine(t?.text, 240),
      }))
      .filter((t) => Boolean(t.text));

    if (turns.length < 2) {
      const res = NextResponse.json({ enhanced: false, code: "SHORT_TRANSCRIPT" });
      return user ? attachSessionCookie(res, user) : res;
    }

    const displayName = extractFirstNameForPrompt(body.childName || "");
    const ageNum = parseInt(String(body.childAge || "").trim(), 10);
    const safeAge = Number.isFinite(ageNum) && ageNum >= 0 && ageNum <= 15 ? String(ageNum) : "6";
    const mission = cleanLine(body.mission, 160, "스스로 약속 잘 지키기");
    const giftHint = cleanLine(body.giftHint, 100, "크리스마스 깜짝 선물");
    const fallbackGifts = Array.isArray(body.detectedGifts)
      ? body.detectedGifts.slice(0, 5).map((g) => cleanLine(g, 40)).filter(Boolean)
      : [];

    const dialogueText = turns.map((t) => `${t.speaker}: ${t.text}`).join("\n");

    const systemPrompt = `너는 산타할아버지와 아이의 실시간 영상통화 대화록을 부모님께 따뜻하고 실용적으로 정리해 주는 '산타 비밀 리포트' 작성 도우미야.
반드시 아래 키만 포함한 순수 JSON 객체 하나만 출력해 (마크다운 코드블록, 설명 텍스트 금지).

{
  "detectedGifts": ["가장 구체적인 선물명1", "선물명2"],
  "giftDetails": [
    {
      "name": "구체적인 선물명 (예: 슈팅스타 하츄핑 하우스)",
      "priority": 1,
      "confidence": "high" | "medium" | "low",
      "reason": "아이가 이 선물을 원한다고 말한 이유나 맥락 1문장 (해요체, 없으면 빈 문자열)"
    }
  ],
  "childMood": "아이의 감정 2~8자 (예: 설렘 가득, 수줍지만 다정, 신나서 재잘재잘)",
  "childReactionTag": "대화 태도 2~10자 (예: 또박또박 대화, 활발한 티키타카, 조용히 경청)",
  "promiseStatus": "committed" | "hesitant" | "not_discussed",
  "missionPromise": "부모가 부탁한 약속에 대해 아이가 실제로 어떻게 답했는지 1~2문장(90자 이내, 해요체)",
  "conversationSummary": "실제 대화 흐름과 핵심 에피소드를 부모에게 전하는 2~3문장(180자 이내, 해요체)",
  "santaComment": "산타할아버지가 아이에게 남기는 따뜻한 한마디 1~2문장(110자 이내, 인자한 할아버지 말투 '~단다/~구나', 물결표 금지)",
  "highlightQuote": "대화록 속 아이의 실제 발화 중 가장 귀엽거나 인상 깊은 한 문장 원문 그대로 (아이 발화가 없거나 짧으면 빈 문자열)",
  "nextCallHook": "다음 통화 때 산타가 꺼내면 아이가 깜짝 놀랄 이어가기 떡밥 1문장(110자 이내, 해요체)"
}

작성 규칙:
- 대화록에 없는 사실을 지어내지 마. 아이가 말한 선물명·이유·약속만 근거로 써.
- 아이가 선물을 명확히 말했으면 confidence="high", 지나가듯 언급했으면 "medium", 대화에서 선물이 안 나와 부모 힌트를 참고했다면 "low"로 표시해.
- giftDetails는 최대 3개, priority는 1부터 순서대로.
- highlightQuote는 반드시 대화록의 '아이:' 발화 안에서 고르고 없는 말을 꾸며내지 마.
- 이모지는 넣지 마.`;

    const userPrompt = `[참고 정보]
- 아이 호칭: ${displayName} (${safeAge}세)
- 부모가 부탁한 약속(미션): ${mission}
- 부모 선물 힌트: ${giftHint}
- 실시간 1차 감지 키워드: ${fallbackGifts.join(", ") || "없음"}

[실제 통화 대화록]
${dialogueText}`;

    const model = process.env.DEEPSEEK_MODEL || "deepseek-flash";
    const baseUrl = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AI_SUMMARY_TIMEOUT_MS);

    let parsed: Record<string, unknown> | null = null;
    try {
      const dsRes = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          thinking: { type: "disabled" },
          temperature: 0.35,
          max_tokens: 750,
          stream: false,
        }),
        signal: controller.signal,
      });

      if (!dsRes.ok) {
        console.warn(`[report/summarize] DeepSeek 실패: HTTP ${dsRes.status} (model=${model}, turns=${turns.length})`);
      } else {
        const json = (await dsRes.json()) as {
          choices?: { message?: { content?: string | null } }[];
        };
        const content = json.choices?.[0]?.message?.content || "";
        parsed = extractJsonObject(content);
        if (!parsed) {
          console.warn(`[report/summarize] JSON 파싱 실패 (turns=${turns.length})`);
        }
      }
    } catch (err) {
      console.warn(
        "[report/summarize] 요청 실패:",
        err instanceof Error ? `${err.name} ${err.message}` : "unknown"
      );
    } finally {
      clearTimeout(timer);
    }

    if (!parsed) {
      const res = NextResponse.json({ enhanced: false, code: "AI_SUMMARY_FAILED" });
      return user ? attachSessionCookie(res, user) : res;
    }

    const giftDetails: GiftWishDetail[] = Array.isArray(parsed.giftDetails)
      ? parsed.giftDetails
          .slice(0, 3)
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
          .map((item, idx): GiftWishDetail => {
            const confRaw = String(item.confidence || "medium") as GiftWishDetail["confidence"];
            return {
              name: cleanLine(item.name, 40),
              priority: Math.max(1, Math.min(3, Math.floor(Number(item.priority) || idx + 1))),
              confidence: ALLOWED_CONFIDENCE.has(confRaw) ? confRaw : "medium",
              reason: cleanLine(item.reason, 160) || undefined,
            };
          })
          .filter((d) => Boolean(d.name))
      : [];

    const detectedFromAi = Array.isArray(parsed.detectedGifts)
      ? parsed.detectedGifts.slice(0, 5).map((g) => cleanLine(g, 40)).filter(Boolean)
      : [];
    const mergedGifts = Array.from(
      new Set([
        // low는 대화에 나오지 않아 보호자 힌트를 참고한 것이라 '말한 선물'에 넣지 않는다
        ...giftDetails.filter((d) => d.confidence !== "low").map((d) => d.name),
        ...detectedFromAi,
        ...fallbackGifts,
      ])
    ).slice(0, 5);

    const promiseRaw = String(parsed.promiseStatus || "") as MissionPromiseStatus;
    const promiseStatus: MissionPromiseStatus = ALLOWED_PROMISE_STATUS.has(promiseRaw)
      ? promiseRaw
      : "not_discussed";

    const summaryPayload = {
      detectedGifts: mergedGifts,
      giftDetails: giftDetails.length > 0 ? giftDetails : undefined,
      childMood: cleanLine(parsed.childMood, 20) || undefined,
      childReactionTag: cleanLine(parsed.childReactionTag, 24) || undefined,
      promiseStatus,
      missionPromise: cleanLine(parsed.missionPromise, 220),
      conversationSummary: cleanLine(parsed.conversationSummary, 400),
      santaComment: cleanLine(parsed.santaComment, 260).replace(/[~"“”]/g, ""),
      highlightQuote: cleanLine(parsed.highlightQuote, 160).replace(/^["“]|["”]$/g, "") || undefined,
      nextCallHook: cleanLine(parsed.nextCallHook, 160) || undefined,
    };

    const res = NextResponse.json({
      enhanced: true,
      summary: summaryPayload,
    });
    return user ? attachSessionCookie(res, user) : res;
  } catch (err) {
    console.error("POST /api/report/summarize error:", err instanceof Error ? err.name : "unknown");
    return NextResponse.json({ enhanced: false, code: "INTERNAL_ERROR" }, { status: 500 });
  }
}
