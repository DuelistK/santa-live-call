// 보호자(법정대리인) 동의 상태 조회, 동의 표시 후 회원 이메일로 확인 코드 발송, 코드 확인으로 동의 완료 API
import { NextRequest, NextResponse } from "next/server";
import { getExistingSessionUser } from "@/lib/auth";
import { DatabaseError, getDb } from "@/lib/db";
import {
  GUARDIAN_CONSENT_VERSION,
  confirmConsent,
  hasGuardianConsent,
  maskEmail,
  recordConsentRequest,
} from "@/lib/guardianConsent";
import { createSupabaseAuthClient, isSupabaseAuthConfigured } from "@/lib/supabaseAuth";

/** 개발 환경에서 메일 대신 쓰는 확인 코드 (운영에서는 쓰지 않음) */
const DEV_CONFIRM_CODE = "000000";

type Verifier = "supabase" | "dev";

/** 이 계정의 확인 코드를 어디로 보낼지 정합니다. 보낼 수 없으면 null. */
function pickVerifier(authUserId: string): Verifier | null {
  const isProduction = process.env.NODE_ENV === "production";
  const isTestAccount = authUserId.startsWith("test:");
  if (!isProduction && (isTestAccount || !isSupabaseAuthConfigured())) return "dev";
  // 심사용 예외 계정·테스트 계정은 Supabase에 없어 메일을 받을 수 없다
  if (isTestAccount || authUserId.startsWith("review:")) return null;
  return isSupabaseAuthConfigured() ? "supabase" : null;
}

async function loadMember(req: NextRequest) {
  const user = await getExistingSessionUser(req);
  if (!user || !user.isMember) return null;
  const db = await getDb();
  const row = await db.queryOne<{ auth_user_id: string; email: string | null }>(
    "SELECT auth_user_id, email FROM users WHERE id = $1",
    [user.id]
  );
  if (!row) return null;
  return { userId: user.id, authUserId: row.auth_user_id, email: row.email };
}

function dbErrorResponse(err: unknown, label: string) {
  if (err instanceof DatabaseError && err.isConnectionError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
  }
  console.error(`${label} error:`, err instanceof Error ? err.message : err);
  return NextResponse.json({ error: "동의 처리 중 문제가 생겼어요." }, { status: 500 });
}

export async function GET(req: NextRequest) {
  try {
    const member = await loadMember(req);
    if (!member) {
      return NextResponse.json({ isMember: false, consented: false, version: GUARDIAN_CONSENT_VERSION });
    }
    return NextResponse.json({
      isMember: true,
      consented: await hasGuardianConsent(member.userId),
      emailMasked: member.email ? maskEmail(member.email) : null,
      version: GUARDIAN_CONSENT_VERSION,
    });
  } catch (err) {
    return dbErrorResponse(err, "GET /api/guardian-consent");
  }
}

export async function POST(req: NextRequest) {
  let body: {
    action?: string;
    childDataConsent?: boolean;
    overseasTransferConsent?: boolean;
    code?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "요청 형식이 올바르지 않아요." }, { status: 400 });
  }

  try {
    const member = await loadMember(req);
    if (!member) {
      return NextResponse.json(
        { error: "보호자 로그인 후 동의할 수 있어요.", code: "LOGIN_REQUIRED" },
        { status: 401 }
      );
    }
    if (await hasGuardianConsent(member.userId)) {
      return NextResponse.json({ ok: true, consented: true });
    }
    if (!member.email) {
      return NextResponse.json(
        { error: "계정에 이메일이 없어 동의를 확인할 수 없어요. 이메일 로그인으로 다시 로그인해 주세요.", code: "CONSENT_EMAIL_MISSING" },
        { status: 400 }
      );
    }
    const verifier = pickVerifier(member.authUserId);
    if (!verifier) {
      return NextResponse.json(
        { error: "이 계정은 확인 메일을 받을 수 없어요. 보호자 이메일 계정으로 로그인해 주세요.", code: "CONSENT_EMAIL_UNAVAILABLE" },
        { status: 400 }
      );
    }

    if (body.action === "send") {
      // 두 항목은 따로 표시받지만, 통화·편지는 둘 다 있어야 처리할 수 있다
      if (body.childDataConsent !== true || body.overseasTransferConsent !== true) {
        return NextResponse.json(
          { error: "두 동의 항목을 모두 확인해 주세요.", code: "CONSENT_ITEMS_REQUIRED" },
          { status: 400 }
        );
      }
      let sendResult = "sent";
      let rateLimited = false;
      if (verifier === "supabase") {
        const supabase = createSupabaseAuthClient(req);
        const { error } = supabase
          ? await supabase.client.auth.signInWithOtp({
              email: member.email,
              options: { shouldCreateUser: false },
            })
          : { error: { status: 503, code: "auth_not_configured", message: "auth not configured" } };
        if (error) {
          rateLimited = error.status === 429;
          sendResult = `failed:${error.code || error.status || "unknown"}`;
          console.warn("[guardian-consent] 확인 메일 발송 실패", { status: error.status, code: error.code });
        }
      } else {
        sendResult = "dev_log";
        console.info(`[guardian-consent] 개발 환경: 메일 대신 확인 코드 ${DEV_CONFIRM_CODE} 사용`);
      }
      await recordConsentRequest({
        userId: member.userId,
        childDataConsent: true,
        overseasTransferConsent: true,
        emailSendResult: sendResult,
      });
      if (sendResult.startsWith("failed")) {
        return NextResponse.json(
          {
            error: rateLimited
              ? "확인 메일은 잠시 후 다시 보낼 수 있어요. 1분 뒤에 다시 눌러 주세요."
              : "확인 메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.",
            code: "CONSENT_EMAIL_SEND_FAILED",
          },
          { status: rateLimited ? 429 : 502 }
        );
      }
      return NextResponse.json({
        ok: true,
        emailMasked: maskEmail(member.email),
        devCode: verifier === "dev" ? DEV_CONFIRM_CODE : undefined,
      });
    }

    if (body.action === "verify") {
      const code = (body.code || "").replace(/\s/g, "");
      if (!/^\d{6,10}$/.test(code)) {
        return NextResponse.json({ error: "메일로 받은 숫자 코드를 입력해 주세요." }, { status: 400 });
      }
      let verified = false;
      if (verifier === "supabase") {
        const supabase = createSupabaseAuthClient(req);
        const result = supabase
          ? await supabase.client.auth.verifyOtp({ email: member.email, token: code, type: "email" })
          : null;
        // 코드를 입력한 사람이 이 보호자 계정의 이메일을 가진 사람인지 확인
        verified = Boolean(result && !result.error && result.data.user?.id === member.authUserId);
      } else {
        verified = code === DEV_CONFIRM_CODE;
      }
      if (!verified) {
        return NextResponse.json(
          { error: "코드가 맞지 않거나 시간이 지났어요. 메일을 다시 받아 주세요.", code: "CONSENT_CODE_INVALID" },
          { status: 400 }
        );
      }
      if (!(await confirmConsent(member.userId, member.email))) {
        return NextResponse.json(
          { error: "동의 항목을 먼저 확인해 주세요.", code: "CONSENT_ITEMS_REQUIRED" },
          { status: 409 }
        );
      }
      return NextResponse.json({ ok: true, consented: true });
    }

    return NextResponse.json({ error: "알 수 없는 요청이에요." }, { status: 400 });
  } catch (err) {
    return dbErrorResponse(err, "POST /api/guardian-consent");
  }
}
