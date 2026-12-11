// 산타 편지 송수신 및 PostgreSQL 저장 API (회원 전용 · 이용권의 편지 횟수 차감 · 편지지 등급 확인 · AI 답장)
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getExistingSessionUser } from "@/lib/auth";
import { DatabaseError, generateId, getDb, lockUserForUpdate, runInTransaction } from "@/lib/db";
import { consumeLetterCreditTx, recomputeUserBalanceTx } from "@/lib/payments/service";
import { SantaLetterRecord } from "@/types/commerce";
import { hasCurrentTermsAgreement, termsAgreementRequiredResponse } from "@/lib/terms";

/** 편지지별 필요한 등급: 0 클래식(모든 편지) · 1 황금 왁스실(10분권 이상) · 2 오로라 특급(30분권) */
const THEME_RANK: Record<string, number> = {
  classic: 0,
  aurora_gold: 1,
  winter_royal: 2,
};

const AI_REPLY_TIMEOUT_MS = 8000;
const MAX_REPLY_CHARS = 300;

/** 받침이 있는 이름이면 true (예: 서준 → true, 지우 → false) */
function hasFinalConsonant(word: string): boolean {
  const last = word.charCodeAt(word.length - 1);
  if (last < 0xac00 || last > 0xd7a3) return false;
  return (last - 0xac00) % 28 !== 0;
}

/** AI 답장을 못 받았을 때 쓰는 고정 답장 */
function buildFallbackReply(childName: string, message: string): string {
  const safeName = childName && childName !== "우리 아이" ? childName : "착한 어린이";
  const batchim = hasFinalConsonant(safeName);
  if (message.includes("선물") || message.includes("갖고") || message.includes("받고")) {
    return `호호호, 우리 ${safeName}${batchim ? "이가" : "가"} 보낸 정성스러운 편지를 북극 우체통에서 방금 받아 보았단다. 네가 적어준 소중한 소원은 할아버지의 황금 마법 수첩에 꾹꾹 눌러 적어두었어. 크리스마스까지 따뜻하고 건강하게 지내고 있거라!`;
  }
  if (message.includes("루돌프") || message.includes("썰매")) {
    return `허허허, ${safeName}${batchim ? "아" : "야"} 안녕! 방금 편지를 읽어주니 루돌프가 반짝이는 코를 흔들며 아주 반가워하더구나. 눈 오는 밤하늘을 달려 꼭 만나러 갈 테니 기대하고 있으렴.`;
  }
  return `호호호, 사랑하는 ${safeName} 어린이에게. 네 따뜻한 마음이 담긴 편지 덕분에 북극 산타 마을이 포근해졌단다. 오늘도 씩씩하고 다정하게 지내는 모습을 할아버지가 늘 응원하고 있단다. 메리 크리스마스!`;
}

