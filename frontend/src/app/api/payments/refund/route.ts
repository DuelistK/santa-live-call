// 결제 취소 및 환불 + 미사용 이용권 회수 API (PostgreSQL 행 잠금 + 멱등 원장)
import { NextRequest, NextResponse } from "next/server";
import {
  attachSessionCookie,
  getExistingSessionUser,
  requireMember,
  verifyAdminRequest,
} from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { previewRefund, refundOrder } from "@/lib/payments/service";

/** 예상 환불액 조회 (보호자 확인용) */
export async function GET(req: NextRequest) {
  try {
    const user = await getExistingSessionUser(req);
    const loginRequired = requireMember(user);
    if (loginRequired || !user) return loginRequired!;
    const orderId = req.nextUrl.searchParams.get("orderId") || "";
    const result = await previewRefund({ orderId, userId: user.id });
    return attachSessionCookie(NextResponse.json(result), user);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    const msg = err instanceof Error ? err.message : "REFUND_PREVIEW_FAILED";
    return NextResponse.json({ error: msg }, { status: msg === "ORDER_NOT_FOUND" ? 404 : 400 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getExistingSessionUser(req);
    const adminCheck = verifyAdminRequest(req);
    if (!adminCheck.ok) {
      const loginRequired = requireMember(user);
      if (loginRequired || !user) return loginRequired!;
    }
    const body = (await req.json()) as {
      orderId?: string;
      reason?: string;
      /** 관리자 전용: 서비스 장애 등 사업자 책임이면 전액 환불 */
      fullRefund?: boolean;
    };

    if (!body.orderId) {
      const errRes = NextResponse.json({ error: "orderId가 필요합니다." }, { status: 400 });
      return user ? attachSessionCookie(errRes, user) : errRes;
    }

    const result = await refundOrder({
      orderId: body.orderId,
      userId: user?.id || adminCheck.actorId,
      reason: body.reason || "보호자 환불 요청",
      isAdmin: adminCheck.ok,
      fullRefund: adminCheck.ok && body.fullRefund === true,
    });

    const okRes = NextResponse.json(result);
    return user ? attachSessionCookie(okRes, user) : okRes;
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    const msg = err instanceof Error ? err.message : "REFUND_FAILED";
    const friendly: Record<string, string> = {
      REFUND_NOTHING_REMAINING: "남은 이용분이 없어 환불할 금액이 없어요.",
      REFUND_BLOCKED_CALL_IN_PROGRESS: "진행 중인 통화가 끝난 뒤에 환불을 신청해 주세요.",
    };
    if (friendly[msg]) {
      return NextResponse.json({ error: friendly[msg], code: msg }, { status: 400 });
    }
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
