// 구독 해지 및 (개발/테스트 전용) 갱신·실패·만료 시뮬레이션 API (PostgreSQL 비동기)
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getExistingSessionUser, requireMember } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import {
  cancelUserSubscription,
  simulateSubscriptionEvent,
} from "@/lib/payments/service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getExistingSessionUser(req);
    const loginRequired = requireMember(user);
    if (loginRequired || !user) return loginRequired!;
    const { id } = await context.params;
    const body = (await req.json()) as {
      action?: "cancel" | "renew" | "fail_renewal" | "expire";
      reason?: string;
    };

    const action = body.action || "cancel";

    if (action === "cancel") {
      const result = await cancelUserSubscription({
        userId: user.id,
        subscriptionId: id,
        reason: body.reason || "보호자 구독 해지 요청",
      });
      return attachSessionCookie(NextResponse.json(result), user);
    }

    const simResult = await simulateSubscriptionEvent({
      userId: user.id,
      subscriptionId: id,
      action,
    });
    return attachSessionCookie(NextResponse.json(simResult), user);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    const msg = err instanceof Error ? err.message : "SUBSCRIPTION_ACTION_FAILED";
    const status = msg.startsWith("MOCK_BLOCKED")
      ? 403
      : msg === "SUBSCRIPTION_NOT_FOUND"
      ? 404
      : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
