// 현재 보호자의 로그인 상태 조회 API (회원 여부·이메일·로그인 기능 설정 여부)
import { NextRequest, NextResponse } from "next/server";
import { getExistingSessionUser } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { isSupabaseAuthConfigured } from "@/lib/supabaseAuth";

export async function GET(req: NextRequest) {
  try {
    // 방문만으로 사용자가 생기지 않도록 기존 사용자만 조회 (없으면 비회원)
    const user = await getExistingSessionUser(req);
    return NextResponse.json({
      isMember: user?.isMember ?? false,
      email: user?.email ?? null,
      authConfigured: isSupabaseAuthConfigured(),
    });
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    return NextResponse.json({ error: "로그인 상태를 확인하지 못했어요." }, { status: 500 });
  }
}
