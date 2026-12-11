// 산타 편지 답장을 ElevenLabs 산타 목소리(mp3)로 만들어 흘려보내는 API (편지 주인만, 브라우저가 오래 캐시)
import { NextRequest, NextResponse } from "next/server";
import { getExistingSessionUser } from "@/lib/auth";
import { DatabaseError, getDb } from "@/lib/db";
import { hasCurrentTermsAgreement, termsAgreementRequiredResponse } from "@/lib/terms";

// 백엔드 산타(agent.py)의 기본 목소리와 같다
const DEFAULT_SANTA_VOICE_ID = "2uGLkMtcMeMQGcTp1GNS";
const VOICE_TIMEOUT_MS = 20_000;
const VOICE_RATE_WINDOW_MS = 10 * 60_000;
const VOICE_RATE_MAX_PER_WINDOW = 20;
const voiceRateMap = new Map<string, number[]>();

function isVoiceRateLimited(userId: string): boolean {
  const now = Date.now();
  const recent = (voiceRateMap.get(userId) || []).filter((ts) => now - ts < VOICE_RATE_WINDOW_MS);
  if (recent.length >= VOICE_RATE_MAX_PER_WINDOW) {
    voiceRateMap.set(userId, recent);
    return true;
  }
  recent.push(now);
  voiceRateMap.set(userId, recent);
  return false;
}

function readEnv(...names: string[]): string {
  for (const name of names) {
    const value = (process.env[name] || "").trim();
    if (value && !value.startsWith("your_")) return value;
  }
  return "";
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getExistingSessionUser(req);
    if (!user?.isMember) {
      return NextResponse.json({ error: "로그인이 필요해요", code: "LOGIN_REQUIRED" }, { status: 401 });
    }
    if (!(await hasCurrentTermsAgreement(user.id))) {
      return termsAgreementRequiredResponse();
    }
    if (isVoiceRateLimited(user.id)) {
      return NextResponse.json(
        { error: "잠시 뒤 다시 들어 주세요.", code: "RATE_LIMITED" },
        { status: 429 }
      );
    }
    const { id } = await context.params;
    const db = await getDb();
    const letter = await db.queryOne<{ santa_reply: string }>(
      "SELECT santa_reply FROM santa_letters WHERE id = $1 AND user_id = $2",
      [id, user.id]
    );
    if (!letter?.santa_reply) {
      return NextResponse.json({ error: "편지를 찾을 수 없어요" }, { status: 404 });
    }

    const apiKey = readEnv("ELEVENLABS_API_KEY", "ELEVEN_API_KEY");
    if (!apiKey) {
      console.warn("[letters/voice] 음성 건너뜀: ELEVENLABS_API_KEY 미설정");
      return NextResponse.json(
        { error: "지금은 산타 목소리를 들려줄 수 없어요", code: "VOICE_UNAVAILABLE" },
        { status: 503 }
      );
    }
    // 통화와 같은 목소리·모델을 쓴다 (환경변수 이름도 백엔드와 같음)
    const voiceId = readEnv("ELEVENLABS_VOICE_ID") || DEFAULT_SANTA_VOICE_ID;
    const model = readEnv("ELEVENLABS_MODEL") || "eleven_v4_turbo";

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), VOICE_TIMEOUT_MS);
    try {
      const res = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=mp3_44100_128`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "audio/mpeg", "xi-api-key": apiKey },
          body: JSON.stringify({ text: letter.santa_reply, model_id: model }),
          signal: controller.signal,
        }
      );
      if (!res.ok || !res.body) {
        console.warn(`[letters/voice] 음성 생성 실패: HTTP ${res.status} (model=${model})`);
        return NextResponse.json(
          { error: "지금은 산타 목소리를 들려줄 수 없어요", code: "VOICE_UNAVAILABLE" },
          { status: 503 }
        );
      }
      // 다 만들어질 때까지 기다리지 않고 받는 대로 흘려보내 첫 소리가 빨리 나오게 한다
      return new NextResponse(res.body, {
        status: 200,
        headers: {
          "Content-Type": "audio/mpeg",
          // 답장 글은 바뀌지 않으므로 같은 기기에서 다시 들을 때는 다시 만들지 않는다 (음성 요금 절약)
          "Cache-Control": "private, max-age=31536000, immutable",
        },
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    console.warn("[letters/voice] 음성 생성 실패:", err instanceof Error ? err.name + " " + err.message : "unknown");
    return NextResponse.json(
      { error: "지금은 산타 목소리를 들려줄 수 없어요", code: "VOICE_UNAVAILABLE" },
      { status: 503 }
    );
  }
}
