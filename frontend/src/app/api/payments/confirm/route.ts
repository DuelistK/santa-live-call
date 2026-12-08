// 서버 측 결제 검증 및 승인 API (클라이언트 성공 화면만으로 절대 이용권을 지급하지 않음)
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getOrCreateSessionUser } from "@/lib/auth";
import { confirmOrderPayment } from "@/lib/payments/service";

export async function POST(req: NextRequest) {
  try {
    const user = getOrCreateSessionUser(req);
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
    const msg = err instanceof Error ? err.message : "PAYMENT_CONFIRM_FAILED";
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
