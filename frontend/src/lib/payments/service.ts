// Supabase PostgreSQL 기반 커머스(결제·구독·권한·환불·웹훅 멱등성) 및 영상통화 서버 과금·정산 핵심 서비스
// 모든 금전·잔액·권한·세션 트랜잭션은 PostgreSQL `SELECT ... FOR UPDATE` 행 잠금 + UNIQUE 멱등성 + CHECK(>=0)으로 보호됩니다.
import crypto from "node:crypto";
import {
  DbClient,
  generateId,
  getDb,
  lockUserForUpdate,
  runInTransaction,
} from "@/lib/db";
import { sanitizeForStorageOrLog } from "@/lib/auth";
import {
  AdminAuditLog,
  CallSessionRecord,
  ClientPlatform,
  CouponPolicy,
  EntitlementRecord,
  Order,
  OrderCouponSnapshot,
  PaymentProviderId,
  PaymentRecord,
  Product,
  ProductType,
  RefundRecord,
  SubscriptionRecord,
  UsageBalance,
  UsageLedgerEntry,
  UserCommerceSummary,
  UserCouponRecord,
  UserCouponStatus,
} from "@/types/commerce";
import { calculateCouponDiscount, seasonalCouponName } from "@/lib/coupons";
import {
  assertProviderAllowedForRequest,
  getAvailableProvidersForClient,
  getPaymentProvider,
  isMockPaymentAllowed,
} from "./policy";
import { PaymentProvider, PaymentVerificationInput } from "./types";

/** 주문번호로 결제를 조회할 수 있는 프로바이더 (현재 토스 pg) */
type PaymentProviderWithOrderLookup = PaymentProvider & {
  fetchPaymentByKey?: (paymentKey: string) => Promise<
    | {
        ok: true;
        payment: {
          paymentKey: string;
          orderId: string;
          status: string;
          totalAmount: number;
          balanceAmount?: number;
          method?: string | null;
        };
      }
    | { ok: false; code: string; message: string }
  >;
};
import { SHOW_SUBSCRIPTIONS } from "@/lib/features";
import { kstDay } from "@/lib/funnel";

// =========================================================================
// PostgreSQL Row -> 도메인 객체 매퍼 (TIMESTAMPTZ Date/String & JSONB 양방향 호환)
// =========================================================================
function toIso(val: unknown): string {
  if (!val) return "";
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function toIsoOrNull(val: unknown): string | null {
  if (val === null || val === undefined || val === "") return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function parseJsonField<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "object") return val as T;
  try {
    return JSON.parse(String(val)) as T;
  } catch {
    return fallback;
  }
}

