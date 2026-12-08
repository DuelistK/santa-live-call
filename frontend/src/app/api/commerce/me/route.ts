// 현재 사용자의 이용권 잔액, 구독, 주문, 결제, 환불, 사용량 원장 조회 API
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getOrCreateSessionUser } from "@/lib/auth";
import { getUserCommerceSummary } from "@/lib/payments/service";

export async function GET(req: NextRequest) {
  try {
    const user = getOrCreateSessionUser(req);
    const summary = getUserCommerceSummary({
      userId: user.id,
      displayName: user.displayName,
      platform: user.platform,
      country: user.country,
    });
    const res = NextResponse.json(summary);
    return attachSessionCookie(res, user);
  } catch (err) {
    console.error("GET /api/commerce/me error:", err);
    return NextResponse.json(
      { error: "이용권 정보를 조회하지 못했습니다." },
      { status: 500 }
    );
  }
}