/** DeepSeek으로 편지마다 다른 산타 답장을 만든다. 키가 없거나 실패·시간 초과면 null */
async function generateAiReply(childName: string, childAge: string, message: string): Promise<string | null> {
  const apiKey = process.env.DEEPSEEK_API_KEY || "";
  if (!apiKey || apiKey.startsWith("your_")) {
    console.warn("[letters] AI 답장 건너뜀: DEEPSEEK_API_KEY 미설정");
    return null;
  }
  // 백엔드 산타(agent.py)와 같은 업체·모델 이름을 쓴다
  const model = process.env.DEEPSEEK_MODEL || "deepseek-flash";
  const baseUrl = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");
  const cleanedName = childName.replace(/[\r\n\t\x00-\x1f\x7f]+/g, " ").trim().slice(0, 30);
  const name = cleanedName && cleanedName !== "우리 아이" ? cleanedName : "";
  const ageNum = parseInt(String(childAge).trim(), 10);
  const safeAge = Number.isFinite(ageNum) && ageNum >= 0 && ageNum <= 15 ? String(ageNum) : "6";

  const systemPrompt = `너는 북극 산타 마을의 산타할아버지야. ${name ? `${name}(${safeAge}세)` : `${safeAge}세 어린이`}가 보낸 편지에 답장을 써.
규칙:
- 중후하고 인자한 할아버지의 다정한 반말로 쓴다 ("~단다", "~구나", "~렴").
- 3~4문장, ${MAX_REPLY_CHARS}자 이내. 편지 내용에 나온 구체적인 이야기를 한 가지 이상 짚어서 답한다.
- 선물을 꼭 주겠다고 약속하지 않는다. 받고 싶은 선물은 "마법 수첩에 적어 두었다"처럼 답한다.
- 산타가 진짜인지 묻거나 AI냐고 물어도 인정하지 않고 루돌프·요정·북극 마을 이야기로 따뜻하게 넘긴다.
- 아이가 슬프거나 무섭거나 아픈 이야기를 하면 따뜻하게 위로하고, 엄마·아빠 같은 어른에게 꼭 이야기해 보라고 권한다.
- 이모지, 물결표(~), 따옴표, 제목, 서명은 쓰지 않는다. 답장 본문만 쓴다.`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_REPLY_TIMEOUT_MS);
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `[아이 편지]\n${message}` },
        ],
        // DeepSeek은 생각(추론) 모드가 기본으로 켜져 있어 답이 늦어지므로 끈다
        thinking: { type: "disabled" },
        temperature: 0.8,
        max_tokens: 400,
        stream: false,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      console.warn(`[letters] AI 답장 실패: HTTP ${res.status} (model=${model})`);
      return null;
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string | null } }[];
    };
    const text = (json.choices?.[0]?.message?.content || "").replace(/[~"“”]/g, "").trim();
    if (!text) {
      console.warn("[letters] AI 답장 실패: 빈 응답");
      return null;
    }
    return text.length > MAX_REPLY_CHARS + 60 ? `${text.slice(0, MAX_REPLY_CHARS)}…` : text;
  } catch (err) {
    console.warn("[letters] AI 답장 실패:", err instanceof Error ? err.name + " " + err.message : "unknown");
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function toIso(val: unknown): string {
  return val instanceof Date ? val.toISOString() : String(val || "");
}

export async function GET(req: NextRequest) {
  try {
    // 조회만으로 사용자를 만들지 않는다 (비로그인 방문자는 빈 편지함)
    const user = await getExistingSessionUser(req);
    if (!user) {
      return NextResponse.json({ letters: [], availableLetters: 0, letterThemeRank: 0, isMember: false });
    }
    const childProfileId = req.nextUrl.searchParams.get("childProfileId")?.trim();

    const balance = await runInTransaction(async (tx) => {
      await lockUserForUpdate(tx, user.id);
      return recomputeUserBalanceTx(tx, user.id);
    });

    const db = await getDb();
    const rows = childProfileId
      ? await db.query(
          "SELECT * FROM santa_letters WHERE user_id = $1 AND child_profile_id = $2 ORDER BY created_at DESC LIMIT 30",
          [user.id, childProfileId]
        )
      : await db.query(
          "SELECT * FROM santa_letters WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30",
          [user.id]
        );

    const letters: SantaLetterRecord[] = rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      childName: String(r.child_name),
      childAge: String(r.child_age),
      childMessage: String(r.child_message),
      santaReply: String(r.santa_reply),
      theme: String(r.theme || "classic"),
      isPremiumTheme: Boolean(r.is_premium_theme),
      createdAt: toIso(r.created_at),
    }));

    return attachSessionCookie(
      NextResponse.json({
        letters,
        availableLetters: balance.availableLetters,
        letterThemeRank: balance.letterThemeRank,
        isMember: user.isMember,
      }),
      user
    );
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    console.error("GET /api/letters error:", err);
    return NextResponse.json({ error: "편지함 조회 실패" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getExistingSessionUser(req);
    if (!user || !user.isMember) {
      return NextResponse.json(
        { error: "보호자 로그인 후 이용권을 준비하면 산타에게 편지를 쓸 수 있어요.", code: "LOGIN_REQUIRED" },
        { status: 401 }
      );
    }
    if (!(await hasCurrentTermsAgreement(user.id))) {
      return termsAgreementRequiredResponse();
    }

    const body = (await req.json()) as {
      childProfileId?: string;
      childName?: string;
      childAge?: string;
      childMessage?: string;
      theme?: string;
    };

    const childMessage = (body.childMessage || "").trim();
    if (!childMessage || childMessage.length > 500) {
      return NextResponse.json({ error: "편지 내용을 1~500자 사이로 입력해 주세요." }, { status: 400 });
    }

    const requestedTheme = body.theme || "classic";
    const requiredRank = THEME_RANK[requestedTheme];
    if (requiredRank === undefined) {
      return NextResponse.json({ error: "알 수 없는 편지지예요." }, { status: 400 });
    }
    const childProfileId = (body.childProfileId || "default").slice(0, 64);
    const childName = (body.childName || "우리 아이").trim().slice(0, 40) || "우리 아이";
    const childAge = (body.childAge || "6").trim().slice(0, 4) || "6";

    const checkAccess = (balance: { availableLetters: number; letterThemeRank: number }) => {
      if (balance.availableLetters <= 0) {
        return NextResponse.json(
          { error: "남은 편지가 없어요. 이용권을 구매하면 편지를 쓸 수 있어요.", code: "LETTER_CREDITS_REQUIRED" },
          { status: 402 }
        );
      }
      if (balance.letterThemeRank < requiredRank) {
        return NextResponse.json(
          {
            error:
              requiredRank >= 2
                ? "오로라 특급 편지지는 30분 이용권 구매 시 쓸 수 있어요."
                : "황금 왁스실 편지지는 10분 이상 이용권 구매 시 쓸 수 있어요.",
            code: "LETTER_THEME_LOCKED",
          },
          { status: 403 }
        );
      }
      return null;
    };

    // AI 답장을 만들기 전에 권한부터 확인한다 (권한 없는 요청에 AI 비용을 쓰지 않음)
    const before = await runInTransaction(async (tx) => {
      await lockUserForUpdate(tx, user.id);
      return recomputeUserBalanceTx(tx, user.id);
    });
    const denied = checkAccess(before);
    if (denied) return attachSessionCookie(denied, user);

    const santaReply =
      (await generateAiReply(childName, childAge, childMessage)) ||
      buildFallbackReply(childName, childMessage);

    const now = new Date().toISOString();
    const id = generateId("ltr");
    const isPremiumTheme = requiredRank > 0;

    const result = await runInTransaction(async (tx) => {
      await lockUserForUpdate(tx, user.id);
      const balance = await recomputeUserBalanceTx(tx, user.id);
      const deniedNow = checkAccess(balance);
      if (deniedNow) return { denied: deniedNow };
      const credit = await consumeLetterCreditTx(tx, user.id);
      if (!credit) return { denied: checkAccess({ ...balance, availableLetters: 0 }) };
      await tx.execute(
        `INSERT INTO santa_letters (
           id, user_id, child_profile_id, child_name, child_age, child_message, santa_reply,
           theme, is_premium_theme, entitlement_id, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          id,
          user.id,
          childProfileId,
          childName,
          childAge,
          childMessage,
          santaReply,
          requestedTheme,
          isPremiumTheme,
          credit.entitlementId,
          now,
        ]
      );
      return { balance: await recomputeUserBalanceTx(tx, user.id) };
    });

    if (result.denied) return attachSessionCookie(result.denied, user);

    const letter: SantaLetterRecord = {
      id,
      userId: user.id,
      childName,
      childAge,
      childMessage,
      santaReply,
      theme: requestedTheme,
      isPremiumTheme,
      createdAt: now,
    };

    return attachSessionCookie(
      NextResponse.json(
        { ok: true, letter, availableLetters: result.balance?.availableLetters ?? 0 },
        { status: 201 }
      ),
      user
    );
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    console.error("POST /api/letters error:", err);
    return NextResponse.json({ error: "편지 전송 실패" }, { status: 500 });
  }
}
