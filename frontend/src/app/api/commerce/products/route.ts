// 서버 DB 기반 상품 목록 조회 API (PostgreSQL 비동기)
import { NextRequest, NextResponse } from "next/server";
import { detectClientContext } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { listProducts } from "@/lib/payments/service";
import {
  getAvailableProvidersForClient,
  getPaymentProvider,
  isMockPaymentAllowed,
} from "@/lib/payments/policy";
import type { PGPaymentProvider } from "@/lib/payments/providers/pgProvider";

export async function GET(req: NextRequest) {
  try {
    // 상품 목록은 사용자와 무관하므로 사용자를 만들지 않고 플랫폼·국가만 판별
    const user = detectClientContext(req);
    const products = await listProducts(false);
    const availableProviders = getAvailableProvidersForClient(
      user.platform,
      user.country
    );
    const pgProvider = getPaymentProvider("pg") as PGPaymentProvider;

    const res = NextResponse.json({
      products,
      availableProviders,
      pgWidgetClientKey: pgProvider.getClientKey(),
      mockPaymentAllowed: isMockPaymentAllowed(),
      platform: user.platform,
      country: user.country,
    });
    return res;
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
