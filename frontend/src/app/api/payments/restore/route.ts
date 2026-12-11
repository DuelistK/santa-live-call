// 구매 복원 및 결제 내역·이용권 잔액 동기화 API (PostgreSQL 비동기)
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getExistingSessionUser, requireMember } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { restoreAndSyncUserPurchases } from "@/lib/payments/service";

export async function POST(req: NextRequest) {
  try {
    const user = await getExistingSessionUser(req);
    const loginRequired = requireMember(user);
    if (loginRequired || !user) return loginRequired!;
    const result = await restoreAndSyncUserPurchases(user.id, user.platform);
    return attachSessionCookie(NextResponse.json(result), user);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    const msg = err instanceof Error ? err.message : "RESTORE_FAILED";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
