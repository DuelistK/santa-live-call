// 이메일·비밀번호 로그인과 회원가입 API (Supabase Auth를 서버에서 호출하고 앱 사용자와 연결)
import { NextRequest, NextResponse } from "next/server";
import { DatabaseError } from "@/lib/db";
import { completeAppLogin, createSupabaseAuthClient, safeNextPath } from "@/lib/supabaseAuth";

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

export async function POST(req: NextRequest) {
  const supabase = createSupabaseAuthClient(req);
  if (!supabase) {
    return NextResponse.json(
      { error: "로그인 기능이 아직 설정되지 않았어요.", code: "AUTH_NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  let body: { mode?: string; email?: string; password?: string; next?: string };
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

  try {
    if (mode === "signup") {
      const { data, error } = await supabase.client.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: `${origin}${next}` },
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
    await completeAppLogin(req, res, data.user);
    return supabase.applyCookies(res);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    console.error("POST /api/auth/email error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "로그인 처리 중 문제가 생겼어요." }, { status: 500 });
  }
}
