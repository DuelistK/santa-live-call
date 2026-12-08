// 현재 사용자의 이용권 잔액, 구독, 주문, 결제, 환불, 사용량 원장 조회 API (PostgreSQL 비동기)
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getOrCreateSessionUser } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { getUserCommerceSummary } from "@/lib/payments/service";

export async function GET(req: NextRequest) {
  try {
    const user = await getOrCreateSessionUser(req);
    const summary = await getUserCommerceSummary({
      userId: user.id,
      displayName: user.displayName,
      platform: user.platform,
      country: user.country,
    });
    const res = NextResponse.json(summary);
    return attachSessionCookie(res, user);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    console.error("GET /api/commerce/me error:", err);
    return NextResponse.json(
      { error: "이용권 정보를 조회하지 못했습니다." },
      { status: 500 }
    );
  }
}
