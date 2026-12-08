// 비운영 전용 테스트 로그인 API: Supabase 없이 계정 연결 로직을 자동화 테스트로 검증 (운영에서는 404)
import { NextRequest, NextResponse } from "next/server";
import {
  detectClientContext,
  linkAuthIdentity,
  readSessionUserId,
  setUserSessionCookie,
} from "@/lib/auth";
import { DatabaseError } from "@/lib/db";

export async function POST(req: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  try {
    const body = (await req.json()) as { authUserId?: string; email?: string };
    const authUserId = (body.authUserId || "").trim();
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(authUserId)) {
      return NextResponse.json({ error: "authUserId 형식이 올바르지 않아요." }, { status: 400 });
    }

    const result = await linkAuthIdentity({
      currentUserId: readSessionUserId(req),
      identity: { authUserId: `test:${authUserId}`, email: body.email ?? null, provider: "test" },
      ...detectClientContext(req),
    });
    return setUserSessionCookie(NextResponse.json(result), result.userId);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "TEST_LOGIN_FAILED" },
      { status: 500 }
    );
  }
}
