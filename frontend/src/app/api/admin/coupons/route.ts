// 관리자 전용: 신규 가입 할인 쿠폰 정책 조회·저장 및 개별 회원 수동 쿠폰 발급 API
import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import {
  adminIssueCouponToUser,
  adminUpdateSignupCouponPolicy,
  getSignupCouponPolicy,
} from "@/lib/payments/service";

export async function GET(req: NextRequest) {
  const adminCheck = verifyAdminRequest(req);
  if (!adminCheck.ok) {
    return NextResponse.json({ error: "ADMIN_UNAUTHORIZED" }, { status: 401 });
  }
  try {
    const policy = await getSignupCouponPolicy();
    return NextResponse.json({ policy });
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    return NextResponse.json({ error: "COUPON_POLICY_LOAD_FAILED" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const adminCheck = verifyAdminRequest(req);
  if (!adminCheck.ok) {
    return NextResponse.json({ error: "ADMIN_UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      enabled?: boolean;
      couponName?: string;
      discountPercent?: number;
      validDays?: number;
    };

    const policy = await adminUpdateSignupCouponPolicy({
      enabled: Boolean(body.enabled),
      couponName: String(body.couponName || ""),
      discountPercent: Number(body.discountPercent),
      validDays: Number(body.validDays),
      actorId: adminCheck.actorId,
    });

    return NextResponse.json({ ok: true, policy });
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    const msg = err instanceof Error ? err.message : "COUPON_POLICY_UPDATE_FAILED";
    const friendly: Record<string, string> = {
      COUPON_NAME_REQUIRED: "쿠폰명을 입력해 주세요 (1~50자).",
      COUPON_DISCOUNT_INVALID: "할인율은 1% ~ 90% 사이의 정수로 입력해 주세요.",
      COUPON_VALID_DAYS_INVALID: "사용 가능 기간(만료 기간)은 1일 ~ 365일 사이로 입력해 주세요.",
    };
    return NextResponse.json(
      { error: friendly[msg] || msg, code: msg },
      { status: friendly[msg] ? 400 : 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const adminCheck = verifyAdminRequest(req);
  if (!adminCheck.ok) {
    return NextResponse.json({ error: "ADMIN_UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      userLookup?: string;
      couponName?: string;
      discountPercent?: number;
      validDays?: number;
    };

    const result = await adminIssueCouponToUser({
      userLookup: String(body.userLookup || ""),
      couponName: body.couponName,
      discountPercent: body.discountPercent !== undefined ? Number(body.discountPercent) : undefined,
      validDays: body.validDays !== undefined ? Number(body.validDays) : undefined,
      actorId: adminCheck.actorId,
    });

    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    const msg = err instanceof Error ? err.message : "COUPON_ISSUE_FAILED";
    const friendly: Record<string, string> = {
      USER_LOOKUP_REQUIRED: "쿠폰을 발급할 회원의 이메일 또는 사용자 ID를 입력해 주세요.",
      USER_NOT_FOUND: "해당 이메일 또는 사용자 ID의 회원을 찾을 수 없습니다.",
      COUPON_DISCOUNT_INVALID: "할인율은 1% ~ 90% 사이의 정수로 입력해 주세요.",
      COUPON_VALID_DAYS_INVALID: "사용 가능 기간은 1일 ~ 365일 사이로 입력해 주세요.",
    };
    return NextResponse.json(
      { error: friendly[msg] || msg, code: msg },
      { status: msg === "USER_NOT_FOUND" ? 404 : friendly[msg] ? 400 : 500 }
    );
  }
}