function mapProduct(row: Record<string, unknown>): Product {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    subtitle: String(row.subtitle || ""),
    description: String(row.description || ""),
    productType: row.product_type as ProductType,
    priceAmount: Number(row.price_amount || 0),
    currency: String(row.currency || "KRW"),
    priceStatus: row.price_status === "confirmed" ? "confirmed" : "tentative",
    grantSeconds: Number(row.grant_seconds || 0),
    grantCallCount: Number(row.grant_call_count || 0),
    validityDays:
      row.validity_days === null || row.validity_days === undefined
        ? null
        : Number(row.validity_days),
    billingCycle: (row.billing_cycle as Product["billingCycle"]) || "none",
    seasonEndAt: toIsoOrNull(row.season_end_at),
    premiumContent: Boolean(row.premium_content),
    grantLetterCount: Number(row.grant_letter_count || 0),
    letterThemeRank: Number(row.letter_theme_rank || 0),
    features: parseJsonField<string[]>(row.features_json, []),
    termsSummary: String(row.terms_summary || ""),
    isActive: Boolean(row.is_active),
    sortOrder: Number(row.sort_order || 100),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapOrder(row: Record<string, unknown>): Order {
  const amount = Number(row.amount || 0);
  const discountAmount = Math.max(0, Number(row.discount_amount || 0));
  const originalAmount =
    row.original_amount !== null && row.original_amount !== undefined
      ? Number(row.original_amount)
      : amount + discountAmount;
  const couponSnapshot = parseJsonField<OrderCouponSnapshot | null>(row.coupon_snapshot_json, null);
  return {
    id: String(row.id),
    orderNo: String(row.order_no),
    userId: String(row.user_id),
    productId: String(row.product_id),
    productSnapshot: parseJsonField<Partial<Product>>(row.product_snapshot_json, {}),
    amount,
    originalAmount,
    discountAmount,
    couponId: row.coupon_id ? String(row.coupon_id) : null,
    couponSnapshot,
    currency: String(row.currency || "KRW"),
    provider: row.provider as PaymentProviderId,
    status: row.status as Order["status"],
    isTest: Boolean(row.is_test),
    guardianVerifiedAt: toIsoOrNull(row.guardian_verified_at),
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function isMissingCouponTableError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  const msg = err instanceof Error ? err.message : "";
  return code === "42P01" || msg.includes("coupon_policies") || msg.includes("user_coupons");
}

function mapCouponPolicy(row: Record<string, unknown>): CouponPolicy {
  return {
    id: String(row.id || "signup_welcome"),
    enabled: Boolean(row.enabled),
    couponName: String(row.coupon_name || "신규 가입 환영 할인 쿠폰"),
    discountPercent: Math.min(90, Math.max(1, Number(row.discount_percent || 10))),
    validDays: Math.min(365, Math.max(1, Number(row.valid_days || 7))),
    updatedBy: row.updated_by ? String(row.updated_by) : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapUserCoupon(row: Record<string, unknown>): UserCouponRecord {
  const rawStatus = String(row.status || "available") as UserCouponStatus;
  const expiresAt = toIso(row.expires_at);
  const effectiveStatus: UserCouponStatus =
    rawStatus === "available" && expiresAt && Date.parse(expiresAt) <= Date.now()
      ? "expired"
      : rawStatus;
  return {
    id: String(row.id),
    userId: String(row.user_id),
    policyId: row.policy_id ? String(row.policy_id) : null,
    sourceType: row.source_type === "admin_grant" ? "admin_grant" : "signup_welcome",
    couponName: String(row.coupon_name || "할인 쿠폰"),
    discountPercent: Math.min(90, Math.max(1, Number(row.discount_percent || 0))),
    status: effectiveStatus,
    issuedAt: toIso(row.issued_at),
    expiresAt,
    usedOrderId: row.used_order_id ? String(row.used_order_id) : null,
    usedAt: toIsoOrNull(row.used_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    userEmail: row.user_email !== undefined ? (row.user_email ? String(row.user_email) : null) : undefined,
  };
}

const DEFAULT_SIGNUP_COUPON_POLICY: CouponPolicy = {
  id: "signup_welcome",
  enabled: false,
  couponName: "신규 가입 환영 할인 쿠폰",
  discountPercent: 10,
  validDays: 7,
  updatedBy: null,
  createdAt: "",
  updatedAt: "",
};

/** 신규 가입 할인 쿠폰 정책 조회 (017 마이그레이션 미적용 DB에서도 안전 폴백) */
export async function getSignupCouponPolicy(client?: DbClient): Promise<CouponPolicy> {
  const db = client || (await getDb());
  try {
    const row = await db.queryOne("SELECT * FROM coupon_policies WHERE id = 'signup_welcome'");
    return row ? mapCouponPolicy(row) : DEFAULT_SIGNUP_COUPON_POLICY;
  } catch (err) {
    if (isMissingCouponTableError(err)) return DEFAULT_SIGNUP_COUPON_POLICY;
    throw err;
  }
}

/** 사용자 보유 쿠폰 조회 (만료된 사용 가능 쿠폰을 자동 만료 처리한 뒤 반환) */
export async function listUserCoupons(
  userId: string,
  options?: { onlyAvailable?: boolean }
): Promise<UserCouponRecord[]> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  try {
    await db.execute(
      `UPDATE user_coupons
       SET status = 'expired', updated_at = $1
       WHERE user_id = $2 AND status = 'available' AND expires_at <= $3`,
      [nowIso, userId, nowIso]
    );
    const rows = options?.onlyAvailable
      ? await db.query(
          `SELECT * FROM user_coupons
           WHERE user_id = $1 AND status = 'available' AND expires_at > $2
           ORDER BY expires_at ASC, discount_percent DESC`,
          [userId, nowIso]
        )
      : await db.query(
          `SELECT * FROM user_coupons
           WHERE user_id = $1
           ORDER BY CASE WHEN status = 'available' THEN 0 ELSE 1 END, expires_at ASC, created_at DESC
           LIMIT 30`,
          [userId]
        );
    return rows.map(mapUserCoupon);
  } catch (err) {
    if (isMissingCouponTableError(err)) return [];
    throw err;
  }
}

/** 관리자 전용: 신규 가입 할인 쿠폰 정책 설정 저장 */
export async function adminUpdateSignupCouponPolicy(params: {
  enabled: boolean;
  couponName: string;
  discountPercent: number;
  validDays: number;
  actorId: string;
}): Promise<CouponPolicy> {
  const couponName = params.couponName.trim().slice(0, 50);
  if (!couponName) {
    throw new Error("COUPON_NAME_REQUIRED");
  }
  const discountPercent = Math.floor(Number(params.discountPercent));
  if (!Number.isFinite(discountPercent) || discountPercent < 1 || discountPercent > 90) {
    throw new Error("COUPON_DISCOUNT_INVALID");
  }
  const validDays = Math.floor(Number(params.validDays));
  if (!Number.isFinite(validDays) || validDays < 1 || validDays > 365) {
    throw new Error("COUPON_VALID_DAYS_INVALID");
  }

  return runInTransaction(async (tx) => {
    const beforeRow = await tx.queryOne("SELECT * FROM coupon_policies WHERE id = 'signup_welcome' FOR UPDATE");
    const before = beforeRow ? mapCouponPolicy(beforeRow) : null;
    const nowIso = new Date().toISOString();

    await tx.execute(
      `INSERT INTO coupon_policies (
         id, enabled, coupon_name, discount_percent, valid_days, updated_by, created_at, updated_at
       ) VALUES ('signup_welcome', $1, $2, $3, $4, $5, $6, $6)
       ON CONFLICT (id) DO UPDATE SET
         enabled = EXCLUDED.enabled,
         coupon_name = EXCLUDED.coupon_name,
         discount_percent = EXCLUDED.discount_percent,
         valid_days = EXCLUDED.valid_days,
         updated_by = EXCLUDED.updated_by,
         updated_at = EXCLUDED.updated_at`,
      [Boolean(params.enabled), couponName, discountPercent, validDays, params.actorId, nowIso]
    );

    const afterRow = await tx.queryOne("SELECT * FROM coupon_policies WHERE id = 'signup_welcome'");
    const after = afterRow ? mapCouponPolicy(afterRow) : DEFAULT_SIGNUP_COUPON_POLICY;

    await writeAdminAuditLog(tx, {
      actorId: params.actorId,
      action: "coupon_policy.update",
      targetType: "coupon_policy",
      targetId: "signup_welcome",
      before,
      after,
    });

    return after;
  });
}

/** 관리자 전용: 특정 회원(이메일 또는 userId)에게 할인 쿠폰 수동 발급 (CS·테스트용) */
export async function adminIssueCouponToUser(params: {
  userLookup: string;
  couponName?: string;
  discountPercent?: number;
  validDays?: number;
  actorId: string;
}): Promise<{ coupon: UserCouponRecord; user: { id: string; email: string | null } }> {
  const lookup = params.userLookup.trim();
  if (!lookup) throw new Error("USER_LOOKUP_REQUIRED");

  return runInTransaction(async (tx) => {
    const userRow = await tx.queryOne<{ id: string; email: string | null }>(
      lookup.includes("@")
        ? "SELECT id, email FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1"
        : "SELECT id, email FROM users WHERE id = $1 LIMIT 1",
      [lookup]
    );
    if (!userRow) throw new Error("USER_NOT_FOUND");
    await lockUserForUpdate(tx, userRow.id);

    const policy = await getSignupCouponPolicy(tx);
    const couponName = seasonalCouponName(
      (params.couponName?.trim() || policy.couponName || "관리자 할인 쿠폰").slice(0, 50),
      new Date()
    );
    const discountPercent = Math.floor(
      params.discountPercent !== undefined ? Number(params.discountPercent) : policy.discountPercent
    );
    const validDays = Math.floor(
      params.validDays !== undefined ? Number(params.validDays) : policy.validDays
    );
    if (!Number.isFinite(discountPercent) || discountPercent < 1 || discountPercent > 90) {
      throw new Error("COUPON_DISCOUNT_INVALID");
    }
    if (!Number.isFinite(validDays) || validDays < 1 || validDays > 365) {
      throw new Error("COUPON_VALID_DAYS_INVALID");
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresAtIso = new Date(nowMs + validDays * 86_400_000).toISOString();
    const couponId = generateId("cpn");

    await tx.execute(
      `INSERT INTO user_coupons (
         id, user_id, policy_id, source_type, idempotency_key, coupon_name, discount_percent,
         status, issued_at, expires_at, created_at, updated_at
       ) VALUES ($1, $2, 'signup_welcome', 'admin_grant', NULL, $3, $4, 'available', $5, $6, $7, $8)`,
      [couponId, userRow.id, couponName, discountPercent, nowIso, expiresAtIso, nowIso, nowIso]
    );

    const inserted = await tx.queryOne("SELECT * FROM user_coupons WHERE id = $1", [couponId]);
    if (!inserted) throw new Error("COUPON_ISSUE_FAILED");
    const coupon = mapUserCoupon(inserted);

    await writeAdminAuditLog(tx, {
      actorId: params.actorId,
      action: "coupon.manual_issue",
      targetType: "user_coupon",
      targetId: couponId,
      before: null,
      after: {
        userId: userRow.id,
        email: userRow.email,
        couponName,
        discountPercent,
        validDays,
        expiresAt: expiresAtIso,
      },
    });

    return {
      coupon: { ...coupon, userEmail: userRow.email },
      user: { id: userRow.id, email: userRow.email },
    };
  });
}

function mapPayment(row: Record<string, unknown>): PaymentRecord {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    userId: String(row.user_id),
    provider: row.provider as PaymentProviderId,
    providerTxId: row.provider_tx_id ? String(row.provider_tx_id) : null,
    amount: Number(row.amount || 0),
    currency: String(row.currency || "KRW"),
    status: row.status as PaymentRecord["status"],
    method: String(row.method || "unknown"),
    safeMetadata: parseJsonField<Record<string, unknown>>(row.safe_metadata_json, {}),
    isTest: Boolean(row.is_test),
    approvedAt: toIsoOrNull(row.approved_at),
    failedReason: row.failed_reason ? String(row.failed_reason) : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapSubscription(row: Record<string, unknown>): SubscriptionRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    productId: String(row.product_id),
    productName: row.product_name ? String(row.product_name) : undefined,
    provider: row.provider as PaymentProviderId,
    providerSubId: row.provider_sub_id ? String(row.provider_sub_id) : null,
    billingCycle: (row.billing_cycle as "monthly" | "yearly") || "monthly",
    status: row.status as SubscriptionRecord["status"],
    autoRenew: Boolean(row.auto_renew),
    currentPeriodStart: toIso(row.current_period_start),
    currentPeriodEnd: toIso(row.current_period_end),
    nextBillingAt: toIsoOrNull(row.next_billing_at),
    cancelledAt: toIsoOrNull(row.cancelled_at),
    cancelReason: row.cancel_reason ? String(row.cancel_reason) : null,
    isTest: Boolean(row.is_test),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapEntitlement(row: Record<string, unknown>): EntitlementRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    sourceType: row.source_type as EntitlementRecord["sourceType"],
    sourceId: String(row.source_id),
    productId: row.product_id ? String(row.product_id) : null,
    productName: row.product_name ? String(row.product_name) : undefined,
    entitlementType: row.entitlement_type as EntitlementRecord["entitlementType"],
    status: row.status as EntitlementRecord["status"],
    grantedSeconds: Number(row.granted_seconds || 0),
    remainingSeconds: Number(row.remaining_seconds || 0),
    grantedCalls: Number(row.granted_calls || 0),
    remainingCalls: Number(row.remaining_calls || 0),
    grantedLetters: Number(row.granted_letters || 0),
    remainingLetters: Number(row.remaining_letters || 0),
    letterThemeRank: Number(row.letter_theme_rank || 0),
    startsAt: toIso(row.starts_at),
    expiresAt: toIsoOrNull(row.expires_at),
    isTest: Boolean(row.is_test),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapLedger(row: Record<string, unknown>): UsageLedgerEntry {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    deltaSeconds: Number(row.delta_seconds || 0),
    deltaCalls: Number(row.delta_calls || 0),
    balanceAfterSeconds: Number(row.balance_after_seconds || 0),
    balanceAfterCalls: Number(row.balance_after_calls || 0),
    reason: row.reason as UsageLedgerEntry["reason"],
    referenceType: String(row.reference_type),
    referenceId: String(row.reference_id),
    idempotencyKey: String(row.idempotency_key),
    note: String(row.note || ""),
    isTest: Boolean(row.is_test),
    createdAt: toIso(row.created_at),
  };
}

function mapCallSession(row: Record<string, unknown>): CallSessionRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    roomName: String(row.room_name),
    avatarProvider: String(row.avatar_provider || "anam"),
    status: row.status as CallSessionRecord["status"],
    allowedSecondsAtStart: Number(row.allowed_seconds_at_start || 0),
    startedAt: toIsoOrNull(row.started_at),
    conversationStartedAt: toIsoOrNull(row.conversation_started_at),
    lastHeartbeatAt: toIsoOrNull(row.last_heartbeat_at),
    endedAt: toIsoOrNull(row.ended_at),
    serverMeasuredSeconds: Number(row.server_measured_seconds || 0),
    billedSeconds: Number(row.billed_seconds || 0),
    billedCalls: Number(row.billed_calls || 0),
    estimatedApiCostKrw: Number(row.estimated_api_cost_krw || 0),
    deductedAt: toIsoOrNull(row.deducted_at),
    endReason: row.end_reason ? String(row.end_reason) : null,
    isTest: Boolean(row.is_test),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapRefund(row: Record<string, unknown>): RefundRecord {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    paymentId: row.payment_id ? String(row.payment_id) : null,
    userId: String(row.user_id),
    amount: Number(row.amount || 0),
    currency: String(row.currency || "KRW"),
    reason: String(row.reason || ""),
    status: row.status as RefundRecord["status"],
    revokedSeconds: Number(row.revoked_seconds || 0),
    revokedCalls: Number(row.revoked_calls || 0),
    providerRefundId: row.provider_refund_id ? String(row.provider_refund_id) : null,
    isTest: Boolean(row.is_test),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

// =========================================================================
// 원가 추정 헬퍼 (관리자 원가 추적용: 1분당 예상 원가 KRW)
// =========================================================================
export function estimateCallApiCostKrw(
  billedSeconds: number,
  avatarProvider: string
): number {
  if (billedSeconds <= 0) return 0;
  const minutes = billedSeconds / 60;
  const baseVoicePerMin = 35;
  const avatarPerMinMap: Record<string, number> = {
    anam: 110,
    hybrid: 85,
    simli: 14,
    loop: 0,
    lemonslice: 70,
    heygen: 140,
  };
  const avatarCost = avatarPerMinMap[avatarProvider] ?? 110;
  return Math.max(1, Math.round(minutes * (baseVoicePerMin + avatarCost)));
}

// =========================================================================
// 잔액 재계산 & 만료 처리 (호출 전 lockUserForUpdate(tx, userId)로 직렬화 보장)
// =========================================================================
export async function recomputeUserBalanceTx(
  tx: DbClient,
  userId: string
): Promise<UsageBalance> {
  const now = new Date().toISOString();

  await tx.execute(
    `UPDATE entitlements
     SET status = 'expired', remaining_seconds = 0, remaining_calls = 0, remaining_letters = 0, updated_at = $1
     WHERE user_id = $2 AND status = 'active' AND expires_at IS NOT NULL AND expires_at <= $3`,
    [now, userId, now]
  );

  await tx.execute(
    `UPDATE subscriptions
     SET status = 'expired', auto_renew = FALSE, next_billing_at = NULL, updated_at = $1
     WHERE user_id = $2
       AND status IN ('active', 'cancel_at_period_end', 'past_due')
       AND current_period_end <= $3`,
    [now, userId, now]
  );

  const agg = await tx.queryOne<{
    total_seconds: string | number;
    total_calls: string | number;
    has_premium: boolean;
    season_until: unknown;
    total_letters: string | number;
    letter_rank: string | number;
  }>(
    `SELECT
       COALESCE(SUM(remaining_seconds), 0) AS total_seconds,
       COALESCE(SUM(remaining_calls), 0) AS total_calls,
       COALESCE(SUM(remaining_letters), 0) AS total_letters,
       COALESCE(MAX(letter_theme_rank), 0) AS letter_rank,
       COALESCE(BOOL_OR(entitlement_type IN ('premium_content', 'season_pass')), FALSE) AS has_premium,
       MAX(CASE WHEN entitlement_type = 'season_pass' THEN expires_at ELSE NULL END) AS season_until
     FROM entitlements
     WHERE user_id = $1 AND status = 'active'`,
    [userId]
  );

  const activeSub = await tx.queryOne<{ id: string }>(
    `SELECT id FROM subscriptions
     WHERE user_id = $1 AND status IN ('active', 'cancel_at_period_end') AND current_period_end > $2
     LIMIT 1`,
    [userId, now]
  );

  const totalSeconds = Math.max(0, Number(agg?.total_seconds || 0));
  const totalCalls = Math.max(0, Number(agg?.total_calls || 0));
  const hasPremium = Boolean(agg?.has_premium) || Boolean(activeSub);
  const seasonUntil = toIsoOrNull(agg?.season_until);
  const totalLetters = Math.max(0, Number(agg?.total_letters || 0));
  const letterRank = Math.min(2, Math.max(0, Number(agg?.letter_rank || 0)));

  await tx.execute(
    `INSERT INTO usage_balances (
       user_id, available_seconds, available_calls, has_premium_content, active_season_pass_until,
       available_letters, letter_theme_rank, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (user_id) DO UPDATE SET
       available_seconds = EXCLUDED.available_seconds,
       available_calls = EXCLUDED.available_calls,
       has_premium_content = EXCLUDED.has_premium_content,
       active_season_pass_until = EXCLUDED.active_season_pass_until,
       available_letters = EXCLUDED.available_letters,
       letter_theme_rank = EXCLUDED.letter_theme_rank,
       updated_at = EXCLUDED.updated_at`,
    [userId, totalSeconds, totalCalls, hasPremium, seasonUntil, totalLetters, letterRank, now]
  );

  return {
    userId,
    availableSeconds: totalSeconds,
    availableCalls: totalCalls,
    hasPremiumContent: hasPremium,
    availableLetters: totalLetters,
    letterThemeRank: letterRank,
    activeSeasonPassUntil: seasonUntil,
    updatedAt: now,
  };
}

/**
 * 산타 편지 1통을 차감한다. 만료가 빠른 이용권부터 쓰며, 호출 전에 사용자 행을 잠가야 한다.
 * 쓸 수 있는 편지가 없으면 null을 돌려준다.
 */
export async function consumeLetterCreditTx(
  tx: DbClient,
  userId: string
): Promise<{ entitlementId: string } | null> {
  const row = await tx.queryOne<{ id: string; remaining_letters: number }>(
    `SELECT id, remaining_letters FROM entitlements
     WHERE user_id = $1 AND status = 'active' AND remaining_letters > 0
       AND (expires_at IS NULL OR expires_at > $2)
     ORDER BY expires_at ASC NULLS LAST, created_at ASC
     LIMIT 1
     FOR UPDATE`,
    [userId, new Date().toISOString()]
  );
  if (!row) return null;
  await tx.execute(
    "UPDATE entitlements SET remaining_letters = remaining_letters - 1, updated_at = $1 WHERE id = $2",
    [new Date().toISOString(), row.id]
  );
  return { entitlementId: String(row.id) };
}

// =========================================================================
// 비정상 종료(하트비트 끊김) 통화 세션 자동 정산
// =========================================================================
export async function settleStaleCallSessionsTx(
  tx: DbClient,
  userId: string,
  staleThresholdSec = 45
): Promise<number> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cutoffIso = new Date(nowMs - staleThresholdSec * 1000).toISOString();

  const staleRows = await tx.query(
    `SELECT * FROM call_sessions
     WHERE user_id = $1
       AND status IN ('issued', 'connected', 'conversation_started')
       AND deducted_at IS NULL
       AND COALESCE(last_heartbeat_at, started_at, created_at) < $2
     FOR UPDATE`,
    [userId, cutoffIso]
  );

  let settled = 0;
  for (const row of staleRows) {
    const sess = mapCallSession(row);
    if (!sess.conversationStartedAt) {
      await tx.execute(
        `UPDATE call_sessions
         SET status = 'abandoned', ended_at = $1, server_measured_seconds = 0,
             billed_seconds = 0, billed_calls = 0, deducted_at = $2,
             end_reason = 'abandoned_before_conversation', updated_at = $3
         WHERE id = $4 AND deducted_at IS NULL`,
        [nowIso, nowIso, nowIso, sess.id]
      );
      settled += 1;
      continue;
    }

    const convStartMs = Date.parse(sess.conversationStartedAt);
    const lastActiveMs = Date.parse(sess.lastHeartbeatAt || sess.conversationStartedAt);
    const measuredSec = Math.max(
      1,
      Math.min(
        sess.allowedSecondsAtStart,
        Math.round(Math.max(0, lastActiveMs - convStartMs) / 1000)
      )
    );

    await deductCallUsageTx(tx, sess, measuredSec, "abnormal_disconnect_settled", "abandoned");
    settled += 1;
  }

  return settled;
}

// FIFO(유효기간 임박 순) 권한 차감 + 행 잠금(FOR UPDATE) + 멱등 원장 기록
async function deductCallUsageTx(
  tx: DbClient,
  session: CallSessionRecord,
  billedSeconds: number,
  endReason: string,
  finalStatus: "ended" | "abandoned" | "failed"
): Promise<{ billedSeconds: number; billedCalls: number; balance: UsageBalance }> {
  const now = new Date().toISOString();
  const idemKey = `call_deduct:${session.id}`;

  const existingLedger = await tx.queryOne<{ id: string }>(
    "SELECT id FROM usage_ledger WHERE idempotency_key = $1",
    [idemKey]
  );

  if (existingLedger || session.deductedAt) {
    const bal = await recomputeUserBalanceTx(tx, session.userId);
    return {
      billedSeconds: session.billedSeconds,
      billedCalls: session.billedCalls,
      balance: bal,
    };
  }

  let toDeductSec = Math.max(0, Math.round(billedSeconds));
  let deductedCalls = 0;

  if (toDeductSec > 0) {
    const activeEnts = await tx.query(
      `SELECT * FROM entitlements
       WHERE user_id = $1 AND status = 'active' AND (remaining_seconds > 0 OR remaining_calls > 0)
       ORDER BY CASE WHEN expires_at IS NULL THEN 1 ELSE 0 END, expires_at ASC, created_at ASC
       FOR UPDATE`,
      [session.userId]
    );

    let remainingToDeduct = toDeductSec;
    for (const entRow of activeEnts) {
      if (remainingToDeduct <= 0) break;
      const ent = mapEntitlement(entRow);
      if (ent.remainingSeconds > 0) {
        const take = Math.min(ent.remainingSeconds, remainingToDeduct);
        const nextRemSec = Math.max(0, ent.remainingSeconds - take);
        let nextRemCalls = ent.remainingCalls;
        if (ent.remainingCalls > 0 && deductedCalls === 0) {
          nextRemCalls = Math.max(0, ent.remainingCalls - 1);
          deductedCalls = 1;
        }
        await tx.execute(
          "UPDATE entitlements SET remaining_seconds = $1, remaining_calls = $2, updated_at = $3 WHERE id = $4",
          [nextRemSec, nextRemCalls, now, ent.id]
        );
        remainingToDeduct -= take;
      }
    }
    toDeductSec = toDeductSec - remainingToDeduct;
  }

  const estCost = estimateCallApiCostKrw(toDeductSec, session.avatarProvider);

  await tx.execute(
    `UPDATE call_sessions
     SET status = $1, ended_at = $2, server_measured_seconds = $3,
         billed_seconds = $4, billed_calls = $5, estimated_api_cost_krw = $6,
         deducted_at = $7, end_reason = $8, updated_at = $9
     WHERE id = $10`,
    [
      finalStatus,
      now,
      Math.max(0, Math.round(billedSeconds)),
      toDeductSec,
      deductedCalls,
      estCost,
      now,
      endReason,
      now,
      session.id,
    ]
  );

  const balance = await recomputeUserBalanceTx(tx, session.userId);

  if (toDeductSec > 0 || deductedCalls > 0) {
    await tx.execute(
      `INSERT INTO usage_ledger (
         id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
         reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 'call_deduction', 'call_session', $7, $8, $9, $10, $11)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        generateId("ldg"),
        session.userId,
        -toDeductSec,
        -deductedCalls,
        balance.availableSeconds,
        balance.availableCalls,
        session.id,
        idemKey,
        `영상통화 ${toDeductSec}초 사용 정산 (${endReason})`,
        session.isTest,
        now,
      ]
    );
  }

  return { billedSeconds: toDeductSec, billedCalls: deductedCalls, balance };
}

// =========================================================================
// 상품 조회
// =========================================================================
export async function listProducts(includeInactive = false): Promise<Product[]> {
  const db = await getDb();
  const rows = includeInactive
    ? await db.query("SELECT * FROM products ORDER BY sort_order ASC, created_at ASC")
    : await db.query(
        "SELECT * FROM products WHERE is_active = TRUE ORDER BY sort_order ASC, created_at ASC"
      );
  return rows.map(mapProduct);
}

export async function getProductById(
  productId: string,
  client?: DbClient
): Promise<Product | null> {
  const db = client || (await getDb());
  const row = await db.queryOne("SELECT * FROM products WHERE id = $1", [productId]);
  return row ? mapProduct(row) : null;
}

// =========================================================================
// 주문 생성 (가격·상품 정보는 반드시 서버 DB 기준으로만 결정)
// =========================================================================
/** 1인 1일 결제 한도 (이 금액 미만까지 허용). 토스 심사 기준: 충전형 서비스는 1일 5만원 미만 */
export const DAILY_PURCHASE_LIMIT_KRW = 50_000;

export async function createOrder(params: {
  userId: string;
  productId: string;
  provider: PaymentProviderId;
  platform: ClientPlatform;
  country: string;
  guardianVerified: boolean;
  couponId?: string;
  idempotencyKey?: string;
}) {
  if (!params.guardianVerified) {
    throw new Error("GUARDIAN_VERIFICATION_REQUIRED");
  }

  const provider = assertProviderAllowedForRequest(
    params.provider,
    params.platform,
    params.country
  );

  const product = await getProductById(params.productId);
  if (!product || !product.isActive) {
    throw new Error("PRODUCT_NOT_AVAILABLE");
  }
  // 정기 구독은 빌링 계약 전까지 판매하지 않는다 (화면에서 숨긴 것과 별개로 서버에서도 차단)
  if (product.productType === "subscription" && !SHOW_SUBSCRIPTIONS) {
    throw new Error("PRODUCT_NOT_AVAILABLE");
  }

  const order = await runInTransaction(async (tx) => {
    await lockUserForUpdate(tx, params.userId);

    if (params.idempotencyKey) {
      const existing = await tx.queryOne(
        "SELECT * FROM orders WHERE idempotency_key = $1 AND user_id = $2",
        [params.idempotencyKey, params.userId]
      );
      if (existing) {
        return mapOrder(existing);
      }
    }

    const now = new Date().toISOString();
    const originalAmount = product.priceAmount;
    let finalAmount = originalAmount;
    let discountAmount = 0;
    let appliedCouponId: string | null = null;
    let couponSnapshot: OrderCouponSnapshot | null = null;

    if (params.couponId && params.couponId.trim()) {
      const reqCouponId = params.couponId.trim();
      const couponRow = await tx.queryOne<{
        id: string;
        coupon_name: string;
        discount_percent: number;
        status: string;
        expires_at: string | Date;
      }>(
        "SELECT id, coupon_name, discount_percent, status, expires_at FROM user_coupons WHERE id = $1 AND user_id = $2 FOR UPDATE",
        [reqCouponId, params.userId]
      );
      if (!couponRow) {
        throw new Error("COUPON_NOT_FOUND");
      }
      if (couponRow.status !== "available") {
        throw new Error("COUPON_ALREADY_USED");
      }
      const expIso = toIso(couponRow.expires_at);
      if (!expIso || Date.parse(expIso) <= Date.now()) {
        await tx.execute(
          "UPDATE user_coupons SET status = 'expired', updated_at = $1 WHERE id = $2",
          [now, couponRow.id]
        );
        throw new Error("COUPON_EXPIRED");
      }
      const calc = calculateCouponDiscount(originalAmount, Number(couponRow.discount_percent));
      finalAmount = calc.finalAmount;
      discountAmount = calc.discountAmount;
      appliedCouponId = couponRow.id;
      couponSnapshot = {
        id: couponRow.id,
        couponName: String(couponRow.coupon_name),
        discountPercent: calc.discountPercent,
      };
    }

    // 충전형 서비스 카드 심사 기준: 1인 1일(한국 시간) 결제 합계 5만원 미만.
    // 결제 완료 주문과 막 만든(30분 이내) 대기 주문을 합쳐 본다
    const kstNow = new Date(Date.now() + 9 * 3600_000);
    const kstMidnightUtc = new Date(
      Date.UTC(kstNow.getUTCFullYear(), kstNow.getUTCMonth(), kstNow.getUTCDate()) - 9 * 3600_000
    ).toISOString();
    const todayRow = await tx.queryOne<{ total: string | number | null }>(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM orders
       WHERE user_id = $1 AND created_at >= $2
         AND (status = 'paid' OR (status IN ('created', 'pending') AND created_at > NOW() - INTERVAL '30 minutes'))`,
      [params.userId, kstMidnightUtc]
    );
    if (Number(todayRow?.total || 0) + finalAmount >= DAILY_PURCHASE_LIMIT_KRW) {
      throw new Error("PRODUCT_DAILY_LIMIT_EXCEEDED");
    }

    const orderId = generateId("ord");
    const orderNo = `SNT-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${crypto
      .randomBytes(3)
      .toString("hex")
      .toUpperCase()}`;

    await tx.execute(
      `INSERT INTO orders (
         id, order_no, user_id, product_id, product_snapshot_json,
         amount, original_amount, discount_amount, coupon_id, coupon_snapshot_json,
         currency, provider, status, is_test, guardian_verified_at,
         idempotency_key, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10::jsonb, $11, $12, 'pending', $13, $14, $15, $16, $17)`,
      [
        orderId,
        orderNo,
        params.userId,
        product.id,
        JSON.stringify(product),
        finalAmount,
        originalAmount,
        discountAmount,
        appliedCouponId,
        couponSnapshot ? JSON.stringify(couponSnapshot) : null,
        product.currency,
        provider.id,
        provider.isTestOnly,
        now,
        params.idempotencyKey || null,
        now,
        now,
      ]
    );

    const inserted = await tx.queryOne("SELECT * FROM orders WHERE id = $1", [orderId]);
    if (!inserted) throw new Error("ORDER_CREATE_FAILED");
    return mapOrder(inserted);
  });

  const paymentRequest = await provider.requestPayment(order, product);
  return { order, product, paymentRequest };
}

// =========================================================================
// 주문 승인 후 권한 지급 (행 잠금 + usage_ledger UNIQUE 멱등성 보장)
// =========================================================================
async function grantEntitlementsForOrderTx(
  tx: DbClient,
  order: Order,
  product: Product,
  providerSubId?: string
): Promise<{ granted: boolean; balance: UsageBalance; subscription?: SubscriptionRecord }> {
  const now = new Date();
  const nowIso = now.toISOString();
  const ledgerIdemKey = `order_grant:${order.id}`;

  const existingGrant = await tx.queryOne<{ id: string }>(
    "SELECT id FROM usage_ledger WHERE idempotency_key = $1",
    [ledgerIdemKey]
  );

  if (existingGrant) {
    return { granted: false, balance: await recomputeUserBalanceTx(tx, order.userId) };
  }

  let expiresAt: string | null = null;
  if (product.productType === "season_pass" && product.seasonEndAt) {
    expiresAt = product.seasonEndAt;
  } else if (product.validityDays && product.validityDays > 0) {
    expiresAt = new Date(
      now.getTime() + product.validityDays * 86_400_000
    ).toISOString();
  }

  let createdSub: SubscriptionRecord | undefined;
  let sourceType: EntitlementRecord["sourceType"] = "order";
  let sourceId = order.id;

  if (product.productType === "subscription") {
    sourceType = "subscription";
    const cycle = product.billingCycle === "yearly" ? "yearly" : "monthly";
    const periodDays = cycle === "yearly" ? 365 : 30;
    const periodEndIso = new Date(now.getTime() + periodDays * 86_400_000).toISOString();
    expiresAt = periodEndIso;

    const subId = generateId("sub");
    sourceId = subId;

    await tx.execute(
      `INSERT INTO subscriptions (
         id, user_id, product_id, provider, provider_sub_id, billing_cycle,
         status, auto_renew, current_period_start, current_period_end,
         next_billing_at, is_test, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 'active', TRUE, $7, $8, $9, $10, $11, $12)`,
      [
        subId,
        order.userId,
        product.id,
        order.provider,
        providerSubId || `sub_${order.orderNo}`,
        cycle,
        nowIso,
        periodEndIso,
        periodEndIso,
        order.isTest,
        nowIso,
        nowIso,
      ]
    );

    const subRow = await tx.queryOne(
      `SELECT s.*, p.name AS product_name FROM subscriptions s
       LEFT JOIN products p ON p.id = s.product_id WHERE s.id = $1`,
      [subId]
    );
    if (subRow) createdSub = mapSubscription(subRow);
  } else if (product.productType === "season_pass") {
    sourceType = "season_pass";
  }

  const entType: EntitlementRecord["entitlementType"] =
    product.productType === "season_pass"
      ? "season_pass"
      : product.productType === "one_time_count"
      ? "call_count"
      : "call_time";

  await tx.execute(
    `INSERT INTO entitlements (
       id, user_id, source_type, source_id, product_id, entitlement_type,
       status, granted_seconds, remaining_seconds, granted_calls, remaining_calls,
       granted_letters, remaining_letters, letter_theme_rank,
       starts_at, expires_at, is_test, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, $8, $9, $10, $16, $16, $17, $11, $12, $13, $14, $15)`,
    [
      generateId("ent"),
      order.userId,
      sourceType,
      sourceId,
      product.id,
      entType,
      product.grantSeconds,
      product.grantSeconds,
      product.grantCallCount,
      product.grantCallCount,
      nowIso,
      expiresAt,
      order.isTest,
      nowIso,
      nowIso,
      product.grantLetterCount,
      product.letterThemeRank,
    ]
  );

  if (product.premiumContent && entType !== "season_pass") {
    await tx.execute(
      `INSERT INTO entitlements (
         id, user_id, source_type, source_id, product_id, entitlement_type,
         status, granted_seconds, remaining_seconds, granted_calls, remaining_calls,
         starts_at, expires_at, is_test, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, 'premium_content', 'active', 0, 0, 0, 0, $6, $7, $8, $9, $10)`,
      [
        generateId("ent"),
        order.userId,
        sourceType,
        sourceId,
        product.id,
        nowIso,
        expiresAt,
        order.isTest,
        nowIso,
        nowIso,
      ]
    );
  }

  const balance = await recomputeUserBalanceTx(tx, order.userId);

  // 쿠폰이 적용된 주문이면 결제 완료와 같은 트랜잭션에서 쿠폰을 사용 완료 처리한다
  if (order.couponId) {
    await tx.execute(
      `UPDATE user_coupons
       SET status = 'used', used_order_id = $2, used_at = $3, updated_at = $3
       WHERE id = $1 AND user_id = $4 AND status = 'available'`,
      [order.couponId, order.id, nowIso, order.userId]
    );
  }

  const couponNote =
    order.couponSnapshot && order.discountAmount && order.discountAmount > 0
      ? ` (${order.couponSnapshot.couponName} ${order.couponSnapshot.discountPercent}% 할인)`
      : "";

  await tx.execute(
    `INSERT INTO usage_ledger (
       id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
       reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 'purchase_grant', 'order', $7, $8, $9, $10, $11)`,
    [
      generateId("ldg"),
      order.userId,
      product.grantSeconds,
      product.grantCallCount,
      balance.availableSeconds,
      balance.availableCalls,
      order.id,
      ledgerIdemKey,
      `${product.name} 결제 완료 지급${couponNote}`,
      order.isTest,
      nowIso,
    ]
  );

  return { granted: true, balance, subscription: createdSub };
}

// =========================================================================
// 서버 측 결제 승인 및 검증 (클라이언트 성공 화면만으로 절대 지급하지 않음)
// =========================================================================
export async function confirmOrderPayment(params: {
  userId: string;
  orderId: string;
  platform: ClientPlatform;
  country: string;
  providerTxId?: string;
  mockOutcome?: PaymentVerificationInput["mockOutcome"];
  reportedAmount?: number;
  method?: string;
  appleSignedTransaction?: string;
  googlePurchaseToken?: string;
  pgPaymentKey?: string;
  eventId?: string;
}) {
  const db = await getDb();
  const orderRow = await db.queryOne(
    "SELECT * FROM orders WHERE id = $1 AND user_id = $2",
    [params.orderId, params.userId]
  );

  if (!orderRow) {
    throw new Error("ORDER_NOT_FOUND");
  }
  const initialOrder = mapOrder(orderRow);
  const product = await getProductById(initialOrder.productId, db);
  if (!product) {
    throw new Error("PRODUCT_NOT_FOUND");
  }

  const provider = assertProviderAllowedForRequest(
    initialOrder.provider,
    params.platform,
    params.country
  );

  if (initialOrder.status === "paid") {
    const balance = await runInTransaction(async (tx) => {
      await lockUserForUpdate(tx, initialOrder.userId);
      return recomputeUserBalanceTx(tx, initialOrder.userId);
    });
    return {
      ok: true,
      duplicate: true,
      order: initialOrder,
      balance,
      message: "이미 승인 및 지급 완료된 주문입니다.",
    };
  }

  // 30분 넘게 결제되지 않은 오래된 주문은 하루 한도 우회 방지를 위해 승인 차단
  const orderAgeMs = Date.now() - Date.parse(initialOrder.createdAt);
  if (Number.isFinite(orderAgeMs) && orderAgeMs > 30 * 60_000) {
    throw new Error("ORDER_EXPIRED");
  }

  // 승인 직전 하루 결제 한도(5만원 미만) 재검증 (대기 주문 만료 후 재시도로 한도를 넘는 우회 차단)
  const kstNow = new Date(Date.now() + 9 * 3600_000);
  const kstMidnightUtc = new Date(
    Date.UTC(kstNow.getUTCFullYear(), kstNow.getUTCMonth(), kstNow.getUTCDate()) - 9 * 3600_000
  ).toISOString();
  const paidTodayRow = await db.queryOne<{ total: string | number | null }>(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM orders
     WHERE user_id = $1 AND created_at >= $2 AND status = 'paid' AND id <> $3`,
    [initialOrder.userId, kstMidnightUtc, initialOrder.id]
  );
  if (Number(paidTodayRow?.total || 0) + initialOrder.amount >= DAILY_PURCHASE_LIMIT_KRW) {
    throw new Error("PRODUCT_DAILY_LIMIT_EXCEEDED");
  }

  // 쿠폰이 적용된 주문이면 PG 승인 요청 전에 쿠폰이 여전히 사용 가능한지 재확인 (다중 탭 중복 사용 방지)
  if (initialOrder.couponId) {
    const cpn = await db.queryOne<{ status: string; expires_at: string | Date; used_order_id: string | null }>(
      "SELECT status, expires_at, used_order_id FROM user_coupons WHERE id = $1 AND user_id = $2",
      [initialOrder.couponId, initialOrder.userId]
    );
    const validForThisOrder =
      cpn &&
      ((cpn.status === "available" && Date.parse(toIso(cpn.expires_at)) > Date.now()) ||
        (cpn.status === "used" && cpn.used_order_id === initialOrder.id));
    if (!validForThisOrder) {
      throw new Error("COUPON_NO_LONGER_AVAILABLE");
    }
  }

  // 토스 결제 키는 승인 요청 전에 먼저 남긴다. 토스는 승인했는데 응답 유실·DB 실패로 기록이 빠져도
  // 구매 복원(reconcilePendingPgOrders)이 이 키로 토스에 다시 물어 이용권을 지급할 수 있게 하기 위함
  if (initialOrder.provider === "pg" && params.pgPaymentKey && params.reportedAmount === initialOrder.amount) {
    const nowIso = new Date().toISOString();
    await db.execute(
      `INSERT INTO payments (
         id, order_id, user_id, provider, provider_tx_id, amount, currency,
         status, method, safe_metadata_json, is_test, approved_at, failed_reason, created_at, updated_at
       ) VALUES ($1, $2, $3, 'pg', $4, $5, $6, 'pending', 'toss', '{"source":"confirm_started"}'::jsonb, $7, NULL, NULL, $8, $9)
       ON CONFLICT (provider_tx_id) DO NOTHING`,
      [
        generateId("pay"),
        initialOrder.id,
        initialOrder.userId,
        params.pgPaymentKey.slice(0, 200),
        initialOrder.amount,
        initialOrder.currency,
        initialOrder.isTest,
        nowIso,
        nowIso,
      ]
    );
  }

  // 외부 PG/프로바이더 승인 검증은 트랜잭션 밖에서 수행하여 DB 커넥션 점유 최소화
  const verification = await provider.verifyAndApprovePayment({
    order: initialOrder,
    product,
    providerTxId: params.providerTxId,
    mockOutcome: params.mockOutcome,
    reportedAmount: params.reportedAmount,
    method: params.method,
    appleSignedTransaction: params.appleSignedTransaction,
    googlePurchaseToken: params.googlePurchaseToken,
    pgPaymentKey: params.pgPaymentKey,
  });

  const safeMeta = sanitizeForStorageOrLog(verification.safeMetadata);
  // 결과 상태까지 넣어, 응답 유실로 보류(pending) 처리된 뒤 다시 승인된 결과가 중복으로 버려지지 않게 한다.
  // 운영 환경에서는 클라이언트가 임의 eventId를 주입해 승인 후 미지급을 유도하지 못하게 서버에서만 생성한다.
  const clientEventId = isMockPaymentAllowed() ? params.eventId : undefined;
  const eventId =
    clientEventId ||
    `confirm:${initialOrder.provider}:${initialOrder.id}:${verification.providerTxId || Date.now()}:${verification.status}`;

  return runInTransaction(async (tx) => {
    await lockUserForUpdate(tx, initialOrder.userId);
    const lockedRow = await tx.queryOne(
      "SELECT * FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [params.orderId, params.userId]
    );
    if (!lockedRow) throw new Error("ORDER_NOT_FOUND");
    const order = mapOrder(lockedRow);

    if (order.status === "paid") {
      return {
        ok: true,
        duplicate: true,
        order,
        balance: await recomputeUserBalanceTx(tx, order.userId),
        message: "이미 승인 및 지급 완료된 주문입니다.",
      };
    }

    const now = new Date().toISOString();

    const existingEvt = await tx.queryOne<{ id: string }>(
      "SELECT id FROM payment_events WHERE event_id = $1",
      [eventId]
    );
    if (existingEvt) {
      return {
        ok: false,
        duplicate: true,
        order,
        balance: await recomputeUserBalanceTx(tx, order.userId),
        message: "중복 결제 이벤트가 감지되어 안전하게 무시되었습니다.",
      };
    }

    if (verification.ok && verification.approvedAmount !== order.amount) {
      await tx.execute(
        `INSERT INTO payment_events (id, provider, event_id, event_type, order_id, payload_json, status, processed_at, created_at)
         VALUES ($1, $2, $3, 'payment.failed', $4, $5::jsonb, 'failed', $6, $7)`,
        [
          generateId("evt"),
          order.provider,
          eventId,
          order.id,
          JSON.stringify({ reason: "AMOUNT_MISMATCH" }),
          now,
          now,
        ]
      );
      throw new Error("PAYMENT_AMOUNT_MISMATCH");
    }

    const nextOrderStatus: Order["status"] =
      verification.status === "approved"
        ? "paid"
        : verification.status === "cancelled"
        ? "cancelled"
        : verification.status === "pending"
        ? "pending"
        : "failed";

    await tx.execute("UPDATE orders SET status = $1, updated_at = $2 WHERE id = $3", [
      nextOrderStatus,
      now,
      order.id,
    ]);

    await tx.execute(
      `INSERT INTO payments (
         id, order_id, user_id, provider, provider_tx_id, amount, currency,
         status, method, safe_metadata_json, is_test, approved_at, failed_reason, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14, $15)
       ON CONFLICT (provider_tx_id) DO UPDATE SET
         status = EXCLUDED.status,
         approved_at = EXCLUDED.approved_at,
         failed_reason = EXCLUDED.failed_reason,
         updated_at = EXCLUDED.updated_at`,
      [
        generateId("pay"),
        order.id,
        order.userId,
        order.provider,
        verification.providerTxId || null,
        verification.ok ? verification.approvedAmount : order.amount,
        verification.currency,
        verification.status,
        verification.method,
        JSON.stringify(safeMeta),
        order.isTest,
        verification.ok ? now : null,
        verification.failedReason || null,
        now,
        now,
      ]
    );

    await tx.execute(
      `INSERT INTO payment_events (id, provider, event_id, event_type, order_id, payload_json, status, processed_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'processed', $7, $8)`,
      [
        generateId("evt"),
        order.provider,
        eventId,
        verification.ok ? "payment.approved" : `payment.${verification.status}`,
        order.id,
        JSON.stringify({ status: verification.status, method: verification.method }),
        now,
        now,
      ]
    );

    const updatedOrder = mapOrder(
      (await tx.queryOne("SELECT * FROM orders WHERE id = $1", [order.id]))!
    );

    if (!verification.ok) {
      return {
        ok: false,
        duplicate: false,
        order: updatedOrder,
        balance: await recomputeUserBalanceTx(tx, order.userId),
        failedReason: verification.failedReason || "결제가 승인되지 않았습니다.",
      };
    }

    const grantResult = await grantEntitlementsForOrderTx(
      tx,
      updatedOrder,
      product,
      verification.providerSubId
    );

    return {
      ok: true,
      duplicate: !grantResult.granted,
      order: updatedOrder,
      balance: grantResult.balance,
      subscription: grantResult.subscription,
      message: "서버 검증 완료 및 이용권 지급이 정상 처리되었습니다.",
    };
  });
}

/**
 * 주문 행을 사용자 행 → 주문 행 순서로 잠근다.
 * 승인·환불 처리와 같은 순서로 잠가야 서로 기다리다 교착(deadlock)이 나지 않는다.
 */
async function lockOrderWithUserTx(tx: DbClient, orderId: string): Promise<Order | null> {
  const peek = await tx.queryOne<{ user_id: string }>("SELECT user_id FROM orders WHERE id = $1", [orderId]);
  if (!peek) return null;
  await lockUserForUpdate(tx, peek.user_id);
  const row = await tx.queryOne("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
  return row ? mapOrder(row) : null;
}

/**
 * PG가 승인 완료로 확인한 결제를 주문에 반영하고 이용권을 지급한다 (웹훅·상태 재조회 공용).
 * 이미 지급·환불된 주문은 되돌리지 않는다.
 */
async function applyApprovedPaymentTx(
  tx: DbClient,
  order: Order,
  p: {
    providerTxId?: string;
    amount?: number;
    method?: string;
    providerSubId?: string;
    source: "webhook" | "reconcile";
  }
) {
  if (order.status === "paid" || order.status === "refunded") {
    return { duplicate: true, balance: await recomputeUserBalanceTx(tx, order.userId) };
  }
  if (typeof p.amount === "number" && p.amount !== order.amount) {
    throw new Error("WEBHOOK_AMOUNT_MISMATCH");
  }
  const product = await getProductById(order.productId, tx);
  if (!product) throw new Error("PRODUCT_NOT_FOUND");
  const now = new Date().toISOString();
  await tx.execute("UPDATE orders SET status = 'paid', updated_at = $1 WHERE id = $2", [now, order.id]);
  // 승인 처리보다 웹훅이 먼저 와도 환불할 수 있도록 결제 키를 남긴다
  if (p.providerTxId) {
    await tx.execute(
      `INSERT INTO payments (
         id, order_id, user_id, provider, provider_tx_id, amount, currency,
         status, method, safe_metadata_json, is_test, approved_at, failed_reason, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'approved', $8, $9::jsonb, $10, $11, NULL, $12, $13)
       ON CONFLICT (provider_tx_id) DO UPDATE SET
         status = 'approved',
         approved_at = EXCLUDED.approved_at,
         failed_reason = NULL,
         updated_at = EXCLUDED.updated_at`,
      [
        generateId("pay"),
        order.id,
        order.userId,
        order.provider,
        p.providerTxId,
        order.amount,
        order.currency,
        p.method || order.provider,
        JSON.stringify({ source: p.source }),
        order.isTest,
        now,
        now,
        now,
      ]
    );
  }
  const grant = await grantEntitlementsForOrderTx(tx, { ...order, status: "paid" }, product, p.providerSubId);
  return { duplicate: !grant.granted, balance: grant.balance };
}

/**
 * PG(토스 상점관리자 등)에서 직접 취소된 금액을 우리 DB에 맞춘다.
 * - 이미 우리 환불 기록으로 반영된 금액이면 아무것도 하지 않는다.
 * - 전액 취소면 남은 이용권을 모두 회수하고 주문을 환불 상태로 바꾼다.
 * - 부분 취소면 취소 비율만큼 남은 이용권을 줄이고 주문은 결제 완료로 둔다.
 */
async function syncExternalCancelTx(tx: DbClient, order: Order, pgCancelledAmount: number) {
  const refunded = await tx.queryOne<{ total: string | number | null }>(
    "SELECT COALESCE(SUM(amount), 0) AS total FROM refunds WHERE order_id = $1 AND status = 'completed'",
    [order.id]
  );
  const alreadyRefunded = Number(refunded?.total || 0);
  const delta = Math.min(order.amount, pgCancelledAmount) - alreadyRefunded;
  if (order.status !== "paid" || delta <= 0) {
    return { changed: false, balance: await recomputeUserBalanceTx(tx, order.userId) };
  }

  const now = new Date().toISOString();
  const entRows = await tx.query(
    "SELECT * FROM entitlements WHERE user_id = $1 AND status = 'active' AND source_id = $2 FOR UPDATE",
    [order.userId, order.id]
  );
  const ents = entRows.map(mapEntitlement);
  const paymentRow = await tx.queryOne<{ id: string }>(
    "SELECT id FROM payments WHERE order_id = $1 AND status = 'approved' ORDER BY created_at DESC LIMIT 1",
    [order.id]
  );

  if (alreadyRefunded + delta >= order.amount) {
    const res = await revokeOrderEntitlementsTx(tx, {
      order,
      paymentId: paymentRow?.id || null,
      ents,
      subscriptionIds: [],
      refundAmount: delta,
      reason: "PG 상점관리자 취소 동기화",
      providerRefundId: null,
      idemKey: `refund_revoke:${order.id}`,
      now,
    });
    return { changed: true, balance: res.balance };
  }

  // 부분 취소: 주문 금액 대비 취소 비율만큼 지급 시간·횟수를 회수 (남은 양을 넘지 않게)
  const fraction = delta / order.amount;
  let revokedSec = 0;
  let revokedCalls = 0;
  for (const e of ents) {
    const takeSec = Math.min(e.remainingSeconds, Math.ceil(e.grantedSeconds * fraction));
    const takeCalls = Math.min(e.remainingCalls, Math.ceil(e.grantedCalls * fraction));
    const takeLetters = Math.min(e.remainingLetters, Math.ceil(e.grantedLetters * fraction));
    revokedSec += takeSec;
    revokedCalls += takeCalls;
    await tx.execute(
      "UPDATE entitlements SET remaining_seconds = $1, remaining_calls = $2, remaining_letters = $3, updated_at = $4 WHERE id = $5",
      [e.remainingSeconds - takeSec, e.remainingCalls - takeCalls, e.remainingLetters - takeLetters, now, e.id]
    );
  }
  const refundId = generateId("ref");
  await tx.execute(
    `INSERT INTO refunds (
       id, order_id, payment_id, user_id, amount, currency, reason,
       status, revoked_seconds, revoked_calls, provider_refund_id, is_test, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 'PG 상점관리자 부분 취소 동기화', 'completed', $7, $8, NULL, $9, $10, $11)`,
    [refundId, order.id, paymentRow?.id || null, order.userId, delta, order.currency, revokedSec, revokedCalls, order.isTest, now, now]
  );
  const balance = await recomputeUserBalanceTx(tx, order.userId);
  await tx.execute(
    `INSERT INTO usage_ledger (
       id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
       reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 'refund_revoke', 'refund', $7, $8, $9, $10, $11)`,
    [
      generateId("ldg"),
      order.userId,
      -revokedSec,
      -revokedCalls,
      balance.availableSeconds,
      balance.availableCalls,
      refundId,
      `refund_partial:${order.id}:${alreadyRefunded + delta}`,
      `주문 ${order.orderNo} 부분 취소 ${delta.toLocaleString("ko-KR")}원 반영`,
      order.isTest,
      now,
    ]
  );
  return { changed: true, balance };
}

/**
 * 결제 승인 응답을 못 받았거나 승인 뒤 DB 기록이 실패해 '대기'로 남은 토스 주문을
 * 주문번호로 토스에 다시 물어 맞춘다. 결제 완료면 이용권을 지급하고, 실패·만료면 실패로 닫는다.
 */
export async function reconcilePendingPgOrders(userId: string) {
  const pg = getPaymentProvider("pg") as PaymentProviderWithOrderLookup;
  if (!pg.isConfigured() || typeof pg.fetchPaymentByKey !== "function") {
    return { checked: 0, approved: 0, failed: 0 };
  }
  const db = await getDb();
  // 결제창에서 돌아올 때 승인 전에 남겨 둔 paymentKey가 있는 대기 주문만 다시 확인한다
  const rows = await db.query(
    `SELECT o.*, p.provider_tx_id AS pending_payment_key
     FROM orders o
     JOIN payments p ON p.order_id = o.id AND p.provider_tx_id IS NOT NULL
     WHERE o.user_id = $1 AND o.provider = 'pg' AND o.status IN ('created', 'pending')
       AND o.created_at > NOW() - INTERVAL '7 days'
     ORDER BY o.created_at DESC LIMIT 10`,
    [userId]
  );
  let approved = 0;
  let failed = 0;
  for (const row of rows) {
    const pending = mapOrder(row);
    const res = await pg.fetchPaymentByKey(String(row.pending_payment_key));
    if (!res.ok) continue;
    const payment = res.payment;
    if (payment.orderId !== pending.id) continue;
    await runInTransaction(async (tx) => {
      const order = await lockOrderWithUserTx(tx, pending.id);
      if (!order || (order.status !== "created" && order.status !== "pending")) return;
      const eventId = `toss:${payment.paymentKey}:${payment.status}:${payment.balanceAmount ?? ""}`;
      const seen = await tx.queryOne<{ id: string }>("SELECT id FROM payment_events WHERE event_id = $1", [eventId]);
      if (seen) return;
      const now = new Date().toISOString();
      if (payment.status === "DONE") {
        await applyApprovedPaymentTx(tx, order, {
          providerTxId: payment.paymentKey,
          amount: payment.totalAmount,
          method: payment.method || "toss",
          source: "reconcile",
        });
        approved += 1;
      } else if (payment.status === "ABORTED" || payment.status === "EXPIRED") {
        await tx.execute("UPDATE orders SET status = 'failed', updated_at = $1 WHERE id = $2", [now, order.id]);
        failed += 1;
      } else {
        return;
      }
      await tx.execute(
        `INSERT INTO payment_events (id, provider, event_id, event_type, order_id, payload_json, status, processed_at, created_at)
         VALUES ($1, 'pg', $2, $3, $4, $5::jsonb, 'processed', $6, $7)
         ON CONFLICT (event_id) DO NOTHING`,
        [
          generateId("evt"),
          eventId,
          payment.status === "DONE" ? "payment.approved" : "payment.failed",
          order.id,
          JSON.stringify({ source: "reconcile", status: payment.status }),
          now,
          now,
        ]
      );
    });
  }
  return { checked: rows.length, approved, failed };
}

// =========================================================================
// 웹훅 / 플랫폼 서버 알림 처리 (멱등성 + 서명 검증 + 행 잠금)
// =========================================================================
export async function processPaymentWebhook(
  providerId: PaymentProviderId,
  rawBody: string,
  headers: Record<string, string | null>
) {
  if (providerId === "mock" && !isMockPaymentAllowed()) {
    throw new Error("MOCK_BLOCKED_IN_PRODUCTION");
  }

  const provider = getPaymentProvider(providerId);
  const parsed = await provider.verifyAndParseWebhook(rawBody, headers);
  if (!parsed.verified) {
    throw new Error(parsed.error || "WEBHOOK_VERIFICATION_FAILED");
  }

  // 무시 대상/알 수 없는 이벤트는 DB에 쌓지 않고 바로 200 반환 (비인증 payment_events 테이블 도배 방지)
  if (parsed.eventType === "unknown") {
    return {
      ok: true,
      duplicate: false,
      eventId: parsed.eventId,
      message: "처리 대상이 아닌 웹훅 이벤트입니다.",
    };
  }

  return runInTransaction(async (tx) => {
    const now = new Date().toISOString();

    const insertEvt = await tx.execute(
      `INSERT INTO payment_events (id, provider, event_id, event_type, order_id, payload_json, status, processed_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'processed', $7, $8)
       ON CONFLICT (event_id) DO NOTHING`,
      [
        generateId("evt"),
        providerId,
        parsed.eventId,
        parsed.eventType,
        parsed.orderId || null,
        JSON.stringify(
          sanitizeForStorageOrLog({
            eventType: parsed.eventType,
            orderId: parsed.orderId,
            providerSubId: parsed.providerSubId,
          })
        ),
        now,
        now,
      ]
    );

    if (insertEvt.rowCount === 0) {
      return {
        ok: true,
        duplicate: true,
        eventId: parsed.eventId,
        message: "이미 처리된 웹훅 이벤트입니다 (중복 지급 차단).",
      };
    }

    if (parsed.eventType === "payment.approved" && parsed.orderId) {
      const order = await lockOrderWithUserTx(tx, parsed.orderId);
      if (!order) {
        return { ok: false, duplicate: false, eventId: parsed.eventId, message: "ORDER_NOT_FOUND" };
      }
      const res = await applyApprovedPaymentTx(tx, order, {
        providerTxId: parsed.providerTxId,
        amount: parsed.amount,
        method: parsed.method,
        providerSubId: parsed.providerSubId,
        source: "webhook",
      });
      return { ok: true, duplicate: res.duplicate, eventId: parsed.eventId, balance: res.balance };
    }

    if (parsed.eventType === "payment.cancelled" && parsed.orderId) {
      const order = await lockOrderWithUserTx(tx, parsed.orderId);
      if (!order) {
        return { ok: false, duplicate: false, eventId: parsed.eventId, message: "ORDER_NOT_FOUND" };
      }
      const res = await syncExternalCancelTx(tx, order, parsed.cancelledAmount ?? order.amount);
      return { ok: true, duplicate: !res.changed, eventId: parsed.eventId, balance: res.balance };
    }

    if (parsed.eventType === "subscription.renewed" && parsed.providerSubId) {
      const subRow = await tx.queryOne(
        "SELECT * FROM subscriptions WHERE provider_sub_id = $1 FOR UPDATE",
        [parsed.providerSubId]
      );
      if (subRow) {
        const sub = mapSubscription(subRow);
        await lockUserForUpdate(tx, sub.userId);
        const res = await renewSubscriptionTx(tx, sub, parsed.eventId);
        return { ok: true, duplicate: false, eventId: parsed.eventId, ...res };
      }
    }

    if (parsed.eventType === "subscription.renewal_failed" && parsed.providerSubId) {
      await tx.execute(
        "UPDATE subscriptions SET status = 'past_due', updated_at = $1 WHERE provider_sub_id = $2",
        [now, parsed.providerSubId]
      );
      return { ok: true, duplicate: false, eventId: parsed.eventId };
    }

    if (parsed.eventType === "subscription.expired" && parsed.providerSubId) {
      const subRow = await tx.queryOne(
        "SELECT * FROM subscriptions WHERE provider_sub_id = $1 FOR UPDATE",
        [parsed.providerSubId]
      );
      if (subRow) {
        const sub = mapSubscription(subRow);
        await lockUserForUpdate(tx, sub.userId);
        const res = await expireSubscriptionTx(tx, sub);
        return { ok: true, duplicate: false, eventId: parsed.eventId, ...res };
      }
    }

    return { ok: true, duplicate: false, eventId: parsed.eventId };
  });
}

// =========================================================================
// 환불 및 이용권 회수 (행 잠금 + 잔여분 비례 환불 + 멱등 원장)
// =========================================================================

/**
 * 주문으로 받은 이용권 중 아직 쓰지 않은 비율 (0~1).
 * 시간·횟수가 함께 있는 상품(횟수권)은 더 많이 쓴 쪽 기준으로 본다.
 * 만료·회수된 이용권은 남은 이용분이 없는 것으로 본다.
 */
function unusedRatioOfEntitlements(ents: EntitlementRecord[]): number {
  const ratios: number[] = [];
  for (const e of ents) {
    if (e.status !== "active") continue;
    if (e.grantedSeconds > 0) ratios.push(e.remainingSeconds / e.grantedSeconds);
    if (e.grantedCalls > 0) ratios.push(e.remainingCalls / e.grantedCalls);
    // 이용권에 함께 준 편지도 이용분이다. 시간·횟수·편지 중 가장 많이 쓴 쪽을 기준으로 남은 비율을 정한다
    if (e.grantedLetters > 0) ratios.push(e.remainingLetters / e.grantedLetters);
  }
  if (ratios.length === 0) return 0;
  return Math.max(0, Math.min(1, ...ratios));
}

/** 청약철회 기간(전자상거래법 제17조). 이 기간이 지난 환불은 계약 해지로 보아 위약금을 뺀다 */
export const WITHDRAWAL_PERIOD_DAYS = 7;
/** 청약철회 기간이 지난 뒤 환불할 때 남은 이용분 금액에서 빼는 위약금 비율 */
export const LATE_REFUND_FEE_PERCENT = 10;

/** 결제(승인) 시각으로부터 청약철회 기간이 지났는지 */
export function isPastWithdrawalPeriod(paidAt: string | null | undefined, nowMs = Date.now()): boolean {
  const paidMs = paidAt ? Date.parse(paidAt) : NaN;
  if (!Number.isFinite(paidMs)) return false;
  return nowMs - paidMs > WITHDRAWAL_PERIOD_DAYS * 24 * 60 * 60 * 1000;
}

/** 원 단위 비례 환불액. 청약철회 기간이 지났으면 위약금을 뺀다. 1원 미만은 버린다 */
export function proratedRefundAmount(orderAmount: number, unusedRatio: number, applyLateFee = false): number {
  const prorated = Math.max(0, Math.floor(orderAmount * unusedRatio));
  return applyLateFee ? Math.floor((prorated * (100 - LATE_REFUND_FEE_PERCENT)) / 100) : prorated;
}

export async function refundOrder(params: {
  orderId: string;
  userId?: string;
  reason: string;
  isAdmin?: boolean;
  /** 관리자 전용: 서비스 장애 등 사업자 책임이면 사용분과 관계없이 전액 환불 */
  fullRefund?: boolean;
  /** 기존 환불 접수('requested') 행을 승인 완료('completed')로 갱신할 때 사용 */
  existingRefundId?: string;
}) {
  const db = await getDb();
  const orderRow = params.isAdmin
    ? await db.queryOne("SELECT * FROM orders WHERE id = $1", [params.orderId])
    : await db.queryOne("SELECT * FROM orders WHERE id = $1 AND user_id = $2", [
        params.orderId,
        params.userId || "",
      ]);

  if (!orderRow) throw new Error("ORDER_NOT_FOUND");
  const initialOrder = mapOrder(orderRow);
  if (initialOrder.status !== "paid" && initialOrder.status !== "refunded") {
    throw new Error("ORDER_NOT_REFUNDABLE");
  }
  const provider = getPaymentProvider(initialOrder.provider);
  const fullRefund = Boolean(params.isAdmin && params.fullRefund);

  // 환불액 계산 → PG 취소 → 이용권 회수를 한 트랜잭션에서 사용자 행을 잠근 채 처리한다.
  // 계산과 회수 사이에 통화가 시간을 써서 환불액이 어긋나는 일을 막기 위함.
  // PG 취소는 성공했는데 DB 반영이 실패하면, 같은 멱등 키로 다시 요청하거나 취소 웹훅이 맞춘다.
  return runInTransaction(async (tx) => {
    await lockUserForUpdate(tx, initialOrder.userId);
    const lockedOrderRow = await tx.queryOne(
      "SELECT * FROM orders WHERE id = $1 FOR UPDATE",
      [initialOrder.id]
    );
    if (!lockedOrderRow) throw new Error("ORDER_NOT_FOUND");
    const order = mapOrder(lockedOrderRow);

    const idemKey = `refund_revoke:${order.id}`;
    const existingLedger = await tx.queryOne<{ id: string }>(
      "SELECT id FROM usage_ledger WHERE idempotency_key = $1",
      [idemKey]
    );
    if (existingLedger || order.status === "refunded") {
      return {
        ok: true,
        duplicate: true,
        balance: await recomputeUserBalanceTx(tx, order.userId),
      };
    }
    if (order.status !== "paid") throw new Error("ORDER_NOT_REFUNDABLE");

    // 진행 중인 통화가 있으면 사용분이 확정되지 않았으므로 환불하지 않는다 (끊긴 통화는 먼저 정산)
    await settleStaleCallSessionsTx(tx, order.userId);
    const liveCall = await tx.queryOne<{ id: string }>(
      `SELECT id FROM call_sessions
       WHERE user_id = $1 AND status IN ('issued', 'connected', 'conversation_started') AND deducted_at IS NULL
       LIMIT 1`,
      [order.userId]
    );
    if (liveCall) throw new Error("REFUND_BLOCKED_CALL_IN_PROGRESS");

    const paymentRow = await tx.queryOne(
      "SELECT * FROM payments WHERE order_id = $1 AND status = 'approved' ORDER BY created_at DESC LIMIT 1",
      [order.id]
    );
    const payment = paymentRow ? mapPayment(paymentRow) : null;

    const subRows = await tx.query<{ id: string }>(
      "SELECT id FROM subscriptions WHERE user_id = $1 AND provider_sub_id = $2 FOR UPDATE",
      [order.userId, `sub_${order.orderNo}`]
    );
    const sourceIds = [order.id, ...subRows.map((s) => s.id)];
    const entRows = await tx.query(
      "SELECT * FROM entitlements WHERE user_id = $1 AND status = 'active' AND source_id = ANY($2::text[]) FOR UPDATE",
      [order.userId, sourceIds]
    );
    const ents = entRows.map(mapEntitlement);

    const unusedRatio = fullRefund ? 1 : unusedRatioOfEntitlements(ents);
    // 관리자 전액 환불(사업자 책임)에는 위약금을 물리지 않는다
    const lateFeeApplied =
      !fullRefund && isPastWithdrawalPeriod(payment?.approvedAt || order.createdAt);
    // 상점관리자 부분 취소 등으로 이미 돌려준 금액은 빼고, 남은 결제 금액을 넘지 않게
    const refundedRow = await tx.queryOne<{ total: string | number | null }>(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM refunds WHERE order_id = $1 AND status = 'completed'",
      [order.id]
    );
    const alreadyRefunded = Number(refundedRow?.total || 0);
    const refundAmount = Math.min(
      proratedRefundAmount(order.amount, unusedRatio, lateFeeApplied),
      order.amount - alreadyRefunded
    );
    if (refundAmount <= 0) {
      throw new Error("REFUND_NOTHING_REMAINING");
    }

    const providerRefund = await provider.cancelOrRefundPayment({
      order,
      providerTxId: payment?.providerTxId || null,
      amount: refundAmount,
      reason: params.reason || "보호자 환불 요청",
      idempotencyKey: `refund_${order.id}`,
    });
    if (!providerRefund.ok) {
      throw new Error(providerRefund.error || "REFUND_PROVIDER_REJECTED");
    }

    const result = await revokeOrderEntitlementsTx(tx, {
      order,
      paymentId: payment?.id || null,
      ents,
      subscriptionIds: subRows.map((s) => s.id),
      refundAmount,
      reason: params.reason || "보호자 환불 요청",
      providerRefundId: providerRefund.providerRefundId || null,
      idemKey,
      now: new Date().toISOString(),
      existingRefundId: params.existingRefundId || null,
    });

    return {
      ok: true,
      duplicate: false,
      refundId: result.refundId,
      refundAmount,
      unusedRatio,
      lateFeeApplied,
      revokedSeconds: result.revokedSeconds,
      revokedCalls: result.revokedCalls,
      balance: result.balance,
    };
  });
}

/** 보호자 환불 신청 접수 (즉시 자동 환불하지 않고 'requested' 상태로 대기, 관리자 검토 후 승인/반려) */
export async function requestRefundOrder(params: {
  orderId: string;
  userId: string;
  reason: string;
}) {
  const cleanReason =
    String(params.reason || "")
      .replace(/[\r\n\t\x00-\x1f\x7f]+/g, " ")
      .trim()
      .slice(0, 200) || "보호자 환불 요청";

  return runInTransaction(async (tx) => {
    await lockUserForUpdate(tx, params.userId);
    const lockedOrderRow = await tx.queryOne(
      "SELECT * FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [params.orderId, params.userId]
    );
    if (!lockedOrderRow) throw new Error("ORDER_NOT_FOUND");
    const order = mapOrder(lockedOrderRow);

    if (order.status === "refunded") {
      throw new Error("ORDER_ALREADY_REFUNDED");
    }
    if (order.status !== "paid") {
      throw new Error("ORDER_NOT_REFUNDABLE");
    }

    // 이미 검토 대기 중인 환불 신청이 있으면 중복 생성하지 않고 그대로 반환
    const existingReq = await tx.queryOne(
      "SELECT * FROM refunds WHERE order_id = $1 AND user_id = $2 AND status = 'requested' ORDER BY created_at DESC LIMIT 1",
      [order.id, order.userId]
    );
    if (existingReq) {
      const mapped = mapRefund(existingReq);
      return {
        ok: true,
        status: "requested" as const,
        duplicate: true,
        refundId: mapped.id,
        estimatedAmount: mapped.amount,
        unusedRatio: 1,
        lateFeeApplied: false,
        orderNo: order.orderNo,
        productName: order.productSnapshot?.name || order.productId,
        orderAmount: order.amount,
        userEmail: null as string | null,
        isTest: order.isTest,
      };
    }

    // 진행 중인 통화가 있으면 접수 차단 (끊긴 통화는 먼저 정산)
    await settleStaleCallSessionsTx(tx, order.userId);
    const liveCall = await tx.queryOne<{ id: string }>(
      `SELECT id FROM call_sessions
       WHERE user_id = $1 AND status IN ('issued', 'connected', 'conversation_started') AND deducted_at IS NULL
       LIMIT 1`,
      [order.userId]
    );
    if (liveCall) throw new Error("REFUND_BLOCKED_CALL_IN_PROGRESS");

    const paymentRow = await tx.queryOne(
      "SELECT * FROM payments WHERE order_id = $1 AND status = 'approved' ORDER BY created_at DESC LIMIT 1",
      [order.id]
    );
    const payment = paymentRow ? mapPayment(paymentRow) : null;

    const subRows = await tx.query<{ id: string }>(
      "SELECT id FROM subscriptions WHERE user_id = $1 AND provider_sub_id = $2",
      [order.userId, `sub_${order.orderNo}`]
    );
    const sourceIds = [order.id, ...subRows.map((s) => s.id)];
    const entRows = await tx.query(
      "SELECT * FROM entitlements WHERE user_id = $1 AND status = 'active' AND source_id = ANY($2::text[])",
      [order.userId, sourceIds]
    );
    const ents = entRows.map(mapEntitlement);

    const unusedRatio = unusedRatioOfEntitlements(ents);
    const lateFeeApplied = isPastWithdrawalPeriod(payment?.approvedAt || order.createdAt);
    const refundedRow = await tx.queryOne<{ total: string | number | null }>(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM refunds WHERE order_id = $1 AND status = 'completed'",
      [order.id]
    );
    const alreadyRefunded = Number(refundedRow?.total || 0);
    const estimatedAmount = Math.min(
      proratedRefundAmount(order.amount, unusedRatio, lateFeeApplied),
      order.amount - alreadyRefunded
    );
    if (estimatedAmount <= 0) {
      throw new Error("REFUND_NOTHING_REMAINING");
    }

    const userRow = await tx.queryOne<{ email: string | null }>(
      "SELECT email FROM users WHERE id = $1",
      [order.userId]
    );

    const now = new Date().toISOString();
    const refundId = generateId("ref");
    await tx.execute(
      `INSERT INTO refunds (
         id, order_id, payment_id, user_id, amount, currency, reason,
         status, revoked_seconds, revoked_calls, provider_refund_id, is_test, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'requested', 0, 0, NULL, $8, $9, $10)`,
      [
        refundId,
        order.id,
        payment?.id || null,
        order.userId,
        estimatedAmount,
        order.currency,
        cleanReason,
        order.isTest,
        now,
        now,
      ]
    );

    return {
      ok: true,
      status: "requested" as const,
      duplicate: false,
      refundId,
      estimatedAmount,
      unusedRatio,
      lateFeeApplied,
      orderNo: order.orderNo,
      productName: order.productSnapshot?.name || order.productId,
      orderAmount: order.amount,
      userEmail: userRow?.email ? String(userRow.email) : null,
      isTest: order.isTest,
    };
  });
}

/** 관리자: 접수된 환불 신청('requested')을 최종 승인하고 토스 취소 + 이용권 회수 수행 */
export async function approveRefundRequest(params: {
  refundId: string;
  actorId: string;
  adminNote?: string;
  fullRefund?: boolean;
}) {
  const db = await getDb();
  const row = await db.queryOne("SELECT * FROM refunds WHERE id = $1", [params.refundId]);
  if (!row) throw new Error("REFUND_NOT_FOUND");
  const reqRefund = mapRefund(row);
  if (reqRefund.status === "completed") {
    return { ok: true, duplicate: true, refundId: reqRefund.id };
  }
  if (reqRefund.status !== "requested") {
    throw new Error("REFUND_NOT_PENDING");
  }

  const note = String(params.adminNote || "").trim().slice(0, 120);
  const finalReason = note ? `${reqRefund.reason} [승인: ${note}]` : reqRefund.reason;

  const result = await refundOrder({
    orderId: reqRefund.orderId,
    reason: finalReason || "관리자 환불 승인",
    isAdmin: true,
    fullRefund: params.fullRefund === true,
    existingRefundId: reqRefund.id,
  });

  await writeAdminAuditLog(db, {
    actorId: params.actorId,
    action: params.fullRefund ? "refund.approve_full" : "refund.approve",
    targetType: "refund",
    targetId: reqRefund.id,
    before: { status: "requested", amount: reqRefund.amount, orderId: reqRefund.orderId },
    after: {
      status: "completed",
      refundAmount: "refundAmount" in result ? result.refundAmount : reqRefund.amount,
      revokedSeconds: "revokedSeconds" in result ? result.revokedSeconds : 0,
      adminNote: note || null,
    },
  });

  return result;
}

/** 관리자: 접수된 환불 신청('requested')을 반려 처리 (결제 및 이용권 유지) */
export async function rejectRefundRequest(params: {
  refundId: string;
  actorId: string;
  adminNote?: string;
}) {
  const note =
    String(params.adminNote || "")
      .replace(/[\r\n\t\x00-\x1f\x7f]+/g, " ")
      .trim()
      .slice(0, 140) || "환불 정책 기준 미충족";

  const updated = await runInTransaction(async (tx) => {
    const row = await tx.queryOne("SELECT * FROM refunds WHERE id = $1 FOR UPDATE", [
      params.refundId,
    ]);
    if (!row) throw new Error("REFUND_NOT_FOUND");
    const reqRefund = mapRefund(row);
    if (reqRefund.status === "rejected") {
      return { duplicate: true, before: reqRefund, after: reqRefund };
    }
    if (reqRefund.status !== "requested") {
      throw new Error("REFUND_NOT_PENDING");
    }
    const now = new Date().toISOString();
    const mergedReason = `${reqRefund.reason} [반려: ${note}]`.slice(0, 280);
    await tx.execute(
      "UPDATE refunds SET status = 'rejected', reason = $1, updated_at = $2 WHERE id = $3",
      [mergedReason, now, reqRefund.id]
    );
    return {
      duplicate: false,
      before: reqRefund,
      after: { ...reqRefund, status: "rejected" as const, reason: mergedReason, updatedAt: now },
    };
  });

  if (!updated.duplicate) {
    const db = await getDb();
    await writeAdminAuditLog(db, {
      actorId: params.actorId,
      action: "refund.reject",
      targetType: "refund",
      targetId: params.refundId,
      before: { status: "requested", orderId: updated.before.orderId },
      after: { status: "rejected", adminNote: note },
    });
  }

  return { ok: true, duplicate: updated.duplicate, refund: updated.after };
}

/** 환불 전에 보호자에게 보여 줄 예상 환불액 (읽기 전용, 실제 환불 때 잠금 상태에서 다시 계산) */
export async function previewRefund(params: { orderId: string; userId: string }) {
  const db = await getDb();
  const orderRow = await db.queryOne("SELECT * FROM orders WHERE id = $1 AND user_id = $2", [
    params.orderId,
    params.userId,
  ]);
  if (!orderRow) throw new Error("ORDER_NOT_FOUND");
  const order = mapOrder(orderRow);
  if (order.status !== "paid") throw new Error("ORDER_NOT_REFUNDABLE");
  const entRows = await db.query(
    "SELECT * FROM entitlements WHERE user_id = $1 AND status = 'active' AND source_id = $2",
    [order.userId, order.id]
  );
  const refunded = await db.queryOne<{ total: string | number | null }>(
    "SELECT COALESCE(SUM(amount), 0) AS total FROM refunds WHERE order_id = $1 AND status = 'completed'",
    [order.id]
  );
  const paymentRow = await db.queryOne(
    "SELECT * FROM payments WHERE order_id = $1 AND status = 'approved' ORDER BY created_at DESC LIMIT 1",
    [order.id]
  );
  const paidAt = (paymentRow ? mapPayment(paymentRow).approvedAt : null) || order.createdAt;
  const lateFeeApplied = isPastWithdrawalPeriod(paidAt);
  const unusedRatio = unusedRatioOfEntitlements(entRows.map(mapEntitlement));
  const refundAmount = Math.min(
    proratedRefundAmount(order.amount, unusedRatio, lateFeeApplied),
    order.amount - Number(refunded?.total || 0)
  );
  return { orderId: order.id, orderAmount: order.amount, unusedRatio, lateFeeApplied, refundAmount };
}

/** 환불이 확정된 주문의 남은 이용권을 회수하고 환불·원장 기록을 남긴다 (호출자가 사용자·주문 행을 잠근 상태) */
async function revokeOrderEntitlementsTx(
  tx: DbClient,
  p: {
    order: Order;
    paymentId: string | null;
    ents: EntitlementRecord[];
    subscriptionIds: string[];
    refundAmount: number;
    reason: string;
    providerRefundId: string | null;
    idemKey: string;
    now: string;
    existingRefundId?: string | null;
  }
) {
  const { order, now } = p;
  let revokedSec = 0;
  let revokedCalls = 0;
  for (const e of p.ents) {
    if (e.status !== "active") continue;
    revokedSec += e.remainingSeconds;
    revokedCalls += e.remainingCalls;
    await tx.execute(
      "UPDATE entitlements SET status = 'revoked', remaining_seconds = 0, remaining_calls = 0, remaining_letters = 0, updated_at = $1 WHERE id = $2",
      [now, e.id]
    );
  }

  for (const subId of p.subscriptionIds) {
    await tx.execute(
      "UPDATE subscriptions SET status = 'cancelled', auto_renew = FALSE, next_billing_at = NULL, cancelled_at = $1, cancel_reason = $2, updated_at = $3 WHERE id = $4",
      [now, p.reason || "환불로 인한 구독 해지", now, subId]
    );
  }

  await tx.execute("UPDATE orders SET status = 'refunded', updated_at = $1 WHERE id = $2", [
    now,
    order.id,
  ]);
  if (p.paymentId) {
    await tx.execute("UPDATE payments SET status = 'refunded', updated_at = $1 WHERE id = $2", [
      now,
      p.paymentId,
    ]);
  }

  let refundId = p.existingRefundId || "";
  if (!refundId) {
    // 관리자 직접 환불 시에도 기존 대기 중('requested') 환불 건이 있으면 함께 완료로 전환한다
    const pendingRow = await tx.queryOne<{ id: string }>(
      "SELECT id FROM refunds WHERE order_id = $1 AND status = 'requested' ORDER BY created_at DESC LIMIT 1",
      [order.id]
    );
    if (pendingRow?.id) refundId = pendingRow.id;
  }

  if (refundId) {
    await tx.execute(
      `UPDATE refunds
       SET payment_id = COALESCE($1, payment_id),
           amount = $2,
           reason = $3,
           status = 'completed',
           revoked_seconds = $4,
           revoked_calls = $5,
           provider_refund_id = $6,
           updated_at = $7
       WHERE id = $8`,
      [
        p.paymentId,
        p.refundAmount,
        p.reason,
        revokedSec,
        revokedCalls,
        p.providerRefundId,
        now,
        refundId,
      ]
    );
  } else {
    refundId = generateId("ref");
    await tx.execute(
      `INSERT INTO refunds (
         id, order_id, payment_id, user_id, amount, currency, reason,
         status, revoked_seconds, revoked_calls, provider_refund_id, is_test, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'completed', $8, $9, $10, $11, $12, $13)`,
      [
        refundId,
        order.id,
        p.paymentId,
        order.userId,
        p.refundAmount,
        order.currency,
        p.reason,
        revokedSec,
        revokedCalls,
        p.providerRefundId,
        order.isTest,
        now,
        now,
      ]
    );
  }

  const balance = await recomputeUserBalanceTx(tx, order.userId);

  await tx.execute(
    `INSERT INTO usage_ledger (
       id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
       reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 'refund_revoke', 'refund', $7, $8, $9, $10, $11)`,
    [
      generateId("ldg"),
      order.userId,
      -revokedSec,
      -revokedCalls,
      balance.availableSeconds,
      balance.availableCalls,
      refundId,
      p.idemKey,
      `주문 ${order.orderNo} 환불 ${p.refundAmount.toLocaleString("ko-KR")}원 및 남은 이용권 회수`,
      order.isTest,
      now,
    ]
  );

  return { refundId, revokedSeconds: revokedSec, revokedCalls, balance };
}

// =========================================================================
// 구독 관리 (해지 · 갱신 · 결제 실패 · 만료)
// =========================================================================
async function renewSubscriptionTx(
  tx: DbClient,
  sub: SubscriptionRecord,
  renewalKey: string
) {
  const now = new Date();
  const nowIso = now.toISOString();
  const product = await getProductById(sub.productId, tx);
  if (!product) throw new Error("PRODUCT_NOT_FOUND");

  const ledgerIdemKey = `sub_renew:${sub.id}:${renewalKey}`;
  const dup = await tx.queryOne<{ id: string }>(
    "SELECT id FROM usage_ledger WHERE idempotency_key = $1",
    [ledgerIdemKey]
  );
  if (dup) {
    return { renewed: false, balance: await recomputeUserBalanceTx(tx, sub.userId) };
  }

  const periodDays = sub.billingCycle === "yearly" ? 365 : 30;
  const nextEndIso = new Date(now.getTime() + periodDays * 86_400_000).toISOString();

  await tx.execute(
    `UPDATE subscriptions
     SET status = 'active', auto_renew = TRUE, current_period_start = $1,
         current_period_end = $2, next_billing_at = $3, updated_at = $4
     WHERE id = $5`,
    [nowIso, nextEndIso, nextEndIso, nowIso, sub.id]
  );

  await tx.execute(
    `INSERT INTO entitlements (
       id, user_id, source_type, source_id, product_id, entitlement_type,
       status, granted_seconds, remaining_seconds, granted_calls, remaining_calls,
       starts_at, expires_at, is_test, created_at, updated_at
     ) VALUES ($1, $2, 'subscription', $3, $4, 'call_time', 'active', $5, $6, 0, 0, $7, $8, $9, $10, $11)`,
    [
      generateId("ent"),
      sub.userId,
      sub.id,
      product.id,
      product.grantSeconds,
      product.grantSeconds,
      nowIso,
      nextEndIso,
      sub.isTest,
      nowIso,
      nowIso,
    ]
  );

  const balance = await recomputeUserBalanceTx(tx, sub.userId);

  await tx.execute(
    `INSERT INTO usage_ledger (
       id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
       reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
     ) VALUES ($1, $2, $3, 0, $4, $5, 'subscription_renewal', 'subscription', $6, $7, $8, $9, $10)`,
    [
      generateId("ldg"),
      sub.userId,
      product.grantSeconds,
      balance.availableSeconds,
      balance.availableCalls,
      sub.id,
      ledgerIdemKey,
      `${product.name} 정기결제 갱신 지급`,
      sub.isTest,
      nowIso,
    ]
  );

  return { renewed: true, balance, nextBillingAt: nextEndIso };
}

async function expireSubscriptionTx(tx: DbClient, sub: SubscriptionRecord) {
  const nowIso = new Date().toISOString();
  const entRows = await tx.query(
    "SELECT * FROM entitlements WHERE user_id = $1 AND source_id = $2 AND status = 'active' FOR UPDATE",
    [sub.userId, sub.id]
  );

  let expiredSec = 0;
  for (const r of entRows) {
    const e = mapEntitlement(r);
    expiredSec += e.remainingSeconds;
    await tx.execute(
      "UPDATE entitlements SET status = 'expired', remaining_seconds = 0, remaining_calls = 0, remaining_letters = 0, updated_at = $1 WHERE id = $2",
      [nowIso, e.id]
    );
  }

  await tx.execute(
    "UPDATE subscriptions SET status = 'expired', auto_renew = FALSE, next_billing_at = NULL, current_period_end = $1, updated_at = $2 WHERE id = $3",
    [nowIso, nowIso, sub.id]
  );

  const balance = await recomputeUserBalanceTx(tx, sub.userId);

  if (expiredSec > 0) {
    await tx.execute(
      `INSERT INTO usage_ledger (
         id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
         reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
       ) VALUES ($1, $2, $3, 0, $4, $5, 'expiry_revoke', 'subscription', $6, $7, '구독 만료에 따른 잔여 시간 만료', $8, $9)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        generateId("ldg"),
        sub.userId,
        -expiredSec,
        balance.availableSeconds,
        balance.availableCalls,
        sub.id,
        `sub_expire:${sub.id}`,
        sub.isTest,
        nowIso,
      ]
    );
  }

  return { expired: true, expiredSeconds: expiredSec, balance };
}

export async function cancelUserSubscription(params: {
  userId: string;
  subscriptionId: string;
  reason: string;
}) {
  const db = await getDb();
  const row = await db.queryOne(
    "SELECT * FROM subscriptions WHERE id = $1 AND user_id = $2",
    [params.subscriptionId, params.userId]
  );
  if (!row) throw new Error("SUBSCRIPTION_NOT_FOUND");
  const sub = mapSubscription(row);

  const provider = getPaymentProvider(sub.provider);
  const res = await provider.cancelSubscription(sub, params.reason);
  if (!res.ok) {
    throw new Error(res.error || "SUBSCRIPTION_CANCEL_FAILED");
  }

  if (sub.provider === "apple_iap" || sub.provider === "google_play") {
    return {
      ok: true,
      managedExternally: true,
      managementUrl: res.managementUrl,
      message: res.error || "플랫폼 구독 관리 화면에서 해지할 수 있습니다.",
    };
  }

  return runInTransaction(async (tx) => {
    await lockUserForUpdate(tx, sub.userId);
    const now = new Date().toISOString();
    await tx.execute(
      `UPDATE subscriptions
       SET status = 'cancel_at_period_end', auto_renew = FALSE, next_billing_at = NULL,
           cancelled_at = $1, cancel_reason = $2, updated_at = $3
       WHERE id = $4 AND user_id = $5`,
      [now, params.reason || "사용자 해지 요청", now, sub.id, sub.userId]
    );

    const updated = mapSubscription(
      (await tx.queryOne(
        `SELECT s.*, p.name AS product_name FROM subscriptions s
         LEFT JOIN products p ON p.id = s.product_id WHERE s.id = $1`,
        [sub.id]
      ))!
    );

    return {
      ok: true,
      managedExternally: false,
      subscription: updated,
      balance: await recomputeUserBalanceTx(tx, sub.userId),
      message: "자동 갱신이 해지되었습니다. 현재 결제 기간 만료일까지 계속 이용할 수 있습니다.",
    };
  });
}

export async function simulateSubscriptionEvent(params: {
  userId: string;
  subscriptionId: string;
  action: "renew" | "fail_renewal" | "expire";
}) {
  if (!isMockPaymentAllowed()) {
    throw new Error("MOCK_BLOCKED_IN_PRODUCTION");
  }

  return runInTransaction(async (tx) => {
    await lockUserForUpdate(tx, params.userId);
    const row = await tx.queryOne(
      "SELECT * FROM subscriptions WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [params.subscriptionId, params.userId]
    );
    if (!row) throw new Error("SUBSCRIPTION_NOT_FOUND");
    const sub = mapSubscription(row);
    const now = new Date().toISOString();

    if (params.action === "renew") {
      return renewSubscriptionTx(tx, sub, `sim_${Date.now()}`);
    }

    if (params.action === "fail_renewal") {
      await tx.execute(
        "UPDATE subscriptions SET status = 'past_due', updated_at = $1 WHERE id = $2",
        [now, sub.id]
      );
      return {
        ok: true,
        status: "past_due",
        balance: await recomputeUserBalanceTx(tx, sub.userId),
        message:
          "정기결제 실패 상태(past_due)가 시뮬레이션되었습니다. 추가 시간은 지급되지 않습니다.",
      };
    }

    return expireSubscriptionTx(tx, sub);
  });
}

// =========================================================================
// 구매 복원 & 결제 내역 동기화
// =========================================================================
export async function restoreAndSyncUserPurchases(
  userId: string,
  platform: ClientPlatform
) {
  const providerId: PaymentProviderId =
    platform === "ios"
      ? "apple_iap"
      : platform === "android"
      ? "google_play"
      : isMockPaymentAllowed()
      ? "mock"
      : "pg";

  const provider = getPaymentProvider(providerId);
  const providerResult = await provider.restorePurchases(userId);
  // 결제는 됐는데 승인 응답 유실 등으로 '대기'에 남은 토스 주문을 먼저 맞춘다
  const reconciled = await reconcilePendingPgOrders(userId).catch(() => ({ checked: 0, approved: 0, failed: 0 }));

  const summary = await runInTransaction(async (tx) => {
    await lockUserForUpdate(tx, userId);
    const paidOrders = await tx.query(
      "SELECT * FROM orders WHERE user_id = $1 AND status = 'paid' FOR UPDATE",
      [userId]
    );

    let repaired = 0;
    for (const row of paidOrders) {
      const ord = mapOrder(row);
      const prod = await getProductById(ord.productId, tx);
      if (prod) {
        const res = await grantEntitlementsForOrderTx(tx, ord, prod);
        if (res.granted) repaired += 1;
      }
    }

    await settleStaleCallSessionsTx(tx, userId);
    const balance = await recomputeUserBalanceTx(tx, userId);
    return { paidOrdersCount: paidOrders.length, repaired, balance };
  });

  return {
    ok: providerResult.ok,
    repairedGrants: summary.repaired,
    reconciledOrders: reconciled.approved,
    totalPaidOrders: summary.paidOrdersCount,
    balance: summary.balance,
    message:
      reconciled.approved > 0
        ? `결제가 확인된 주문 ${reconciled.approved}건의 이용권을 지급했습니다.`
        : summary.repaired > 0
        ? `누락된 이용권 ${summary.repaired}건을 복원하고 잔액을 동기화했습니다.`
        : providerResult.message,
  };
}

// =========================================================================
// 사용자 커머스 요약 조회
// =========================================================================
export async function getUserCommerceSummary(params: {
  userId: string;
  displayName: string;
  platform: ClientPlatform;
  country: string;
}): Promise<UserCommerceSummary> {
  const balance = await runInTransaction(async (tx) => {
    await lockUserForUpdate(tx, params.userId);
    await settleStaleCallSessionsTx(tx, params.userId);
    return recomputeUserBalanceTx(tx, params.userId);
  });

  const db = await getDb();

  const [entitlements, coupons, subscriptions, orders, payments, refunds, ledger, callSessions] =
    await Promise.all([
      db
        .query(
          `SELECT e.*, p.name AS product_name
           FROM entitlements e
           LEFT JOIN products p ON p.id = e.product_id
           WHERE e.user_id = $1
           ORDER BY e.created_at DESC LIMIT 30`,
          [params.userId]
        )
        .then((rows) => rows.map(mapEntitlement)),
      listUserCoupons(params.userId),
      db
        .query(
          `SELECT s.*, p.name AS product_name
           FROM subscriptions s
           LEFT JOIN products p ON p.id = s.product_id
           WHERE s.user_id = $1
           ORDER BY s.created_at DESC LIMIT 20`,
          [params.userId]
        )
        .then((rows) => rows.map(mapSubscription)),
      db
        .query("SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30", [
          params.userId,
        ])
        .then((rows) => rows.map(mapOrder)),
      db
        .query("SELECT * FROM payments WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30", [
          params.userId,
        ])
        .then((rows) => rows.map(mapPayment)),
      db
        .query("SELECT * FROM refunds WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20", [
          params.userId,
        ])
        .then((rows) => rows.map(mapRefund)),
      db
        .query("SELECT * FROM usage_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT 40", [
          params.userId,
        ])
        .then((rows) => rows.map(mapLedger)),
      db
        .query("SELECT * FROM call_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20", [
          params.userId,
        ])
        .then((rows) => rows.map(mapCallSession)),
    ]);

  return {
    user: {
      id: params.userId,
      displayName: params.displayName,
      platform: params.platform,
      country: params.country,
    },
    balance,
    entitlements,
    coupons,
    subscriptions,
    orders,
    payments,
    refunds,
    ledger,
    callSessions,
    availableProviders: getAvailableProvidersForClient(params.platform, params.country),
    mockPaymentAllowed: isMockPaymentAllowed(),
  };
}

// =========================================================================
// 영상통화 이용권 검증 · 여러 기기 동시 통화 방지 · 세션 발급
// =========================================================================
/** 서버 전체 동시 통화 상한 (MAX_CONCURRENT_CALLS). 비어 있거나 0이면 제한하지 않는다 */
export function getMaxConcurrentCalls(): number | null {
  const n = Number(process.env.MAX_CONCURRENT_CALLS || "");
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

/**
 * 지금 산타와 이어져 있거나 막 발급된 통화 수 (모든 사용자 합계).
 * 발급 후 60초 안에 연결되지 않은 세션과 하트비트가 45초 넘게 끊긴 세션은 세지 않는다.
 */
export async function countLiveCalls(db: DbClient): Promise<number> {
  const now = Date.now();
  const row = await db.queryOne<{ n: number | string }>(
    `SELECT COUNT(*) AS n FROM call_sessions
     WHERE deducted_at IS NULL
       AND (
         (status = 'issued' AND created_at >= $1)
         OR (status IN ('connected', 'conversation_started')
             AND COALESCE(last_heartbeat_at, started_at, created_at) >= $2)
       )`,
    [new Date(now - 60_000).toISOString(), new Date(now - 45_000).toISOString()]
  );
  return Number(row?.n || 0);
}

/** 동시 통화 상한 확인용 전역 잠금 번호 (pg_advisory_xact_lock) */
const CALL_CAPACITY_LOCK_KEY = 731_225;

export async function authorizeCallSession(params: {
  userId: string;
  roomName: string;
  avatarProvider: string;
  childProfileId?: string;
}): Promise<
  | { ok: true; session: CallSessionRecord; balance: UsageBalance }
  | {
      ok: false;
      code: "INSUFFICIENT_BALANCE" | "CONCURRENT_CALL_ACTIVE" | "SANTA_BUSY";
      message: string;
      balance: UsageBalance;
      activeSessionId?: string;
    }
> {
  return runInTransaction(async (tx) => {
    // 사용자 행 잠금으로 여러 기기/인스턴스의 동시 통화 시작 경합을 DB 레벨에서 직렬화
    await lockUserForUpdate(tx, params.userId);
    await settleStaleCallSessionsTx(tx, params.userId, 45);
    const balance = await recomputeUserBalanceTx(tx, params.userId);

    const nowIso = new Date().toISOString();
    const activeCutoff = new Date(Date.now() - 45_000).toISOString();
    const activeCall = await tx.queryOne<{ id: string }>(
      `SELECT id FROM call_sessions
       WHERE user_id = $1
         AND (
           (status IN ('connected', 'conversation_started') AND COALESCE(last_heartbeat_at, started_at, created_at) >= $2)
           OR (status = 'issued' AND created_at >= $2)
         )
         AND deducted_at IS NULL
       LIMIT 1`,
      [params.userId, activeCutoff]
    );

    if (activeCall) {
      return {
        ok: false as const,
        code: "CONCURRENT_CALL_ACTIVE" as const,
        message: "이미 진행 중인 영상통화가 있습니다. 기존 통화를 먼저 종료해 주세요.",
        balance,
        activeSessionId: activeCall.id,
      };
    }

    if (balance.availableSeconds < 10) {
      return {
        ok: false as const,
        code: "INSUFFICIENT_BALANCE" as const,
        message: "남은 영상통화 시간이 부족합니다. 보호자님께서 이용권을 충전해 주세요.",
        balance,
      };
    }

    // 서버 전체 동시 통화 상한: 아바타·음성 업체의 동시 접속 한도를 넘지 않도록 대기시킨다.
    // 여러 인스턴스가 동시에 세고 발급하면 상한을 넘을 수 있으므로 전역 잠금으로 한 줄로 세운다.
    const maxCalls = getMaxConcurrentCalls();
    if (maxCalls !== null) {
      await tx.queryOne("SELECT pg_advisory_xact_lock($1)", [CALL_CAPACITY_LOCK_KEY]);
      if ((await countLiveCalls(tx)) >= maxCalls) {
        return {
          ok: false as const,
          code: "SANTA_BUSY" as const,
          message: "산타할아버지가 지금 다른 친구와 통화 중이에요. 잠시 뒤 다시 걸어 주세요.",
          balance,
        };
      }
    }

    const sessionId = generateId("call");
    await tx.execute(
      `INSERT INTO call_sessions (
         id, user_id, child_profile_id, room_name, avatar_provider, status,
         allowed_seconds_at_start, is_test, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, 'issued', $6, $7, $8, $9)`,
      [
        sessionId,
        params.userId,
        (params.childProfileId || "default").slice(0, 64),
        params.roomName,
        params.avatarProvider || "anam",
        balance.availableSeconds,
        isMockPaymentAllowed(),
        nowIso,
        nowIso,
      ]
    );

    const inserted = mapCallSession(
      (await tx.queryOne("SELECT * FROM call_sessions WHERE id = $1", [sessionId]))!
    );

    return { ok: true as const, session: inserted, balance };
  });
}

// =========================================================================
// 영상통화 진행 중 이벤트 (connected / conversation_started / heartbeat / failed / end)
// =========================================================================
export async function recordCallSessionEvent(params: {
  userId: string;
  sessionId: string;
  event: "connected" | "conversation_started" | "heartbeat" | "failed" | "end";
  reason?: string;
  testElapsedOverrideSeconds?: number;
}) {
  return runInTransaction(async (tx) => {
    await lockUserForUpdate(tx, params.userId);
    const row = await tx.queryOne(
      "SELECT * FROM call_sessions WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [params.sessionId, params.userId]
    );

    if (!row) {
      throw new Error("CALL_SESSION_NOT_FOUND");
    }

    const session = mapCallSession(row);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (session.deductedAt) {
      return {
        ok: true,
        alreadySettled: true,
        session,
        remainingSeconds: Math.max(0, session.allowedSecondsAtStart - session.billedSeconds),
        warning: null as "60s" | "30s" | "exhausted" | null,
        balance: await recomputeUserBalanceTx(tx, params.userId),
      };
    }

    if (params.event === "connected") {
      await tx.execute(
        `UPDATE call_sessions
         SET status = CASE WHEN status = 'issued' THEN 'connected' ELSE status END,
             started_at = COALESCE(started_at, $1),
             last_heartbeat_at = $2,
             updated_at = $3
         WHERE id = $4`,
        [nowIso, nowIso, nowIso, session.id]
      );

      const updated = mapCallSession(
        (await tx.queryOne("SELECT * FROM call_sessions WHERE id = $1", [session.id]))!
      );
      return {
        ok: true,
        alreadySettled: false,
        session: updated,
        remainingSeconds: updated.allowedSecondsAtStart,
        warning: null as "60s" | "30s" | "exhausted" | null,
        balance: await recomputeUserBalanceTx(tx, params.userId),
      };
    }

    if (params.event === "conversation_started") {
      await tx.execute(
        `UPDATE call_sessions
         SET status = 'conversation_started',
             started_at = COALESCE(started_at, $1),
             conversation_started_at = COALESCE(conversation_started_at, $2),
             last_heartbeat_at = $3,
             updated_at = $4
         WHERE id = $5`,
        [nowIso, nowIso, nowIso, nowIso, session.id]
      );

      const updated = mapCallSession(
        (await tx.queryOne("SELECT * FROM call_sessions WHERE id = $1", [session.id]))!
      );
      return {
        ok: true,
        alreadySettled: false,
        session: updated,
        remainingSeconds: updated.allowedSecondsAtStart,
        warning: null as "60s" | "30s" | "exhausted" | null,
        balance: await recomputeUserBalanceTx(tx, params.userId),
      };
    }

    // 대화가 아직 시작되기 전 연결 실패만 0초 미차감 허용.
    // 이미 conversation_started가 기록된 뒤에 failed를 보내 0초 무료 통화를 악용하는 것은 차단하고 실제 경과 시간을 정산한다.
    if (params.event === "failed" && !session.conversationStartedAt) {
      const settled = await deductCallUsageTx(
        tx,
        session,
        0,
        params.reason || "connection_failed",
        "failed"
      );
      const updated = mapCallSession(
        (await tx.queryOne("SELECT * FROM call_sessions WHERE id = $1", [session.id]))!
      );
      return {
        ok: true,
        alreadySettled: false,
        session: updated,
        remainingSeconds: settled.balance.availableSeconds,
        warning: null as "60s" | "30s" | "exhausted" | null,
        balance: settled.balance,
      };
    }

    let serverMeasured = 0;
    if (session.conversationStartedAt) {
      const convStartMs = Date.parse(session.conversationStartedAt);
      serverMeasured = Math.max(0, Math.floor((nowMs - convStartMs) / 1000));
      if (
        isMockPaymentAllowed() &&
        typeof params.testElapsedOverrideSeconds === "number" &&
        params.testElapsedOverrideSeconds >= 0
      ) {
        serverMeasured = Math.floor(params.testElapsedOverrideSeconds);
      }
    }

    if (params.event === "heartbeat") {
      const remaining = Math.max(0, session.allowedSecondsAtStart - serverMeasured);
      await tx.execute(
        "UPDATE call_sessions SET last_heartbeat_at = $1, server_measured_seconds = $2, updated_at = $3 WHERE id = $4",
        [nowIso, serverMeasured, nowIso, session.id]
      );

      let warning: "60s" | "30s" | "exhausted" | null = null;
      if (remaining <= 0) warning = "exhausted";
      else if (remaining <= 30) warning = "30s";
      else if (remaining <= 60) warning = "60s";

      const updated = mapCallSession(
        (await tx.queryOne("SELECT * FROM call_sessions WHERE id = $1", [session.id]))!
      );

      return {
        ok: true,
        alreadySettled: false,
        session: updated,
        remainingSeconds: remaining,
        warning,
        balance: await recomputeUserBalanceTx(tx, params.userId),
      };
    }

    const billable = session.conversationStartedAt
      ? Math.max(1, Math.min(serverMeasured, session.allowedSecondsAtStart))
      : 0;

    const settled = await deductCallUsageTx(
      tx,
      session,
      billable,
      params.reason || (billable === 0 ? "ended_before_conversation" : "normal_end"),
      "ended"
    );

    const updated = mapCallSession(
      (await tx.queryOne("SELECT * FROM call_sessions WHERE id = $1", [session.id]))!
    );

    return {
      ok: true,
      alreadySettled: false,
      session: updated,
      billedSeconds: settled.billedSeconds,
      billedCalls: settled.billedCalls,
      remainingSeconds: settled.balance.availableSeconds,
      warning: null as "60s" | "30s" | "exhausted" | null,
      balance: settled.balance,
    };
  });
}

/** 최근 10분 안에 다른 통화에서 이미 산타 미응답이 있었는지 (같은 장애로 관리자 메일을 반복해 보내지 않기 위해) */
export async function hasRecentSantaNoAnswer(exceptSessionId: string): Promise<boolean> {
  const db = await getDb();
  const row = await db.queryOne<{ id: string }>(
    `SELECT id FROM call_sessions
     WHERE status = 'failed' AND end_reason = 'santa_no_answer' AND id <> $1 AND ended_at >= $2
     LIMIT 1`,
    [exceptSessionId, new Date(Date.now() - 10 * 60_000).toISOString()]
  );
  return Boolean(row);
}

// =========================================================================
// 관리자 기능 및 감사 로그
// =========================================================================
export async function writeAdminAuditLog(
  client: DbClient,
  params: {
    actorId: string;
    action: string;
    targetType: string;
    targetId: string;
    before?: unknown;
    after?: unknown;
  }
) {
  await client.execute(
    `INSERT INTO admin_audit_logs (id, actor_id, action, target_type, target_id, before_json, after_json, created_at)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)`,
    [
      generateId("aud"),
      params.actorId,
      params.action,
      params.targetType,
      params.targetId,
      params.before !== undefined ? JSON.stringify(params.before) : null,
      params.after !== undefined ? JSON.stringify(params.after) : null,
      new Date().toISOString(),
    ]
  );
}

export async function adminSaveProduct(params: {
  actorId: string;
  id?: string;
  code: string;
  name: string;
  subtitle?: string;
  description?: string;
  productType: ProductType;
  priceAmount: number;
  currency?: string;
  priceStatus?: "tentative" | "confirmed";
  grantSeconds: number;
  grantCallCount?: number;
  validityDays?: number | null;
  billingCycle?: Product["billingCycle"];
  seasonEndAt?: string | null;
  premiumContent?: boolean;
  features?: string[];
  termsSummary?: string;
  isActive?: boolean;
  sortOrder?: number;
}): Promise<Product> {
  return runInTransaction(async (tx) => {
    const now = new Date().toISOString();
    const existing = params.id
      ? await tx.queryOne("SELECT * FROM products WHERE id = $1 FOR UPDATE", [params.id])
      : null;

    if (existing) {
      const before = mapProduct(existing);
      await tx.execute(
        `UPDATE products SET
           code = $1, name = $2, subtitle = $3, description = $4, product_type = $5,
           price_amount = $6, currency = $7, price_status = $8, grant_seconds = $9,
           grant_call_count = $10, validity_days = $11, billing_cycle = $12, season_end_at = $13,
           premium_content = $14, features_json = $15::jsonb, terms_summary = $16, is_active = $17,
           sort_order = $18, updated_at = $19
         WHERE id = $20`,
        [
          params.code.trim(),
          params.name.trim(),
          (params.subtitle ?? before.subtitle).trim(),
          (params.description ?? before.description).trim(),
          params.productType,
          Math.max(0, Math.round(params.priceAmount)),
          params.currency || before.currency,
          params.priceStatus || before.priceStatus,
          Math.max(0, Math.round(params.grantSeconds)),
          Math.max(0, Math.round(params.grantCallCount ?? before.grantCallCount)),
          params.validityDays !== undefined ? params.validityDays : before.validityDays,
          params.billingCycle || before.billingCycle,
          params.seasonEndAt !== undefined ? params.seasonEndAt : before.seasonEndAt,
          params.premiumContent !== undefined ? params.premiumContent : before.premiumContent,
          JSON.stringify(params.features ?? before.features),
          (params.termsSummary ?? before.termsSummary).trim(),
          params.isActive !== undefined ? params.isActive : before.isActive,
          params.sortOrder ?? before.sortOrder,
          now,
          before.id,
        ]
      );

      const after = mapProduct(
        (await tx.queryOne("SELECT * FROM products WHERE id = $1", [before.id]))!
      );
      await writeAdminAuditLog(tx, {
        actorId: params.actorId,
        action: "product.update",
        targetType: "product",
        targetId: before.id,
        before,
        after,
      });
      return after;
    }

    const newId = generateId("prod");
    await tx.execute(
      `INSERT INTO products (
         id, code, name, subtitle, description, product_type,
         price_amount, currency, price_status, grant_seconds, grant_call_count,
         validity_days, billing_cycle, season_end_at, premium_content,
         features_json, terms_summary, is_active, sort_order, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb, $17, $18, $19, $20, $21)`,
      [
        newId,
        params.code.trim(),
        params.name.trim(),
        (params.subtitle || "").trim(),
        (params.description || "").trim(),
        params.productType,
        Math.max(0, Math.round(params.priceAmount)),
        params.currency || "KRW",
        params.priceStatus || "tentative",
        Math.max(0, Math.round(params.grantSeconds)),
        Math.max(0, Math.round(params.grantCallCount || 0)),
        params.validityDays ?? null,
        params.billingCycle || "none",
        params.seasonEndAt ?? null,
        Boolean(params.premiumContent),
        JSON.stringify(params.features || []),
        (params.termsSummary || "").trim(),
        params.isActive !== false,
        params.sortOrder ?? 100,
        now,
        now,
      ]
    );

    const created = mapProduct(
      (await tx.queryOne("SELECT * FROM products WHERE id = $1", [newId]))!
    );
    await writeAdminAuditLog(tx, {
      actorId: params.actorId,
      action: "product.create",
      targetType: "product",
      targetId: newId,
      after: created,
    });
    return created;
  });
}

/**
 * 가입·결제 흐름 단계별 수 (오늘·어제·최근 7일·최근 14일, KST).
 * 화면 단계는 funnel_daily(브라우저당 하루 1회), 나머지는 실제 데이터에서 하루 단위 사용자 수로 센다.
 */
export async function getFunnelSummary(dataFilter: "all" | "live" | "test" = "all") {
  const db = await getDb();
  const DAYS = 14;
  const today = kstDay();
  const startDay = kstDay(new Date(Date.now() - (DAYS - 1) * 86_400_000));
  const sinceIso = new Date(`${startDay}T00:00:00+09:00`).toISOString();
  const testAnd =
    dataFilter === "live" ? "AND is_test = FALSE" : dataFilter === "test" ? "AND is_test = TRUE" : "";
  const kst = (col: string) => `to_char((${col} AT TIME ZONE 'UTC') + INTERVAL '9 hours', 'YYYY-MM-DD')`;
  type Row = { day: string; n: number | string };
  const perDay = (table: string, col: string, distinctUsers: boolean, extra = "") =>
    db.query<Row>(
      `SELECT ${kst(col)} AS day, ${distinctUsers ? "COUNT(DISTINCT user_id)" : "COUNT(*)"} AS n
       FROM ${table} WHERE ${col} >= $1 ${extra} GROUP BY 1`,
      [sinceIso]
    );

  const [clientRows, signups, orders, paid, calls, letters] = await Promise.all([
    db.query<Row & { step: string }>(
      "SELECT to_char(day, 'YYYY-MM-DD') AS day, step, count AS n FROM funnel_daily WHERE day >= $1",
      [startDay]
    ),
    perDay("users", "linked_at", false),
    perDay("orders", "created_at", true, testAnd),
    perDay("payments", "approved_at", true, testAnd),
    perDay("call_sessions", "conversation_started_at", true, testAnd),
    perDay("santa_letters", "created_at", true),
  ]);

  const byStep: Record<string, Row[]> = {
    signup: signups,
    order: orders,
    paid,
    call_started: calls,
    letter: letters,
  };
  for (const r of clientRows) (byStep[r.step] ||= []).push(r);

  const yesterday = kstDay(new Date(Date.now() - 86_400_000));
  const day7 = kstDay(new Date(Date.now() - 6 * 86_400_000));
  const STEPS: Array<{ key: string; label: string }> = [
    { key: "visit", label: "방문" },
    { key: "login_view", label: "로그인 화면" },
    { key: "signup", label: "회원 가입" },
    { key: "store_view", label: "상점" },
    { key: "checkout_view", label: "결제 화면" },
    { key: "order", label: "주문 생성" },
    { key: "paid", label: "결제 완료" },
    { key: "call_view", label: "통화 화면" },
    { key: "call_started", label: "통화 시작" },
    { key: "letter", label: "편지 쓰기" },
  ];
  return STEPS.map(({ key, label }) => {
    const rows = byStep[key] || [];
    const sum = (from: string, to = today) =>
      rows.filter((r) => r.day >= from && r.day <= to).reduce((acc, r) => acc + Number(r.n || 0), 0);
    return {
      key,
      label,
      today: sum(today),
      yesterday: sum(yesterday, yesterday),
      last7: sum(day7),
      last14: sum(startDay),
    };
  });
}

/** 이 시간(초) 안에 끝난 대화를 '짧은 통화'로 본다 */
const SHORT_CALL_SECONDS = 60;
/** 종료 이유는 브라우저가 보낸 글자이므로 길이와 종류 수를 제한해 보여 준다 */
const END_REASON_MAX_LENGTH = 40;
const END_REASON_TOP_COUNT = 8;

/** 통화 품질 집계 (KST 오늘·7일·14일, call_sessions의 발급 시각 기준) */
export async function getCallQualitySummary(dataFilter: "all" | "live" | "test" = "all") {
  const db = await getDb();
  const sinceKstDay = (days: number) =>
    new Date(`${kstDay(new Date(Date.now() - (days - 1) * 86_400_000))}T00:00:00+09:00`).toISOString();
  const testAnd =
    dataFilter === "live" ? "AND is_test = FALSE" : dataFilter === "test" ? "AND is_test = TRUE" : "";

  const loadPeriod = async (days: number) => {
    // 끝난 대화: 대화가 시작됐고 정산까지 마친 통화. 짧은 통화에서 시간 소진으로 끝난 통화는 뺀다
    // (예전 기록은 종료 이유로 소진을 알 수 없어, 쓸 수 있던 시간을 다 쓴 경우도 소진으로 본다)
    const row = await db.queryOne<Record<string, number | string | null>>(
      `SELECT
         COUNT(*) AS attempts,
         COUNT(conversation_started_at) AS started,
         percentile_cont(0.5) WITHIN GROUP (
           ORDER BY EXTRACT(EPOCH FROM (conversation_started_at - started_at))::float8
         ) FILTER (WHERE conversation_started_at >= started_at) AS first_voice_median,
         COUNT(*) FILTER (WHERE conversation_started_at >= started_at) AS first_voice_samples,
         COUNT(*) FILTER (WHERE conversation_started_at IS NOT NULL AND deducted_at IS NOT NULL) AS finished,
         COUNT(*) FILTER (
           WHERE conversation_started_at IS NOT NULL AND deducted_at IS NOT NULL
             AND server_measured_seconds < ${SHORT_CALL_SECONDS}
             AND server_measured_seconds < allowed_seconds_at_start
             AND COALESCE(end_reason, '') <> 'balance_exhausted'
         ) AS short_calls,
         COUNT(*) FILTER (WHERE end_reason = 'santa_no_answer') AS no_answer
       FROM call_sessions
       WHERE created_at >= $1 ${testAnd}`,
      [sinceKstDay(days)]
    );
    const finished = Number(row?.finished || 0);
    const shortCalls = Number(row?.short_calls || 0);
    const firstVoiceSamples = Number(row?.first_voice_samples || 0);
    return {
      attempts: Number(row?.attempts || 0),
      started: Number(row?.started || 0),
      firstVoiceMedianSec:
        firstVoiceSamples > 0 ? Math.round(Number(row?.first_voice_median || 0) * 10) / 10 : null,
      firstVoiceSamples,
      finished,
      shortCalls,
      shortCallPercent: finished > 0 ? Math.round((shortCalls / finished) * 100) : null,
      noAnswer: Number(row?.no_answer || 0),
    };
  };

  const [today, last7, last14, reasonRows] = await Promise.all([
    loadPeriod(1),
    loadPeriod(7),
    loadPeriod(14),
    db.query<{ reason: string; n: number | string; total: number | string }>(
      `SELECT LEFT(end_reason, ${END_REASON_MAX_LENGTH}) AS reason, COUNT(*) AS n, SUM(COUNT(*)) OVER () AS total
       FROM call_sessions
       WHERE created_at >= $1 AND end_reason IS NOT NULL ${testAnd}
       GROUP BY 1 ORDER BY n DESC, reason ASC LIMIT ${END_REASON_TOP_COUNT}`,
      [sinceKstDay(14)]
    ),
  ]);

  return {
    today,
    last7,
    last14,
    endReasons: reasonRows.map((r) => ({ reason: String(r.reason), count: Number(r.n || 0) })),
    endReasonTotal: Number(reasonRows[0]?.total || 0),
  };
}

export async function getAdminOverview(dataFilter: "all" | "live" | "test" = "all") {
  const db = await getDb();
  const isTestWhere =
    dataFilter === "live"
      ? "WHERE is_test = FALSE"
      : dataFilter === "test"
      ? "WHERE is_test = TRUE"
      : "";
  const isTestAnd =
    dataFilter === "live"
      ? "AND s.is_test = FALSE"
      : dataFilter === "test"
      ? "AND s.is_test = TRUE"
      : "";

  const [products, users, orders, refunds, subscriptions, callSessions, auditLogs] =
    await Promise.all([
      listProducts(true),
      db.query(
        `SELECT u.id, u.email, u.auth_user_id, u.display_name, u.platform, u.country, u.created_at,
                COALESCE(b.available_seconds, 0) AS available_seconds,
                COALESCE(b.available_calls, 0) AS available_calls,
                COALESCE(b.available_letters, 0) AS available_letters,
                COALESCE(b.letter_theme_rank, 0) AS letter_theme_rank,
                COALESCE(b.has_premium_content, FALSE) AS has_premium_content,
                b.active_season_pass_until
         FROM users u
         LEFT JOIN usage_balances b ON b.user_id = u.id
         ORDER BY u.created_at DESC LIMIT 100`
      ),
      db
        .query(`SELECT * FROM orders ${isTestWhere} ORDER BY created_at DESC LIMIT 100`)
        .then((rows) => rows.map(mapOrder)),
      db
        .query(
          `SELECT r.*,
                  o.order_no,
                  o.amount AS order_amount,
                  o.product_snapshot_json,
                  u.email AS user_email,
                  COALESCE(b.available_seconds, 0) AS user_remaining_seconds,
                  COALESCE((SELECT SUM(remaining_letters) FROM entitlements e WHERE e.user_id = r.user_id AND e.status = 'active'), 0) AS user_remaining_letters,
                  COALESCE((SELECT SUM(billed_seconds) FROM call_sessions c WHERE c.user_id = r.user_id), 0) AS user_used_call_seconds,
                  COALESCE((SELECT COUNT(*) FROM santa_letters l WHERE l.user_id = r.user_id), 0) AS user_written_letters
           FROM refunds r
           LEFT JOIN orders o ON o.id = r.order_id
           LEFT JOIN users u ON u.id = r.user_id
           LEFT JOIN usage_balances b ON b.user_id = r.user_id
           ${isTestWhere ? isTestWhere.replace("is_test", "r.is_test") : ""}
           ORDER BY CASE WHEN r.status = 'requested' THEN 0 ELSE 1 END, r.created_at DESC
           LIMIT 100`
        )
        .then((rows) =>
          rows.map((r) => {
            const base = mapRefund(r);
            const snap =
              r.product_snapshot_json && typeof r.product_snapshot_json === "object"
                ? (r.product_snapshot_json as { name?: string })
                : null;
            return {
              ...base,
              orderNo: r.order_no ? String(r.order_no) : undefined,
              productName: snap?.name ? String(snap.name) : undefined,
              orderAmount: r.order_amount != null ? Number(r.order_amount) : undefined,
              userEmail: r.user_email ? String(r.user_email) : null,
              remainingSeconds: Number(r.user_remaining_seconds || 0),
              remainingLetters: Number(r.user_remaining_letters || 0),
              usedCallSeconds: Number(r.user_used_call_seconds || 0),
              writtenLettersCount: Number(r.user_written_letters || 0),
            };
          })
        ),
      db
        .query(
          `SELECT s.*, p.name AS product_name
           FROM subscriptions s
           LEFT JOIN products p ON p.id = s.product_id
           WHERE 1=1 ${isTestAnd}
           ORDER BY s.created_at DESC LIMIT 100`
        )
        .then((rows) => rows.map(mapSubscription)),
      db
        .query(`SELECT * FROM call_sessions ${isTestWhere} ORDER BY created_at DESC LIMIT 100`)
        .then((rows) => rows.map(mapCallSession)),
      db
        .query("SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT 100")
        .then((rows) =>
          rows.map(
            (r): AdminAuditLog => ({
              id: String(r.id),
              actorId: String(r.actor_id),
              action: String(r.action),
              targetType: String(r.target_type),
              targetId: String(r.target_id),
              beforeJson: r.before_json ? JSON.stringify(r.before_json) : null,
              afterJson: r.after_json ? JSON.stringify(r.after_json) : null,
              createdAt: toIso(r.created_at),
            })
          )
        ),
    ]);

  const totalRevenueKrw = orders
    .filter((o) => o.status === "paid")
    .reduce((acc, o) => acc + o.amount, 0);
  const totalRefundedKrw = refunds
    .filter((r) => r.status === "completed")
    .reduce((acc, r) => acc + r.amount, 0);
  const totalCallSeconds = callSessions.reduce((acc, c) => acc + c.billedSeconds, 0);
  const totalApiCostKrw = callSessions.reduce((acc, c) => acc + c.estimatedApiCostKrw, 0);
  const liveCalls = { active: await countLiveCalls(db), max: getMaxConcurrentCalls() };
  const funnel = await getFunnelSummary(dataFilter);
  const callQuality = await getCallQualitySummary(dataFilter);
  const couponPolicy = await getSignupCouponPolicy(db);
  let recentCoupons: UserCouponRecord[] = [];
  let couponStats = { total: 0, available: 0, used: 0, expired: 0 };
  try {
    const nowIso = new Date().toISOString();
    await db.execute(
      `UPDATE user_coupons SET status = 'expired', updated_at = $1
       WHERE status = 'available' AND expires_at <= $2`,
      [nowIso, nowIso]
    );
    const [cpnRows, statRow] = await Promise.all([
      db.query(
        `SELECT c.*, u.email AS user_email
         FROM user_coupons c
         LEFT JOIN users u ON u.id = c.user_id
         ORDER BY c.created_at DESC LIMIT 60`
      ),
      db.queryOne<{
        total: string | number;
        available: string | number;
        used: string | number;
        expired: string | number;
      }>(
        `SELECT
           COUNT(*) AS total,
           COUNT(*) FILTER (WHERE status = 'available') AS available,
           COUNT(*) FILTER (WHERE status = 'used') AS used,
           COUNT(*) FILTER (WHERE status = 'expired') AS expired
         FROM user_coupons`
      ),
    ]);
    recentCoupons = cpnRows.map(mapUserCoupon);
    couponStats = {
      total: Number(statRow?.total || 0),
      available: Number(statRow?.available || 0),
      used: Number(statRow?.used || 0),
      expired: Number(statRow?.expired || 0),
    };
  } catch (err) {
    if (!isMissingCouponTableError(err)) throw err;
  }

  return {
    filter: dataFilter,
    liveCalls,
    callQuality,
    funnel,
    couponPolicy,
    couponStats,
    recentCoupons,
    mockPaymentAllowed: isMockPaymentAllowed(),
    metrics: {
      totalUsers: users.length,
      activeSubscriptions: subscriptions.filter((s) =>
        ["active", "cancel_at_period_end"].includes(s.status)
      ).length,
      totalRevenueKrw,
      totalRefundedKrw,
      totalCallSeconds,
      totalApiCostKrw,
    },
    products,
    users: users.map((u) => ({
      id: String(u.id),
      email: u.email ? String(u.email) : null,
      isMember: Boolean(u.auth_user_id),
      displayName: String(u.display_name),
      platform: String(u.platform),
      country: String(u.country),
      availableSeconds: Number(u.available_seconds || 0),
      availableCalls: Number(u.available_calls || 0),
      availableLetters: Number(u.available_letters || 0),
      letterThemeRank: Number(u.letter_theme_rank || 0),
      hasPremiumContent: Boolean(u.has_premium_content),
      activeSeasonPassUntil: toIsoOrNull(u.active_season_pass_until),
      createdAt: toIso(u.created_at),
    })),
    orders,
    refunds,
    subscriptions,
    callSessions,
    auditLogs,
  };
}

/** 관리자 전용: 체험단·CS 보상용 수동 이용권(통화 시간 · 산타 편지 · 특전) 즉시 지급 */
export async function adminGrantManualEntitlement(params: {
  userLookup: string;
  seconds: number;
  letters: number;
  premiumContent: boolean;
  letterThemeRank: number;
  validityDays?: number;
  reason: string;
  actorId: string;
}) {
  const lookup = String(params.userLookup || "").trim();
  if (!lookup) throw new Error("USER_LOOKUP_REQUIRED");

  const seconds = Math.max(0, Math.min(36000, Math.floor(Number(params.seconds) || 0)));
  const letters = Math.max(0, Math.min(50, Math.floor(Number(params.letters) || 0)));
  const letterThemeRank = Math.max(0, Math.min(2, Math.floor(Number(params.letterThemeRank) || 0)));
  const validityDays = Math.max(1, Math.min(365, Math.floor(Number(params.validityDays) || 90)));
  const premiumContent = Boolean(params.premiumContent);
  if (seconds <= 0 && letters <= 0 && !premiumContent) {
    throw new Error("GRANT_AMOUNT_REQUIRED");
  }

  const cleanReason =
    String(params.reason || "")
      .replace(/[\r\n\t\x00-\x1f\x7f]+/g, " ")
      .trim()
      .slice(0, 180) || "관리자 수동 이용권 지급";

  const db = await getDb();
  const targetUser = await db.queryOne<{ id: string; email: string | null }>(
    `SELECT id, email FROM users
     WHERE id = $1 OR (email IS NOT NULL AND LOWER(email) = LOWER($1))
     ORDER BY linked_at DESC NULLS LAST, created_at DESC
     LIMIT 1`,
    [lookup]
  );
  if (!targetUser) {
    throw new Error("USER_NOT_FOUND");
  }

  const grantId = generateId("adm");
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + validityDays * 86_400_000).toISOString();

  const result = await runInTransaction(async (tx) => {
    await lockUserForUpdate(tx, targetUser.id);
    const beforeBal = await recomputeUserBalanceTx(tx, targetUser.id);

    if (seconds > 0 || letters > 0 || letterThemeRank > 0) {
      await tx.execute(
        `INSERT INTO entitlements (
           id, user_id, source_type, source_id, product_id, entitlement_type,
           status, granted_seconds, remaining_seconds, granted_calls, remaining_calls,
           granted_letters, remaining_letters, letter_theme_rank,
           starts_at, expires_at, is_test, created_at, updated_at
         ) VALUES ($1, $2, 'admin_grant', $3, NULL, 'call_time', 'active', $4, $4, 0, 0, $5, $5, $6, $7, $8, FALSE, $7, $7)`,
        [generateId("ent"), targetUser.id, grantId, seconds, letters, letterThemeRank, nowIso, expiresAt]
      );
    }

    if (premiumContent) {
      await tx.execute(
        `INSERT INTO entitlements (
           id, user_id, source_type, source_id, product_id, entitlement_type,
           status, granted_seconds, remaining_seconds, granted_calls, remaining_calls,
           granted_letters, remaining_letters, letter_theme_rank,
           starts_at, expires_at, is_test, created_at, updated_at
         ) VALUES ($1, $2, 'admin_grant', $3, NULL, 'premium_content', 'active', 0, 0, 0, 0, 0, 0, $4, $5, $6, FALSE, $5, $5)`,
        [generateId("ent"), targetUser.id, grantId, letterThemeRank, nowIso, expiresAt]
      );
    }

    const afterBal = await recomputeUserBalanceTx(tx, targetUser.id);

    await tx.execute(
      `INSERT INTO usage_ledger (
         id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
         reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
       ) VALUES ($1, $2, $3, 0, $4, $5, 'admin_adjust', 'admin_grant', $6, $7, $8, FALSE, $9)`,
      [
        generateId("ldg"),
        targetUser.id,
        seconds,
        afterBal.availableSeconds,
        afterBal.availableCalls,
        grantId,
        `admin_grant:${grantId}`,
        cleanReason,
        nowIso,
      ]
    );

    return { beforeBal, afterBal };
  });

  await writeAdminAuditLog(db, {
    actorId: params.actorId,
    action: "entitlement.manual_grant",
    targetType: "user",
    targetId: targetUser.id,
    before: {
      availableSeconds: result.beforeBal.availableSeconds,
      availableLetters: result.beforeBal.availableLetters,
      hasPremiumContent: result.beforeBal.hasPremiumContent,
    },
    after: {
      grantId,
      addedSeconds: seconds,
      addedLetters: letters,
      premiumContent,
      letterThemeRank,
      validityDays,
      reason: cleanReason,
      availableSeconds: result.afterBal.availableSeconds,
      availableLetters: result.afterBal.availableLetters,
      hasPremiumContent: result.afterBal.hasPremiumContent,
    },
  });

  return {
    ok: true,
    grantId,
    userId: targetUser.id,
    email: targetUser.email,
    balance: result.afterBal,
  };
}
