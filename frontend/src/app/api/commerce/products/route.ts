// 서버 DB 기반 상품 목록 조회 API (PostgreSQL 비동기)
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getOrCreateSessionUser } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { listProducts } from "@/lib/payments/service";
import {
  getAvailableProvidersForClient,
  isMockPaymentAllowed,
} from "@/lib/payments/policy";

export async function GET(req: NextRequest) {
  try {
    const user = await getOrCreateSessionUser(req);
    const products = await listProducts(false);
    const availableProviders = getAvailableProvidersForClient(
      user.platform,
      user.country
    );

    const res = NextResponse.json({
      products,
      availableProviders,
      mockPaymentAllowed: isMockPaymentAllowed(),
      platform: user.platform,
      country: user.country,
    });
    return attachSessionCookie(res, user);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    console.error("GET /api/commerce/products error:", err);
    return NextResponse.json(
      { error: "상품 목록을 불러오지 못했습니다." },
      { status: 500 }
    );
  }
}
