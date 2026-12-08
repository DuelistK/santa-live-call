// 서버 전용 Supabase Auth 클라이언트와 로그인 완료(앱 사용자 연결·세션 쿠키 설정) 헬퍼
import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import {
  detectClientContext,
  linkAuthIdentity,
  readSessionUserId,
  setUserSessionCookie,
} from "@/lib/auth";

export function isSupabaseAuthConfigured(): boolean {
  return getSupabaseAuthConfig() !== null;
}

function getSupabaseAuthConfig(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_ANON_KEY?.trim();
  if (!url || !key || url.startsWith("your_") || key.startsWith("your_")) return null;
  return { url, key };
}

/**
 * 요청 쿠키를 읽고, Supabase가 쓰려는 쿠키(PKCE 검증값·세션)를 모아 두었다가
 * applyCookies()로 응답에 붙이는 서버 클라이언트를 만듭니다. 키가 없으면 null.
 */
export function createSupabaseAuthClient(req: NextRequest) {
  const config = getSupabaseAuthConfig();
  if (!config) return null;

  const pending: Array<{ name: string; value: string; options: Record<string, unknown> }> = [];
  const client = createServerClient(config.url, config.key, {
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

/** Supabase에서 확인된 사용자를 앱 사용자와 연결하고, 응답에 앱 세션 쿠키를 설정합니다. */
export async function completeAppLogin(
  req: NextRequest,
  res: NextResponse,
  supabaseUser: User
): Promise<{ userId: string; outcome: "existing" | "linked_current" | "created" }> {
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
  return result;
}
