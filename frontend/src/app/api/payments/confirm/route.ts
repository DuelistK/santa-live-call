// 서버 측 결제 검증 및 승인 API (PostgreSQL 행 잠금 + 멱등 지급)
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getExistingSessionUser, requireMember } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { confirmOrderPayment } from "@/lib/payments/service";

export async function POST(req: NextRequest) {
  try {
    const user = await getExistingSessionUser(req);
    const loginRequired = requireMember(user);
    if (loginRequired || !user) return loginRequired!;
    const body = (await req.json()) as {
      orderId?: string;
      providerTxId?: string;
      mockOutcome?: "success" | "fail" | "cancel" | "network_disconnect";
      reportedAmount?: number;
      method?: string;
      appleSignedTransaction?: string;
      googlePurchaseToken?: string;
      pgPaymentKey?: string;
      eventId?: string;
    };

    if (!body.orderId) {
      return attachSessionCookie(
        NextResponse.json({ error: "orderId가 필요합니다." }, { status: 400 }),
        user
      );
    }

    const result = await confirmOrderPayment({
      userId: user.id,
      orderId: body.orderId,
      platform: user.platform,
      country: user.country,
      providerTxId: body.providerTxId,
      mockOutcome: body.mockOutcome,
      reportedAmount: body.reportedAmount,
      method: body.method,
      appleSignedTransaction: body.appleSignedTransaction,
      googlePurchaseToken: body.googlePurchaseToken,
      pgPaymentKey: body.pgPaymentKey,
      eventId: body.eventId,
    });

    const httpStatus = result.ok ? 200 : 400;
    return attachSessionCookie(NextResponse.json(result, { status: httpStatus }), user);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    const msg = err instanceof Error ? err.message : "PAYMENT_CONFIRM_FAILED";
    if (msg === "ORDER_EXPIRED") {
      return NextResponse.json(
        { error: "주문 유효 시간(30분)이 지났어요. 다시 주문을 진행해 주세요.", code: msg },
        { status: 400 }
      );
    }
    if (msg === "PRODUCT_DAILY_LIMIT_EXCEEDED") {
      return NextResponse.json(
        { error: "하루 결제 한도(5만원 미만)를 넘어 승인할 수 없어요.", code: msg },
        { status: 400 }
      );
    }
    if (msg === "COUPON_NO_LONGER_AVAILABLE") {
      return NextResponse.json(
        { error: "적용한 할인 쿠폰이 이미 사용되었거나 만료되어 승인할 수 없어요. 결제 화면에서 다시 진행해 주세요.", code: msg },
        { status: 400 }
      );
    }
    const status = msg.startsWith("MOCK_BLOCKED")
      ? 403
      : msg === "ORDER_NOT_FOUND"
      ? 404
      : msg === "PAYMENT_AMOUNT_MISMATCH"
      ? 400
      : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
