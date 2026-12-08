// 로그아웃 API: Supabase 세션을 끊고 앱 세션 쿠키를 지움 (다음 요청부터 비로그인 사용자로 동작)
import { NextRequest, NextResponse } from "next/server";
import { clearUserSessionCookie } from "@/lib/auth";
import { createSupabaseAuthClient } from "@/lib/supabaseAuth";

export async function POST(req: NextRequest) {
  const res = NextResponse.json({ ok: true });
  const supabase = createSupabaseAuthClient(req);
  if (supabase) {
    await supabase.client.auth.signOut().catch(() => {});
    supabase.applyCookies(res);
  }
  return clearUserSessionCookie(res);
}
