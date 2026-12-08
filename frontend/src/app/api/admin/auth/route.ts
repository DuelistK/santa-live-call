// 관리자 로그인/로그아웃 인증 API (PostgreSQL 감사 로그 기록, 프로덕션 ADMIN_ACCESS_KEY 필수)
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  clearAdminCookie,
  getExpectedAdminKey,
  setAdminCookie,
  verifyAdminRequest,
} from "@/lib/auth";
import { DatabaseError, getDb } from "@/lib/db";
import { writeAdminAuditLog } from "@/lib/payments/service";

export async function GET(req: NextRequest) {
  const check = verifyAdminRequest(req);
  return NextResponse.json({
    authenticated: check.ok,
    devHintAvailable: process.env.NODE_ENV !== "production",
  });
}

export async function POST(req: NextRequest) {
  try {
    const expected = getExpectedAdminKey();
    if (!expected) {
      return NextResponse.json(
        { error: "ADMIN_ACCESS_KEY 환경변수가 설정되지 않아 관리자 접근이 차단되었습니다." },
        { status: 503 }
      );
    }

    const body = (await req.json()) as { accessKey?: string };
    const provided = (body.accessKey || "").trim();
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return NextResponse.json(
        { error: "관리자 인증 키가 올바르지 않습니다." },
        { status: 401 }
      );
    }

    const db = await getDb();
    await writeAdminAuditLog(db, {
      actorId: "admin:console",
      action: "admin.login",
      targetType: "session",
      targetId: "console",
    });

    const res = NextResponse.json({ ok: true });
    return setAdminCookie(res, "admin:console");
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    return NextResponse.json({ error: "인증 처리 실패" }, { status: 400 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  return clearAdminCookie(res);
}
