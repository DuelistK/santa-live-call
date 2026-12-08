// 구글·카카오 소셜 로그인 시작: Supabase 인증 페이지로 보내고 PKCE 검증값 쿠키를 남김
import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAuthClient, safeNextPath } from "@/lib/supabaseAuth";

const ALLOWED_PROVIDERS = ["google", "kakao"] as const;
type OAuthProvider = (typeof ALLOWED_PROVIDERS)[number];

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const providerParam = req.nextUrl.searchParams.get("provider") || "";
  const next = safeNextPath(req.nextUrl.searchParams.get("next"), origin);
  const loginUrl = new URL("/login", origin);
  loginUrl.searchParams.set("next", next);

  if (!ALLOWED_PROVIDERS.includes(providerParam as OAuthProvider)) {
    loginUrl.searchParams.set("error", "지원하지 않는 로그인 방식이에요.");
    return NextResponse.redirect(loginUrl);
  }

  const supabase = createSupabaseAuthClient(req);
  if (!supabase) {
    loginUrl.searchParams.set("error", "로그인 기능이 아직 설정되지 않았어요.");
    return NextResponse.redirect(loginUrl);
  }

  const callbackUrl = new URL("/auth/callback", origin);
  callbackUrl.searchParams.set("next", next);

  const { data, error } = await supabase.client.auth.signInWithOAuth({
    provider: providerParam as OAuthProvider,
    options: { redirectTo: callbackUrl.toString(), skipBrowserRedirect: true },
  });

  if (error || !data.url) {
    loginUrl.searchParams.set("error", "소셜 로그인을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.");
    return NextResponse.redirect(loginUrl);
  }

  return supabase.applyCookies(NextResponse.redirect(data.url));
}
