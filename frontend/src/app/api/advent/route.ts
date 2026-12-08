// 어드벤트 캘린더(12월 1일~25일) 열람 및 기록 API
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getOrCreateSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

export async function GET(req: NextRequest) {
  try {
    const user = getOrCreateSessionUser(req);
    const db = getDb();
    const rows = db
      .prepare(
        "SELECT day_number, claimed_at FROM advent_claims WHERE user_id = ? ORDER BY day_number ASC"
      )
      .all(user.id) as Array<{ day_number: number; claimed_at: string }>;

    const res = NextResponse.json({
      claimedDays: rows.map((r) => r.day_number),
    });
    return attachSessionCookie(res, user);
  } catch (err) {
    console.error("GET /api/advent error:", err);
    return NextResponse.json({ error: "어드벤트 기록 조회 실패" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = getOrCreateSessionUser(req);
    const body = (await req.json()) as { day?: number };
    const day = Number(body.day);
    if (!Number.isInteger(day) || day < 1 || day > 25) {
      return attachSessionCookie(
        NextResponse.json({ error: "1~25 사이의 날짜만 열 수 있습니다." }, { status: 400 }),
        user
      );
    }

    const db = getDb();
    db.prepare(
      "INSERT OR IGNORE INTO advent_claims (user_id, day_number, claimed_at) VALUES (?, ?, ?)"
    ).run(user.id, day, new Date().toISOString());

    const rows = db
      .prepare(
        "SELECT day_number FROM advent_claims WHERE user_id = ? ORDER BY day_number ASC"
      )
      .all(user.id) as Array<{ day_number: number }>;

    return attachSessionCookie(
      NextResponse.json({ claimedDays: rows.map((r) => r.day_number) }),
      user
    );
  } catch (err) {
    console.error("POST /api/advent error:", err);
    return NextResponse.json({ error: "어드벤트 열기 실패" }, { status: 500 });
  }
}
