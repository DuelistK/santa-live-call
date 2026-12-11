// LiveKit Room 접속용 AccessToken 발급 + PostgreSQL 서버 이용권·잔여 시간·동시 통화 방지 검증 API
import { NextRequest, NextResponse } from "next/server";
import { AccessToken } from "livekit-server-sdk";
import { ConnectionDetailsResponse, SecretSantaNote } from "@/types/santa";
import { attachSessionCookie, getOrCreateSessionUser } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { authorizeCallSession } from "@/lib/payments/service";
import { hasCurrentTermsAgreement, termsAgreementRequiredResponse } from "@/lib/terms";

export async function POST(req: NextRequest) {
  try {
    const user = await getOrCreateSessionUser(req);
    const body = (await req.json()) as Partial<SecretSantaNote> & {
      childProfileId?: string;
    };

    const metadata: SecretSantaNote = {
      childName: (body.childName || "우리 아이").trim(),
      childAge: (body.childAge || "6").trim(),
      praise: (
        body.praise || "친구들과 사이좋게 지내고 양보도 잘한 일"
      ).trim(),
      mission: (body.mission || "밤 9시 전에 스스로 잠자리에 들기").trim(),
      giftHint: (body.giftHint || "크리스마스 깜짝 선물").trim(),
      avatarProvider: body.avatarProvider || "anam",
      previousMemory: body.previousMemory,
    };

    const roomName = `santa-room-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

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
      if (!user.isMember) {
        return attachSessionCookie(
          NextResponse.json(
            {
              error: "보호자 로그인 후 산타와 통화할 수 있어요.",
              code: "LOGIN_REQUIRED_FOR_CALL",
            },
            { status: 402 }
          ),
          user
        );
      }
      // 가입 때 약관 확인을 건너뛴 회원은 통화 전에 한 번 동의한다 (무료 체험 시간 포함)
      if (!(await hasCurrentTermsAgreement(user.id))) {
        return attachSessionCookie(termsAgreementRequiredResponse(), user);
      }
    }


    // 1~4. 사용자 인증, 이용권/구독 권한, 잔여 통화 시간, 멀티 인스턴스 동시 통화 방지(PostgreSQL FOR UPDATE)
    const auth = await authorizeCallSession({
      userId: user.id,
      roomName,
      avatarProvider: metadata.avatarProvider || "anam",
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
      avatarProvider: metadata.avatarProvider || "anam",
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
