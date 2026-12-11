// 가입 인증 메일 링크(token_hash) 확인: 메일을 다른 브라우저에서 열어도 인증되도록 verifyOtp 사용
import type { EmailOtpType } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { completeAppLogin, createSupabaseAuthClient, safeNextPath } from "@/lib/supabaseAuth";
import { termsPagePath } from "@/lib/terms";

const ALLOWED_TYPES: EmailOtpType[] = ["email", "signup"];

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const params = req.nextUrl.searchParams;
  const next = safeNextPath(params.get("next"), origin);
  const loginUrl = new URL("/login", origin);
  loginUrl.searchParams.set("next", next);

  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;
  const supabase = createSupabaseAuthClient(req);

  if (!tokenHash || !type || !ALLOWED_TYPES.includes(type) || !supabase) {
    loginUrl.searchParams.set("error", "인증 링크가 올바르지 않아요.");
    return NextResponse.redirect(loginUrl);
  }

  try {
    const { data, error } = await supabase.client.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error || !data.user) {
      if (error) {
        console.warn("[auth/confirm] supabase error", {
          status: error.status,
          code: error.code,
          message: error.message,
        });
      }
      loginUrl.searchParams.set("error", "인증 링크가 만료됐어요. 다시 로그인하거나 가입해 주세요.");
      return NextResponse.redirect(loginUrl);
    }
    const res = NextResponse.redirect(new URL(next, origin));
    const login = await completeAppLogin(req, res, data.user);
    if (!login.termsAgreed) res.headers.set("Location", new URL(termsPagePath(next), origin).toString());
    return supabase.applyCookies(res);
  } catch (err) {
    console.error("GET /auth/confirm error:", err instanceof Error ? err.message : err);
    loginUrl.searchParams.set("error", "인증 처리 중 문제가 생겼어요.");
    return NextResponse.redirect(loginUrl);
  }
}
