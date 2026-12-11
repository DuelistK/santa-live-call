// 이메일·비밀번호 로그인과 회원가입 API (Supabase Auth를 서버에서 호출하고 앱 사용자와 연결)
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  detectClientContext,
  linkAuthIdentity,
  readSessionUserId,
  setUserSessionCookie,
} from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { completeAppLogin, createSupabaseAuthClient, safeNextPath } from "@/lib/supabaseAuth";
import { hasCurrentTermsAgreement, TERMS_VERSION, termsPagePath } from "@/lib/terms";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login credentials")) return "이메일 또는 비밀번호가 맞지 않아요.";
  if (lower.includes("email not confirmed")) return "가입 인증 메일의 링크를 먼저 눌러 주세요.";
  if (lower.includes("rate limit") || lower.includes("too many")) return "잠시 후 다시 시도해 주세요.";
  if (lower.includes("password")) return "비밀번호 조건을 확인해 주세요. (8자 이상)";
  return "로그인 처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.";
}

// 화면에는 번역된 문구만 보이므로, 원인 파악용으로 Supabase 오류 코드를 서버 로그에 남김 (이메일·비밀번호는 남기지 않음)
function logAuthError(mode: string, error: { status?: number; code?: string; message: string }) {
  console.warn("[auth/email] supabase error", {
    mode,
    status: error.status,
    code: error.code,
    message: error.message,
  });
}

/**
 * PG 심사 등에 쓰는 예외 로그인 계정. 서버 환경변수 REVIEW_LOGIN_EMAIL·REVIEW_LOGIN_PASSWORD가
 * 둘 다 있을 때만 켜지고, Supabase Auth를 거치지 않습니다. 심사가 끝나면 환경변수를 지워 끕니다.
 */
function getReviewAccount(): { email: string; password: string } | null {
  const email = process.env.REVIEW_LOGIN_EMAIL?.trim().toLowerCase();
  const password = process.env.REVIEW_LOGIN_PASSWORD;
  if (!email || !password) return null;
  return { email, password };
}

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export async function POST(req: NextRequest) {
  let body: { mode?: string; email?: string; password?: string; next?: string; agreeTerms?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "요청 형식이 올바르지 않아요." }, { status: 400 });
  }

  const mode = body.mode === "signup" ? "signup" : "signin";
  const email = (body.email || "").trim().toLowerCase();
  const password = body.password || "";
  const origin = req.nextUrl.origin;
  const next = safeNextPath(body.next, origin);

  if (!EMAIL_PATTERN.test(email)) {
    return NextResponse.json({ error: "이메일 주소를 확인해 주세요." }, { status: 400 });
  }
  if (password.length < 8 || password.length > 72) {
    return NextResponse.json({ error: "비밀번호는 8자 이상 72자 이하로 입력해 주세요." }, { status: 400 });
  }
  // 이메일 가입은 가입 화면에서 만 19세 이상 보호자 확인과 이용약관 동의를 받는다
  if (mode === "signup" && body.agreeTerms !== true) {
    return NextResponse.json(
      { error: "만 19세 이상 보호자 확인과 이용약관 동의가 필요해요.", code: "TERMS_AGREEMENT_REQUIRED" },
      { status: 400 }
    );
  }

  // 예외 로그인 계정의 이메일은 Supabase로 보내지 않고 여기서만 확인 (가입도 막음)
  const review = getReviewAccount();
  if (review && email === review.email) {
    if (mode === "signup" || !safeEqual(password, review.password)) {
      return NextResponse.json({ error: "이메일 또는 비밀번호가 맞지 않아요." }, { status: 400 });
    }
    try {
      const result = await linkAuthIdentity({
        currentUserId: readSessionUserId(req),
        identity: { authUserId: `review:${review.email}`, email: review.email, provider: "review" },
        ...detectClientContext(req),
      });
      const redirectTo = (await hasCurrentTermsAgreement(result.userId)) ? next : termsPagePath(next);
      return setUserSessionCookie(NextResponse.json({ ok: true, redirectTo }), result.userId);
    } catch (err) {
      if (err instanceof DatabaseError && err.isConnectionError) {
        return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
      }
      console.error("POST /api/auth/email review login error:", err instanceof Error ? err.message : err);
      return NextResponse.json({ error: "로그인 처리 중 문제가 생겼어요." }, { status: 500 });
    }
  }

  const supabase = createSupabaseAuthClient(req);
  if (!supabase) {
    return NextResponse.json(
      { error: "로그인 기능이 아직 설정되지 않았어요.", code: "AUTH_NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  try {
    if (mode === "signup") {
      const confirmUrl = new URL("/auth/confirm", origin);
      confirmUrl.searchParams.set("next", next);
      const { data, error } = await supabase.client.auth.signUp({
        email,
        password,
        options: {
          // 기본 메일 템플릿({{ .ConfirmationURL }})과 커스텀 token_hash 템플릿 모두 /auth/confirm으로 모이게 한다
          emailRedirectTo: confirmUrl.toString(),
          // 가입 인증을 마친 뒤 앱 사용자와 연결할 때 이 동의를 기록한다 (lib/terms.ts)
          data: {
            terms_version: TERMS_VERSION,
            adult_guardian_confirmed: true,
            terms_agreed_at: new Date().toISOString(),
          },
        },
      });
      if (error) {
        logAuthError("signup", error);
        return NextResponse.json({ error: translateAuthError(error.message) }, { status: 400 });
      }
      // 이메일 인증을 끈 프로젝트라면 가입과 동시에 세션이 생기므로 바로 로그인 처리
      if (data.session && data.user) {
        const res = NextResponse.json({ ok: true, redirectTo: next });
        await completeAppLogin(req, res, data.user);
        return supabase.applyCookies(res);
      }
      // 이미 가입된 이메일이어도 같은 안내를 보여 가입 여부가 드러나지 않게 함
      return supabase.applyCookies(NextResponse.json({ ok: true, needsEmailConfirm: true }));
    }

    const { data, error } = await supabase.client.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      if (error) logAuthError("signin", error);
      return NextResponse.json(
        { error: translateAuthError(error?.message || "") },
        { status: 400 }
      );
    }
    const res = NextResponse.json({ ok: true, redirectTo: next });
    const login = await completeAppLogin(req, res, data.user);
    // 동의 기록이 없는 기존 회원은 약관 확인 화면을 한 번 거친다
    if (!login.termsAgreed) {
      const withTerms = NextResponse.json({ ok: true, redirectTo: termsPagePath(next) });
      return supabase.applyCookies(setUserSessionCookie(withTerms, login.userId));
    }
    return supabase.applyCookies(res);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    console.error("POST /api/auth/email error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "로그인 처리 중 문제가 생겼어요." }, { status: 500 });
  }
}
