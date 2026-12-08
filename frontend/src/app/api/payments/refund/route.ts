// 결제 취소 및 환불 + 미사용 이용권 회수 API
import { NextRequest, NextResponse } from "next/server";
import {
  attachSessionCookie,
  getOrCreateSessionUser,
  verifyAdminRequest,
} from "@/lib/auth";
import { refundOrder } from "@/lib/payments/service";

export async function POST(req: NextRequest) {
  try {
    const user = getOrCreateSessionUser(req);
    const adminCheck = verifyAdminRequest(req);
    const body = (await req.json()) as {
      orderId?: string;
      reason?: string;
    };

    if (!body.orderId) {
      return attachSessionCookie(
        NextResponse.json({ error: "orderId가 필요합니다." }, { status: 400 }),
        user
      );
    }

    const result = await refundOrder({
      orderId: body.orderId,
      userId: user.id,
      reason: body.reason || "보호자 환불 요청",
      isAdmin: adminCheck.ok,
    });

    return attachSessionCookie(NextResponse.json(result), user);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "REFUND_FAILED";
    const status =
      msg === "ORDER_NOT_FOUND"
        ? 404
        : msg === "ORDER_NOT_REFUNDABLE"
        ? 400
        : msg.startsWith("MOCK_BLOCKED")
        ? 403
        : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
