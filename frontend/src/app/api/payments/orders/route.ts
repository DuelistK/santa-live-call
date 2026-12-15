// 주문 생성 API (상품 가격·혜택은 클라이언트 입력을 무시하고 PostgreSQL 서버 DB에서만 검증·계산)
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getExistingSessionUser, requireMember } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { createOrder } from "@/lib/payments/service";
import { hasCurrentTermsAgreement, termsAgreementRequiredResponse } from "@/lib/terms";
import { PaymentProviderId } from "@/types/commerce";

export async function POST(req: NextRequest) {
  try {
    const user = await getExistingSessionUser(req);
    const loginRequired = requireMember(user);
    if (loginRequired || !user) return loginRequired!;
    // 약관 동의 기록이 없는 회원(기존 회원 포함)은 결제 전에 한 번 동의한다
    if (!(await hasCurrentTermsAgreement(user.id))) {
      return attachSessionCookie(termsAgreementRequiredResponse(), user);
    }
    const body = (await req.json()) as {
      productId?: string;
      provider?: PaymentProviderId;
      guardianVerified?: boolean;
      couponId?: string;
      idempotencyKey?: string;
    };

    if (!body.productId) {
      return attachSessionCookie(
        NextResponse.json({ error: "productId가 필요합니다." }, { status: 400 }),
        user
      );
    }

    const provider: PaymentProviderId = body.provider || "mock";

    const result = await createOrder({
      userId: user.id,
      productId: body.productId,
      provider,
      platform: user.platform,
      country: user.country,
      guardianVerified: Boolean(body.guardianVerified),
      couponId: typeof body.couponId === "string" ? body.couponId : undefined,
      idempotencyKey: body.idempotencyKey,
    });

    return attachSessionCookie(NextResponse.json(result, { status: 201 }), user);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    const msg = err instanceof Error ? err.message : "ORDER_CREATE_FAILED";
    if (msg === "PRODUCT_DAILY_LIMIT_EXCEEDED") {
      return NextResponse.json(
        { error: "하루 결제 한도(5만원 미만)를 넘어 오늘은 더 구매할 수 없어요. 내일 다시 시도해 주세요.", code: msg },
        { status: 400 }
      );
    }
    const couponErrors: Record<string, string> = {
      COUPON_NOT_FOUND: "선택한 쿠폰을 찾을 수 없어요. 쿠폰을 다시 확인해 주세요.",
      COUPON_ALREADY_USED: "이미 사용했거나 사용할 수 없는 쿠폰이에요.",
      COUPON_EXPIRED: "사용 기간이 만료된 쿠폰이에요.",
    };
    if (couponErrors[msg]) {
      return NextResponse.json({ error: couponErrors[msg], code: msg }, { status: 400 });
    }
    const status = msg.startsWith("MOCK_BLOCKED")
      ? 403
      : msg.startsWith("GUARDIAN_")
      ? 403
      : msg.startsWith("PROVIDER_")
      ? 400
      : msg.startsWith("PRODUCT_")
      ? 404
      : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
