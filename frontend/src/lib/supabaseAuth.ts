// 서버 전용 Supabase Auth 클라이언트와 로그인 완료(앱 사용자 연결·세션 쿠키 설정) 헬퍼
import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { isIP } from "node:net";
import {
  detectClientContext,
  linkAuthIdentity,
  readSessionUserId,
  setUserSessionCookie,
} from "@/lib/auth";
import { hasCurrentTermsAgreement, recordTermsAgreement, termsAgreementFromMetadata } from "@/lib/terms";

export function isSupabaseAuthConfigured(): boolean {
  return getSupabaseAuthConfig() !== null;
}

function readEnv(name: string): string | null {
  const value = process.env[name]?.trim();
  return value && !value.startsWith("your_") ? value : null;
}

/**
 * secret 키(sb_secret_)가 있으면 그 키를 쓰고 사용자 IP를 Supabase에 전달합니다.
 * Supabase Auth의 IP 기준 요청 제한이 우리 서버 IP가 아니라 사용자별로 적용되게 하기 위해서입니다.
 * secret 키가 없으면 anon 키로 동작하고 IP는 전달하지 않습니다 (Supabase는 IP 전달에 secret 키만 받습니다).
 */
function getSupabaseAuthConfig(): { url: string; key: string; forwardClientIp: boolean } | null {
  const url = readEnv("SUPABASE_URL");
  if (!url) return null;
  const secretKey = readEnv("SUPABASE_SECRET_KEY");
  if (secretKey?.startsWith("sb_secret_")) return { url, key: secretKey, forwardClientIp: true };
  if (secretKey) {
    console.warn("SUPABASE_SECRET_KEY는 sb_secret_로 시작하는 키만 씁니다. 이 값은 무시하고 SUPABASE_ANON_KEY를 씁니다.");
  }
  const anonKey = readEnv("SUPABASE_ANON_KEY");
  return anonKey ? { url, key: anonKey, forwardClientIp: false } : null;
}

/** 배포 프록시(Vercel)가 붙여 주는 x-forwarded-for의 첫 값을 사용자 IP로 봅니다. 올바른 IP가 아니면 null. */
function readClientIp(req: NextRequest): string | null {
  const candidate =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim();
  return candidate && isIP(candidate) ? candidate : null;
}

/**
 * 요청 쿠키를 읽고, Supabase가 쓰려는 쿠키(PKCE 검증값·세션)를 모아 두었다가
 * applyCookies()로 응답에 붙이는 서버 클라이언트를 만듭니다. 키가 없으면 null.
 */
export function createSupabaseAuthClient(req: NextRequest) {
  const config = getSupabaseAuthConfig();
  if (!config) return null;

  const clientIp = config.forwardClientIp ? readClientIp(req) : null;
  const pending: Array<{ name: string; value: string; options: Record<string, unknown> }> = [];
  const client = createServerClient(config.url, config.key, {
    global: clientIp ? { headers: { "sb-forwarded-for": clientIp } } : undefined,
    cookies: {
      getAll: () => req.cookies.getAll().map((c) => ({ name: c.name, value: c.value })),
      setAll: (cookiesToSet) => {
        pending.push(...cookiesToSet);
      },
    },
  });

  const applyCookies = (res: NextResponse): NextResponse => {
    for (const c of pending) {
      res.cookies.set(c.name, c.value, c.options);
    }
    return res;
  };

  return { client, applyCookies };
}

/** 로그인 후 이동할 경로를 같은 사이트 안의 경로로만 제한합니다 (오픈 리다이렉트 방지). */
export function safeNextPath(next: string | null | undefined, origin?: string): string {
  const fallback = "/store/account";
  if (!next) return fallback;
  let path = next;
  if (origin && next.startsWith(origin)) {
    path = next.slice(origin.length) || "/";
  }
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) return fallback;
  return path;
}

/**
 * Supabase에서 확인된 사용자를 앱 사용자와 연결하고, 응답에 앱 세션 쿠키를 설정합니다.
 * 이메일 가입 화면에서 받은 약관 동의는 여기서 기록하고, 동의 기록이 있는지 함께 돌려줍니다.
 */
export async function completeAppLogin(
  req: NextRequest,
  res: NextResponse,
  supabaseUser: User
): Promise<{ userId: string; outcome: "existing" | "linked_current" | "created"; termsAgreed: boolean }> {
  const provider =
    (typeof supabaseUser.app_metadata?.provider === "string" && supabaseUser.app_metadata.provider) ||
    "email";
  const result = await linkAuthIdentity({
    currentUserId: readSessionUserId(req),
    identity: {
      authUserId: supabaseUser.id,
      email: supabaseUser.email ?? null,
      provider,
    },
    ...detectClientContext(req),
  });
  setUserSessionCookie(res, result.userId);
  const signupAgreement = termsAgreementFromMetadata(supabaseUser.user_metadata);
  if (signupAgreement) {
    await recordTermsAgreement({ userId: result.userId, agreedVia: "signup_form", agreedAt: signupAgreement.agreedAt });
  }
  return { ...result, termsAgreed: await hasCurrentTermsAgreement(result.userId) };
}
