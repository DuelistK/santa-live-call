// 보호된 관리자 통합 대시보드 조회 API (PostgreSQL 비동기, 테스트/실제 데이터 구분, 원가 추적, 감사 로그)
import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { getAdminOverview } from "@/lib/payments/service";

export async function GET(req: NextRequest) {
  const auth = verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "ADMIN_UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const filterParam = req.nextUrl.searchParams.get("filter") || "all";
    const filter =
      filterParam === "live" || filterParam === "test" ? filterParam : "all";

    const data = await getAdminOverview(filter);
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    return NextResponse.json({ error: "관리자 현황 조회 실패" }, { status: 500 });
  }
}
