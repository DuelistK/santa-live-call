// 데이터베이스 연결 헬스체크 API (민감한 접속 문자열/비밀번호는 절대 노출하지 않음)
import { NextResponse } from "next/server";
import { checkDatabaseHealth } from "@/lib/db";

export async function GET() {
  const health = await checkDatabaseHealth();
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { ok: health.ok, status: health.ok ? "healthy" : "unhealthy" },
      { status: health.ok ? 200 : 503 }
    );
  }
  return NextResponse.json(health, { status: health.ok ? 200 : 503 });
}
