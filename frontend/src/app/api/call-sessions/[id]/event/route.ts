// 영상통화 진행 중 PostgreSQL 서버 기준 시간 측정, 하트비트, 60/30초 안내, 연결 실패 미차감 및 종료 정산 API
import { after, NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getExistingSessionUser } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { notifyAdminSantaNoAnswer } from "@/lib/notifyAdmin";
import { hasRecentSantaNoAnswer, recordCallSessionEvent } from "@/lib/payments/service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getExistingSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "CALL_SESSION_NOT_FOUND" }, { status: 404 });
    }
    const { id } = await context.params;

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

    const result = await recordCallSessionEvent({
      userId: user.id,
      sessionId: id,
      event: body.event,
      reason: body.reason,
      testElapsedOverrideSeconds: body.testElapsedOverrideSeconds,
    });

    if (body.event === "failed" && body.reason === "santa_no_answer" && !result.alreadySettled) {
      // 알림은 응답을 보낸 뒤에 처리하고, 실패해도 통화 정산에는 영향을 주지 않는다
      after(async () => {
        try {
          if (!(await hasRecentSantaNoAnswer(id))) await notifyAdminSantaNoAnswer(id);
        } catch (err) {
          console.warn("[call-sessions] 산타 미응답 알림 실패:", err instanceof Error ? err.message : "unknown");
        }
      });
    }

    return attachSessionCookie(NextResponse.json(result), user);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    const msg = err instanceof Error ? err.message : "CALL_SESSION_EVENT_FAILED";
    const status = msg === "CALL_SESSION_NOT_FOUND" ? 404 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
