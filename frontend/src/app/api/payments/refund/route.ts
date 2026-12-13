// 보호자 환불 신청 접수(관리자 검토 대기) 및 관리자 즉시 환불 API
import { NextRequest, NextResponse } from "next/server";
import {
  attachSessionCookie,
  getExistingSessionUser,
  requireMember,
  verifyAdminRequest,
} from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { previewRefund, refundOrder, requestRefundOrder } from "@/lib/payments/service";
import { notifyAdminRefundRequested } from "@/lib/notifyAdmin";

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

    // 관리자가 직접 호출한 경우에만 즉시 토스 취소·이용권 회수 수행
    if (adminCheck.ok) {
      const result = await refundOrder({
        orderId: body.orderId,
        userId: user?.id || adminCheck.actorId,
        reason: body.reason || "관리자 환불 승인",
        isAdmin: true,
        fullRefund: body.fullRefund === true,
      });
      const okRes = NextResponse.json(result);
      return user ? attachSessionCookie(okRes, user) : okRes;
    }

    // 일반 보호자 회원은 즉시 자동 환불하지 않고 'requested' 상태로 접수 + support@santaring.app 메일 알림
    const reqResult = await requestRefundOrder({
      orderId: body.orderId,
      userId: user!.id,
      reason: body.reason || "보호자 환불 요청",
    });

    if (!reqResult.duplicate) {
      // 메일 발송 실패가 환불 접수를 막지 않도록 안전하게 대기(최대 8초 타임아웃, 서버리스 조기 종료 방지)
      await notifyAdminRefundRequested({
        refundId: reqResult.refundId,
        orderId: body.orderId,
        orderNo: reqResult.orderNo,
        productName: reqResult.productName,
        orderAmount: reqResult.orderAmount,
        estimatedRefundAmount: reqResult.estimatedAmount,
        unusedRatio: reqResult.unusedRatio,
        lateFeeApplied: reqResult.lateFeeApplied,
        reason: body.reason || "보호자 환불 요청",
        userEmail: reqResult.userEmail,
        userId: user!.id,
        isTest: reqResult.isTest,
      }).catch(() => {});
    }

    return attachSessionCookie(
      NextResponse.json({
        ok: true,
        status: "requested",
        duplicate: reqResult.duplicate,
        refundId: reqResult.refundId,
        estimatedAmount: reqResult.estimatedAmount,
        message: reqResult.duplicate
          ? "이미 환불 검토 중인 주문이에요. 확인 후 안내해 드릴게요."
          : "환불 신청이 접수되었어요. 관리자 확인 후 순차 처리해 드립니다.",
      }),
      user!
    );
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    const msg = err instanceof Error ? err.message : "REFUND_FAILED";
    const friendly: Record<string, string> = {
      REFUND_NOTHING_REMAINING: "남은 이용분이 없어 환불을 신청할 수 없어요.",
      REFUND_BLOCKED_CALL_IN_PROGRESS: "진행 중인 통화가 끝난 뒤에 환불을 신청해 주세요.",
      ORDER_ALREADY_REFUNDED: "이미 환불이 완료된 주문이에요.",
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
