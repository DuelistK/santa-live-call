// 관리자 전용 환불 신청 승인(토스 결제 취소 + 이용권 회수) / 반려 API
import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { approveRefundRequest, rejectRefundRequest } from "@/lib/payments/service";

export async function POST(req: NextRequest) {
  const adminCheck = verifyAdminRequest(req);
  if (!adminCheck.ok) {
    return NextResponse.json({ error: "ADMIN_UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      refundId?: string;
      action?: "approve" | "reject";
      adminNote?: string;
      fullRefund?: boolean;
    };

    if (!body.refundId || (body.action !== "approve" && body.action !== "reject")) {
      return NextResponse.json(
        { error: "refundId와 action('approve' | 'reject')이 필요합니다." },
        { status: 400 }
      );
    }

    if (body.action === "approve") {
      const result = await approveRefundRequest({
        refundId: body.refundId,
        actorId: adminCheck.actorId,
        adminNote: body.adminNote,
        fullRefund: body.fullRefund === true,
      });
      return NextResponse.json(result);
    }

    const result = await rejectRefundRequest({
      refundId: body.refundId,
      actorId: adminCheck.actorId,
      adminNote: body.adminNote,
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    const msg = err instanceof Error ? err.message : "ADMIN_REFUND_FAILED";
    const friendly: Record<string, string> = {
      REFUND_NOT_FOUND: "환불 요청을 찾을 수 없습니다.",
      REFUND_NOT_PENDING: "이미 처리된 환불 요청입니다.",
      REFUND_NOTHING_REMAINING: "남은 이용분이 0이어서 비례 환불할 금액이 없습니다. 사업자 책임이면 '전액 환불 승인'을 사용해 주세요.",
      REFUND_BLOCKED_CALL_IN_PROGRESS: "사용자가 현재 통화 중입니다. 통화 종료 후 승인해 주세요.",
    };
    const status = msg === "REFUND_NOT_FOUND" ? 404 : 400;
    return NextResponse.json({ error: friendly[msg] || msg, code: msg }, { status });
  }
}
