// 현재 로그인 회원의 보유 할인 쿠폰 조회 API (비로그인 방문자는 사용자 행을 만들지 않고 빈 배열 반환)
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getExistingSessionUser } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { listUserCoupons } from "@/lib/payments/service";

export async function GET(req: NextRequest) {
  try {
    const user = await getExistingSessionUser(req);
    if (!user || !user.isMember) {
      return NextResponse.json({ coupons: [], isMember: false });
    }
    const onlyAvailable = req.nextUrl.searchParams.get("available") === "1";
    const coupons = await listUserCoupons(user.id, { onlyAvailable });
    return attachSessionCookie(
      NextResponse.json({ coupons, isMember: true }),
      user
    );
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    console.error("GET /api/commerce/coupons error:", err);
    return NextResponse.json({ error: "쿠폰 목록을 불러오지 못했습니다." }, { status: 500 });
  }
}
