// LiveKit Room 접속용 AccessToken 발급 + PostgreSQL 서버 이용권·잔여 시간·동시 통화 방지 검증 API
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { AccessToken } from "livekit-server-sdk";
import { ConnectionDetailsResponse, SantaAvatarMode, SecretSantaNote } from "@/types/santa";
import { attachSessionCookie, getExistingSessionUser } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { authorizeCallSession } from "@/lib/payments/service";
import { hasCurrentTermsAgreement, termsAgreementRequiredResponse } from "@/lib/terms";
import { DEFAULT_AVATAR_PROVIDER, PRODUCTION_AVATAR_PROVIDER } from "@/lib/features";

const ALLOWED_AVATAR_PROVIDERS = new Set<SantaAvatarMode>(["anam", "simli", "hybrid", "loop"]);

function cleanNoteText(raw: unknown, fallback: string, maxLen: number): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.replace(/[\r\n\t\x00-\x1f\x7f]+/g, " ").trim().slice(0, maxLen);
  return cleaned || fallback;
}

function cleanAge(raw: unknown): string {
  const n = parseInt(String(raw ?? "").trim(), 10);
  if (!Number.isFinite(n) || n < 0 || n > 15) return "6";
  return String(n);
}

function cleanAvatarProvider(raw: unknown): SantaAvatarMode {
  if (process.env.NODE_ENV === "production" && PRODUCTION_AVATAR_PROVIDER) {
    return PRODUCTION_AVATAR_PROVIDER;
  }
  if (typeof raw === "string" && ALLOWED_AVATAR_PROVIDERS.has(raw as SantaAvatarMode)) {
    return raw as SantaAvatarMode;
  }
  return DEFAULT_AVATAR_PROVIDER;
}

