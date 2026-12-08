// 영상통화 진행 중 서버 기준 시간 측정, 하트비트, 60/30초 안내, 연결 실패 미차감 및 종료 정산 API
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getOrCreateSessionUser } from "@/lib/auth";
import { recordCallSessionEvent } from "@/lib/payments/service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = getOrCreateSessionUser(req);
    const { id } = await context.params;

    // sendBeacon은 text/plain 또는 application/json으로 전송될 수 있음
    const raw = await req.text();
    const body = (raw ? JSON.parse(raw) : {}) as {
      event?: "connected" | "conversation_started" | "heartbeat" | "failed" | "end";
      reason?: string;
      testElapsedOverrideSeconds?: number;
    };

    if (!body.event) {
      return attachSessionCookie(
        NextResponse.json({ error: "event 필드가 필요합니다." }, { status: 400 }),
        user
      );
    }

    const result = recordCallSessionEvent({
      userId: user.id,
      sessionId: id,
      event: body.event,
      reason: body.reason,
      testElapsedOverrideSeconds: body.testElapsedOverrideSeconds,
    });

    return attachSessionCookie(NextResponse.json(result), user);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "CALL_SESSION_EVENT_FAILED";
    const status = msg === "CALL_SESSION_NOT_FOUND" ? 404 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
