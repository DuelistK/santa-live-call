// 서버 DB 기반 상품 목록 조회 API (PostgreSQL 비동기)
import { NextRequest, NextResponse } from "next/server";
import { detectClientContext } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { listProducts } from "@/lib/payments/service";
import { withoutEndedEvePerk } from "@/lib/seasonalProduct";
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
    // 개발 환경에서만 ?eveAt=2026-12-26T10:00 으로 다른 날짜의 문구를 미리 볼 수 있다
    const eveAt =
      process.env.NODE_ENV !== "production" ? req.nextUrl.searchParams.get("eveAt") : null;
    const now = eveAt && !Number.isNaN(Date.parse(eveAt)) ? new Date(eveAt) : new Date();
    const products = (await listProducts(false)).map((p) => withoutEndedEvePerk(p, now));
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
