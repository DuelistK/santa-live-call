// 구매 복원 및 결제 내역·이용권 잔액 동기화 API
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getOrCreateSessionUser } from "@/lib/auth";
import { restoreAndSyncUserPurchases } from "@/lib/payments/service";

export async function POST(req: NextRequest) {
  try {
    const user = getOrCreateSessionUser(req);
    const result = await restoreAndSyncUserPurchases(user.id, user.platform);
    return attachSessionCookie(NextResponse.json(result), user);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "RESTORE_FAILED";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
