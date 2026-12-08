// 서버 측 결제 검증 및 승인 API (PostgreSQL 행 잠금 + 멱등 지급)
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getOrCreateSessionUser, requireMember } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { confirmOrderPayment } from "@/lib/payments/service";

export async function POST(req: NextRequest) {
  try {
    const user = await getOrCreateSessionUser(req);
    const loginRequired = requireMember(user);
    if (loginRequired) return loginRequired;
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
