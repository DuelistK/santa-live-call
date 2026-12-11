// 가입 인증 메일 링크 확인:
// 1) 커스텀 템플릿(token_hash): 다른 브라우저(메일앱 인앱 브라우저)에서도 verifyOtp로 즉시 로그인
// 2) 기본 템플릿(code): 같은 브라우저면 exchangeCodeForSession으로 즉시 로그인,
//    다른 브라우저라 PKCE 검증 쿠키가 없으면 인증 완료 안내와 함께 로그인 화면으로 이동
import type { EmailOtpType } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { completeAppLogin, createSupabaseAuthClient, safeNextPath } from "@/lib/supabaseAuth";
import { termsPagePath } from "@/lib/terms";

const ALLOWED_TYPES: EmailOtpType[] = ["email", "signup"];

/** emailRedirectTo가 /auth/confirm?next=... 형태일 때 커스텀 템플릿의 {{ .RedirectTo }}에서 원래 next를 꺼낸다 */
function unwrapConfirmNext(raw: string | null, origin: string): string {
  const first = safeNextPath(raw, origin);
  if (first.startsWith("/auth/confirm")) {
    try {
      const inner = new URL(first, origin).searchParams.get("next");
      return safeNextPath(inner, origin);
    } catch {
      return "/store/account";
    }
  }
  return first;
}

function redirectNoStore(url: URL): NextResponse {
  const res = NextResponse.redirect(url);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const params = req.nextUrl.searchParams;
  const next = unwrapConfirmNext(params.get("next"), origin);
  const loginUrl = new URL("/login", origin);
  loginUrl.searchParams.set("next", next);

  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;
  const code = params.get("code");
  const supabase = createSupabaseAuthClient(req);

  if (!supabase) {
    loginUrl.searchParams.set("error", "로그인 기능이 아직 설정되지 않았어요.");
    return redirectNoStore(loginUrl);
  }

  try {
    if (tokenHash && type && ALLOWED_TYPES.includes(type)) {
      const { data, error } = await supabase.client.auth.verifyOtp({ type, token_hash: tokenHash });
      if (error || !data.user) {
        if (error) {
          console.warn("[auth/confirm] verifyOtp error", {
            status: error.status,
            code: error.code,
            message: error.message,
          });
        }
        loginUrl.searchParams.set(
          "error",
          "인증 링크가 만료되었거나 이미 사용되었어요. 가입이 완료되었다면 아래에서 바로 로그인해 주세요."
        );
        return redirectNoStore(loginUrl);
      }
      const res = redirectNoStore(new URL(next, origin));
      const login = await completeAppLogin(req, res, data.user);
      if (!login.termsAgreed) res.headers.set("Location", new URL(termsPagePath(next), origin).toString());
      return supabase.applyCookies(res);
    }

    if (code) {
      const hasPkceVerifier = req.cookies.getAll().some((c) => c.name.includes("code-verifier"));
      const { data, error } = await supabase.client.auth.exchangeCodeForSession(code);
      if (error || !data.user) {
        const msg = (error?.message || "").toLowerCase();
        const isPkceMissing = !hasPkceVerifier || msg.includes("code verifier") || msg.includes("pkce");
        if (error) {
          console.warn("[auth/confirm] exchangeCodeForSession error", {
            status: error.status,
            code: error.code,
            message: error.message,
            isPkceMissing,
          });
        }
        if (isPkceMissing) {
          // Supabase가 메일 인증을 마친 뒤 code를 붙여 보냈으나 메일앱 등 다른 브라우저라 PKCE 쿠키가 없는 경우:
          // 비로그인 상태로 상점에 떨어뜨리지 않고 인증 완료 안내와 함께 로그인 화면으로 보낸다
          loginUrl.searchParams.set("confirmed", "1");
          return redirectNoStore(loginUrl);
        }
        loginUrl.searchParams.set(
          "error",
          "인증 링크가 만료되었거나 이미 사용되었어요. 가입이 완료되었다면 아래에서 바로 로그인해 주세요."
        );
        return redirectNoStore(loginUrl);
      }
      const res = redirectNoStore(new URL(next, origin));
      const login = await completeAppLogin(req, res, data.user);
      if (!login.termsAgreed) res.headers.set("Location", new URL(termsPagePath(next), origin).toString());
      return supabase.applyCookies(res);
    }

    loginUrl.searchParams.set("error", "인증 링크가 올바르지 않아요.");
    return redirectNoStore(loginUrl);
  } catch (err) {
    console.error("GET /auth/confirm error:", err instanceof Error ? err.message : err);
    loginUrl.searchParams.set("error", "인증 처리 중 문제가 생겼어요.");
    return redirectNoStore(loginUrl);
  }
}