export async function POST(req: NextRequest) {
  try {
    // 비인증 방문 요청만으로 DB 사용자를 만들지 않는다
    const user = await getExistingSessionUser(req);
    const body = (await req.json()) as Partial<SecretSantaNote> & {
      childProfileId?: string;
    };

    const rawMem = body.previousMemory;
    const previousMemory =
      rawMem && typeof rawMem === "object"
        ? {
            callCount: Math.max(0, Math.min(999, Math.floor(Number(rawMem.callCount) || 0))),
            lastCallDate: cleanNoteText(rawMem.lastCallDate, "", 40),
            lastPromise: cleanNoteText(rawMem.lastPromise, "", 150),
            lastGifts: Array.isArray(rawMem.lastGifts)
              ? rawMem.lastGifts
                  .slice(0, 5)
                  .map((g) => cleanNoteText(g, "", 30))
                  .filter(Boolean)
              : [],
            nextCallHook: cleanNoteText(rawMem.nextCallHook, "", 160),
            stampsCollected: Math.max(0, Math.min(99, Math.floor(Number(rawMem.stampsCollected) || 0))),
          }
        : undefined;

    const metadata: SecretSantaNote = {
      childName: cleanNoteText(body.childName, "우리 아이", 30),
      childAge: cleanAge(body.childAge),
      praise: cleanNoteText(body.praise, "친구들과 사이좋게 지내고 양보도 잘한 일", 150),
      mission: cleanNoteText(body.mission, "밤 9시 전에 스스로 잠자리에 들기", 150),
      giftHint: cleanNoteText(body.giftHint, "크리스마스 깜짝 선물", 120),
      avatarProvider: cleanAvatarProvider(body.avatarProvider),
      previousMemory,
    };

    const roomName = `santa-room-${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;

    const livekitUrl =
      process.env.LIVEKIT_URL || process.env.NEXT_PUBLIC_LIVEKIT_URL || "";
    const apiKey = process.env.LIVEKIT_API_KEY || "";
    const apiSecret = process.env.LIVEKIT_API_SECRET || "";

    const isConfigured =
      Boolean(livekitUrl && apiKey && apiSecret) &&
      !livekitUrl.includes("your-project") &&
      !apiKey.startsWith("APxxxx");

    // 실제 통화는 보호자 회원 계정으로만 발급한다 (이용계약 당사자는 보호자, 데모 모드는 밖으로 보내지 않음)
    if (isConfigured) {
      if (!user?.isMember) {
        const res = NextResponse.json(
          {
            error: "보호자 로그인 후 산타와 통화할 수 있어요.",
            code: "LOGIN_REQUIRED_FOR_CALL",
          },
          { status: 402 }
        );
        return user ? attachSessionCookie(res, user) : res;
      }
      // 가입 때 약관 확인을 건너뛴 회원은 통화 전에 한 번 동의한다 (무료 체험 시간 포함)
      if (!(await hasCurrentTermsAgreement(user.id))) {
        return attachSessionCookie(termsAgreementRequiredResponse(), user);
      }
    }

    if (!user) {
      return NextResponse.json(
        {
          error: "보호자 로그인 후 이용권을 준비하면 산타와 통화할 수 있어요.",
          code: "LOGIN_REQUIRED_FOR_CALL",
        },
        { status: 402 }
      );
    }


    // 1~4. 사용자 인증, 이용권/구독 권한, 잔여 통화 시간, 멀티 인스턴스 동시 통화 방지(PostgreSQL FOR UPDATE)
    const auth = await authorizeCallSession({
      userId: user.id,
      roomName,
      avatarProvider: metadata.avatarProvider || DEFAULT_AVATAR_PROVIDER,
      childProfileId: body.childProfileId || "default",
    });

    if (!auth.ok) {
      const status =
        auth.code === "CONCURRENT_CALL_ACTIVE" ? 409 : auth.code === "SANTA_BUSY" ? 503 : 402;
      // 이용권은 회원만 살 수 있으므로, 시간이 없는 비로그인 사용자는 결제 대신 로그인부터 안내
      const loginForCall = auth.code === "INSUFFICIENT_BALANCE" && !user.isMember;
      const errRes = NextResponse.json(
        {
          error: loginForCall
            ? "보호자 로그인 후 이용권을 준비하면 산타와 통화할 수 있어요."
            : auth.message,
          code: loginForCall ? "LOGIN_REQUIRED_FOR_CALL" : auth.code,
          balance: auth.balance,
          activeSessionId: auth.activeSessionId,
        },
        { status }
      );
      return attachSessionCookie(errRes, user);
    }

    const participantName = metadata.childName || "child-user";

    if (!isConfigured) {
      const demoResponse: ConnectionDetailsResponse = {
        serverUrl: "wss://demo.livekit.cloud",
        roomName,
        participantName,
        participantToken: "demo-preview-token",
        demoMode: true,
        metadata,
        callSessionId: auth.session.id,
        remainingSeconds: auth.balance.availableSeconds,
      };
      return attachSessionCookie(NextResponse.json(demoResponse), user);
    }

    const attributes: Record<string, string> = {
      childName: metadata.childName,
      childAge: metadata.childAge,
      praise: metadata.praise,
      mission: metadata.mission,
      giftHint: metadata.giftHint,
      avatarProvider: metadata.avatarProvider || DEFAULT_AVATAR_PROVIDER,
      callSessionId: auth.session.id,
      maxDurationSec: String(auth.balance.availableSeconds),
    };

    if (metadata.previousMemory) {
      attributes.previousCallCount = String(
        metadata.previousMemory.callCount || 0
      );
      attributes.lastPromise = metadata.previousMemory.lastPromise || "";
      attributes.lastGifts = (metadata.previousMemory.lastGifts || []).join(
        ", "
      );
      if (metadata.previousMemory.nextCallHook) {
        attributes.nextCallHook = metadata.previousMemory.nextCallHook;
      }
      attributes.stampsCollected = String(
        metadata.previousMemory.stampsCollected || 0
      );
    }

    const at = new AccessToken(apiKey, apiSecret, {
      identity: `child-${user.id.slice(-8)}-${Date.now()}`,
      name: participantName,
      ttl: "15m",
      metadata: JSON.stringify(metadata),
      attributes,
    });

    at.addGrant({
      room: roomName,
      roomJoin: true,
      canPublish: true,
      canPublishData: true,
      canSubscribe: true,
    });

    const participantToken = await at.toJwt();

    const response: ConnectionDetailsResponse = {
      serverUrl: livekitUrl,
      roomName,
      participantName,
      participantToken,
      demoMode: false,
      metadata,
      callSessionId: auth.session.id,
      remainingSeconds: auth.balance.availableSeconds,
    };

    return attachSessionCookie(NextResponse.json(response), user);
  } catch (error) {
    if (error instanceof DatabaseError && error.isConnectionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 503 }
      );
    }
    console.error("Failed to generate LiveKit connection details:", error);
    return NextResponse.json(
      { error: "Failed to create connection details" },
      { status: 500 }
    );
  }
}
