// 소셜 로그인 콜백: 인가 코드를 Supabase 세션으로 바꾸고 앱 사용자와 연결한 뒤 원래 화면으로 이동
import { NextRequest, NextResponse } from "next/server";
import { completeAppLogin, createSupabaseAuthClient, safeNextPath } from "@/lib/supabaseAuth";
import { termsPagePath } from "@/lib/terms";

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const params = req.nextUrl.searchParams;
  const next = safeNextPath(params.get("next"), origin);
  const loginUrl = new URL("/login", origin);
  loginUrl.searchParams.set("next", next);

  const code = params.get("code");
  const supabase = createSupabaseAuthClient(req);
  if (!code || !supabase) {
    loginUrl.searchParams.set(
      "error",
      params.get("error_description") ? "로그인이 취소됐거나 실패했어요." : "로그인 정보를 확인하지 못했어요."
    );
    return NextResponse.redirect(loginUrl);
  }

  try {
    const { data, error } = await supabase.client.auth.exchangeCodeForSession(code);
    if (error || !data.user) {
      loginUrl.searchParams.set("error", "로그인 정보를 확인하지 못했어요. 다시 시도해 주세요.");
      return NextResponse.redirect(loginUrl);
    }
    const res = NextResponse.redirect(new URL(next, origin));
    res.headers.set("Cache-Control", "no-store");
    const login = await completeAppLogin(req, res, data.user);
    // 처음 가입했거나 동의 기록이 없는 회원은 약관 확인 화면을 한 번 거친다
    if (!login.termsAgreed) res.headers.set("Location", new URL(termsPagePath(next), origin).toString());
    return supabase.applyCookies(res);
  } catch (err) {
    console.error("GET /auth/callback error:", err instanceof Error ? err.message : err);
    loginUrl.searchParams.set("error", "로그인 처리 중 문제가 생겼어요.");
    return NextResponse.redirect(loginUrl);
  }
}
