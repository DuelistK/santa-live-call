// 현재 로그인 회원의 보유 할인 쿠폰 및 활성화된 신규 가입 이벤트 쿠폰 정책 조회 API
// (비로그인 방문자는 사용자 행을 만들지 않고 활성 이벤트 정책만 반환)
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getExistingSessionUser } from "@/lib/auth";
import { seasonalCouponName } from "@/lib/coupons";
import { DatabaseError } from "@/lib/db";
import { getSignupCouponPolicy, listUserCoupons } from "@/lib/payments/service";

export async function GET(req: NextRequest) {
  try {
    const [user, policy] = await Promise.all([
      getExistingSessionUser(req),
      getSignupCouponPolicy(),
    ]);

    const signupOffer = policy.enabled
      ? {
          enabled: true,
          couponName: seasonalCouponName(policy.couponName, new Date()),
          discountPercent: policy.discountPercent,
          validDays: policy.validDays,
          updatedAt: policy.updatedAt,
        }
      : null;

    if (!user || !user.isMember) {
      return NextResponse.json({
        coupons: [],
        isMember: false,
        signupOffer,
        hasUsedSignupCoupon: false,
      });
    }

    const onlyAvailable = req.nextUrl.searchParams.get("available") === "1";
    const allCoupons = await listUserCoupons(user.id, { onlyAvailable: false });
    const coupons = onlyAvailable
      ? allCoupons.filter((c) => c.status === "available")
      : allCoupons;
    const hasUsedSignupCoupon = allCoupons.some(
      (c) => c.sourceType === "signup_welcome" && c.status === "used"
    );

    return attachSessionCookie(
      NextResponse.json({
        coupons,
        isMember: true,
        signupOffer,
        hasUsedSignupCoupon,
      }),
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
