// 보호된 관리자 상품 등록/수정/가격변경/판매활성화 API (PostgreSQL 비동기 + 감사 로그)
import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { adminSaveProduct } from "@/lib/payments/service";
import { ProductType } from "@/types/commerce";

export async function POST(req: NextRequest) {
  const auth = verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "ADMIN_UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      id?: string;
      code?: string;
      name?: string;
      subtitle?: string;
      description?: string;
      productType?: ProductType;
      priceAmount?: number;
      currency?: string;
      priceStatus?: "tentative" | "confirmed";
      grantSeconds?: number;
      grantCallCount?: number;
      validityDays?: number | null;
      billingCycle?: "none" | "monthly" | "yearly";
      seasonEndAt?: string | null;
      premiumContent?: boolean;
      features?: string[];
      termsSummary?: string;
      isActive?: boolean;
      sortOrder?: number;
    };

    if (!body.code || !body.name || !body.productType) {
      return NextResponse.json(
        { error: "code, name, productType은 필수입니다." },
        { status: 400 }
      );
    }

    const saved = await adminSaveProduct({
      actorId: auth.actorId,
      id: body.id,
      code: body.code,
      name: body.name,
      subtitle: body.subtitle,
      description: body.description,
      productType: body.productType,
      priceAmount: Number(body.priceAmount ?? 0),
      currency: body.currency || "KRW",
      // 부분 수정(예: 판매 활성화 토글) 시 보내지 않은 필드가 기본값으로 기존 DB 값을 덮어쓰지 않도록 undefined 유지
      priceStatus: body.priceStatus,
      grantSeconds: Number(body.grantSeconds ?? 0),
      grantCallCount: body.grantCallCount !== undefined ? Number(body.grantCallCount) : undefined,
      validityDays: body.validityDays,
      billingCycle: body.billingCycle,
      seasonEndAt: body.seasonEndAt,
      premiumContent: body.premiumContent !== undefined ? Boolean(body.premiumContent) : undefined,
      features: Array.isArray(body.features) ? body.features : undefined,
      termsSummary: body.termsSummary,
      isActive: body.isActive,
      sortOrder: body.sortOrder,
    });

    return NextResponse.json({ ok: true, product: saved });
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    const msg = err instanceof Error ? err.message : "PRODUCT_SAVE_FAILED";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
