// 보호된 관리자 통합 대시보드 조회 API (테스트/실제 데이터 구분, 원가 추적, 감사 로그)
import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/auth";
import { getAdminOverview } from "@/lib/payments/service";

export async function GET(req: NextRequest) {
  const auth = verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "ADMIN_UNAUTHORIZED" }, { status: 401 });
  }

  const filterParam = req.nextUrl.searchParams.get("filter") || "all";
  const filter =
    filterParam === "live" || filterParam === "test" ? filterParam : "all";

  return NextResponse.json(getAdminOverview(filter));
}
