// 어드벤트 캘린더(12월 1일~25일) PostgreSQL 저장 API (사용자·아이 프로필별 격리)
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getOrCreateSessionUser } from "@/lib/auth";
import { DatabaseError, getDb } from "@/lib/db";

export async function GET(req: NextRequest) {
  try {
    const user = await getOrCreateSessionUser(req);
    const childProfileId = (
      req.nextUrl.searchParams.get("childProfileId") || "default"
    ).slice(0, 64);

    const db = await getDb();
    const rows = await db.query<{ day_number: number }>(
      "SELECT day_number FROM advent_claims WHERE user_id = $1 AND child_profile_id = $2 ORDER BY day_number ASC",
      [user.id, childProfileId]
    );

    const res = NextResponse.json({
      claimedDays: rows.map((r) => Number(r.day_number)),
    });
    return attachSessionCookie(res, user);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    console.error("GET /api/advent error:", err);
    return NextResponse.json({ error: "어드벤트 기록 조회 실패" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getOrCreateSessionUser(req);
    const body = (await req.json()) as { day?: number; childProfileId?: string };
    const day = Number(body.day);
    if (!Number.isInteger(day) || day < 1 || day > 25) {
      return attachSessionCookie(
        NextResponse.json({ error: "1~25 사이의 날짜만 열 수 있습니다." }, { status: 400 }),
        user
      );
    }

    const childProfileId = (body.childProfileId || "default").slice(0, 64);
    const db = await getDb();
    await db.execute(
      `INSERT INTO advent_claims (user_id, child_profile_id, day_number, claimed_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, child_profile_id, day_number) DO NOTHING`,
      [user.id, childProfileId, day, new Date().toISOString()]
    );

    const rows = await db.query<{ day_number: number }>(
      "SELECT day_number FROM advent_claims WHERE user_id = $1 AND child_profile_id = $2 ORDER BY day_number ASC",
      [user.id, childProfileId]
    );

    return attachSessionCookie(
      NextResponse.json({ claimedDays: rows.map((r) => Number(r.day_number)) }),
      user
    );
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    console.error("POST /api/advent error:", err);
    return NextResponse.json({ error: "어드벤트 열기 실패" }, { status: 500 });
  }
}
