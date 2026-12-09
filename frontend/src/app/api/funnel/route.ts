// 가입·결제 흐름 이탈 측정 API: 화면 단계별 하루 방문 수를 1 올린다 (개인 식별 정보 저장 없음, 사용자 생성 없음)
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isFunnelClientStep, kstDay } from "@/lib/funnel";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { step?: unknown };
    if (!isFunnelClientStep(body.step)) {
      return NextResponse.json({ error: "알 수 없는 단계입니다." }, { status: 400 });
    }
    const db = await getDb();
    await db.execute(
      `INSERT INTO funnel_daily (day, step, count) VALUES ($1, $2, 1)
       ON CONFLICT (day, step) DO UPDATE SET count = funnel_daily.count + 1`,
      [kstDay(), body.step]
    );
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    // 측정 실패가 화면 이용을 막지 않도록 조용히 넘긴다
    console.warn("[funnel] 집계 실패:", err instanceof Error ? err.message : "unknown");
    return new NextResponse(null, { status: 204 });
  }
}
