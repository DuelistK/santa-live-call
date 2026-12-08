// 커머스(상품·주문·결제·구독·권한·환불·웹훅 멱등성) 및 영상통화 서버 과금·정산 핵심 서비스
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { getDb, runInTransaction, generateId } from "@/lib/db";
import { sanitizeForStorageOrLog } from "@/lib/auth";
import {
  AdminAuditLog,
  CallSessionRecord,
  ClientPlatform,
  EntitlementRecord,
  Order,
  PaymentProviderId,
  PaymentRecord,
  Product,
  ProductType,
  RefundRecord,
  SubscriptionRecord,
  UsageBalance,
  UsageLedgerEntry,
  UserCommerceSummary,
} from "@/types/commerce";
import {
  assertProviderAllowedForRequest,
  getAvailableProvidersForClient,
  getPaymentProvider,
  isMockPaymentAllowed,
} from "./policy";
import { PaymentVerificationInput } from "./types";

// =========================================================================
// DB Row -> 도메인 객체 매퍼
// =========================================================================
function mapProduct(row: Record<string, unknown>): Product {
  let features: string[] = [];
  try {
    features = JSON.parse(String(row.features_json || "[]"));
  } catch {
    features = [];
  }
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    subtitle: String(row.subtitle || ""),
    description: String(row.description || ""),
    productType: row.product_type as ProductType,
    priceAmount: Number(row.price_amount || 0),
    currency: String(row.currency || "KRW"),
    priceStatus: (row.price_status === "confirmed" ? "confirmed" : "tentative"),
    grantSeconds: Number(row.grant_seconds || 0),
    grantCallCount: Number(row.grant_call_count || 0),
    validityDays: row.validity_days === null || row.validity_days === undefined ? null : Number(row.validity_days),
    billingCycle: (row.billing_cycle as Product["billingCycle"]) || "none",
    seasonEndAt: row.season_end_at ? String(row.season_end_at) : null,
    premiumContent: Boolean(row.premium_content),
    features,
    termsSummary: String(row.terms_summary || ""),
    isActive: Boolean(row.is_active),
    sortOrder: Number(row.sort_order || 100),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapOrder(row: Record<string, unknown>): Order {
  let snapshot: Partial<Product> = {};
  try {
    snapshot = JSON.parse(String(row.product_snapshot_json || "{}"));
  } catch {
    snapshot = {};
  }
  return {
    id: String(row.id),
    orderNo: String(row.order_no),
    userId: String(row.user_id),
    productId: String(row.product_id),
    productSnapshot: snapshot,
    amount: Number(row.amount || 0),
    currency: String(row.currency || "KRW"),
    provider: row.provider as PaymentProviderId,
    status: row.status as Order["status"],
    isTest: Boolean(row.is_test),
    guardianVerifiedAt: row.guardian_verified_at ? String(row.guardian_verified_at) : null,
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapPayment(row: Record<string, unknown>): PaymentRecord {
  let safeMetadata: Record<string, unknown> = {};
  try {
    safeMetadata = JSON.parse(String(row.safe_metadata_json || "{}"));
  } catch {
    safeMetadata = {};
  }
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
    safeMetadata,
    isTest: Boolean(row.is_test),
    approvedAt: row.approved_at ? String(row.approved_at) : null,
    failedReason: row.failed_reason ? String(row.failed_reason) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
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
    currentPeriodStart: String(row.current_period_start),
    currentPeriodEnd: String(row.current_period_end),
    nextBillingAt: row.next_billing_at ? String(row.next_billing_at) : null,
    cancelledAt: row.cancelled_at ? String(row.cancelled_at) : null,
    cancelReason: row.cancel_reason ? String(row.cancel_reason) : null,
    isTest: Boolean(row.is_test),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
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
    startsAt: String(row.starts_at),
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    isTest: Boolean(row.is_test),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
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
    createdAt: String(row.created_at),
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
    startedAt: row.started_at ? String(row.started_at) : null,
    conversationStartedAt: row.conversation_started_at ? String(row.conversation_started_at) : null,
    lastHeartbeatAt: row.last_heartbeat_at ? String(row.last_heartbeat_at) : null,
    endedAt: row.ended_at ? String(row.ended_at) : null,
    serverMeasuredSeconds: Number(row.server_measured_seconds || 0),
    billedSeconds: Number(row.billed_seconds || 0),
    billedCalls: Number(row.billed_calls || 0),
    estimatedApiCostKrw: Number(row.estimated_api_cost_krw || 0),
    deductedAt: row.deducted_at ? String(row.deducted_at) : null,
    endReason: row.end_reason ? String(row.end_reason) : null,
    isTest: Boolean(row.is_test),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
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
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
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
  // STT(Deepgram ~6원/분) + LLM(DeepSeek ~1원/분) + TTS(ElevenLabs v4 Turbo ~28원/분) = 기본 ~35원/분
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
// 잔액 재계산 & 만료 처리 (항상 active entitlements의 단일 진실 원본 유지)
// =========================================================================
export function recomputeUserBalanceTx(db: DatabaseSync, userId: string): UsageBalance {
  const now = new Date().toISOString();

  // 1. 만료된 권한 자동 만료 처리
  db.prepare(
    `UPDATE entitlements
     SET status = 'expired', remaining_seconds = 0, remaining_calls = 0, updated_at = ?
     WHERE user_id = ? AND status = 'active' AND expires_at IS NOT NULL AND expires_at <= ?`
  ).run(now, userId, now);

  // 2. 만료된 구독 자동 만료 처리
  db.prepare(
    `UPDATE subscriptions
     SET status = 'expired', auto_renew = 0, next_billing_at = NULL, updated_at = ?
     WHERE user_id = ? AND status IN ('active', 'cancel_at_period_end', 'past_due')
       AND current_period_end <= ?`
  ).run(now, userId, now);

  // 3. 활성 권한 집계
  const agg = db
    .prepare(
      `SELECT
        COALESCE(SUM(remaining_seconds), 0) AS total_seconds,
        COALESCE(SUM(remaining_calls), 0) AS total_calls,
        MAX(CASE WHEN entitlement_type IN ('premium_content', 'season_pass') THEN 1 ELSE 0 END) AS has_premium,
        MAX(CASE WHEN entitlement_type = 'season_pass' THEN expires_at ELSE NULL END) AS season_until
       FROM entitlements
       WHERE user_id = ? AND status = 'active'`
    )
    .get(userId) as {
    total_seconds: number;
    total_calls: number;
    has_premium: number;
    season_until: string | null;
  };

  // 활성 구독이 있으면 프리미엄 콘텐츠 유지
  const activeSub = db
    .prepare(
      `SELECT id FROM subscriptions
       WHERE user_id = ? AND status IN ('active', 'cancel_at_period_end') AND current_period_end > ?
       LIMIT 1`
    )
    .get(userId, now) as { id: string } | undefined;

  const hasPremium = agg.has_premium === 1 || Boolean(activeSub) ? 1 : 0;

  db.prepare(
    `INSERT INTO usage_balances (
       user_id, available_seconds, available_calls, has_premium_content, active_season_pass_until, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       available_seconds = excluded.available_seconds,
       available_calls = excluded.available_calls,
       has_premium_content = excluded.has_premium_content,
       active_season_pass_until = excluded.active_season_pass_until,
       updated_at = excluded.updated_at`
  ).run(
    userId,
    agg.total_seconds,
    agg.total_calls,
    hasPremium,
    agg.season_until,
    now
  );

  return {
    userId,
    availableSeconds: agg.total_seconds,
    availableCalls: agg.total_calls,
    hasPremiumContent: hasPremium === 1,
    activeSeasonPassUntil: agg.season_until,
    updatedAt: now,
  };
}

// =========================================================================
// 비정상 종료(하트비트 끊김) 통화 세션 자동 정산
// =========================================================================
export function settleStaleCallSessionsTx(
  db: DatabaseSync,
  userId: string,
  staleThresholdSec = 45
): number {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cutoffIso = new Date(nowMs - staleThresholdSec * 1000).toISOString();

  const staleRows = db
    .prepare(
      `SELECT * FROM call_sessions
       WHERE user_id = ?
         AND status IN ('issued', 'connected', 'conversation_started')
         AND deducted_at IS NULL
         AND COALESCE(last_heartbeat_at, started_at, created_at) < ?`
    )
    .all(userId, cutoffIso) as Record<string, unknown>[];

  let settled = 0;
  for (const row of staleRows) {
    const sess = mapCallSession(row);
    // 실제 대화가 시작되지 않았던 연결 실패/이탈 세션은 0초 차감
    if (!sess.conversationStartedAt) {
      db.prepare(
        `UPDATE call_sessions
         SET status = 'abandoned', ended_at = ?, server_measured_seconds = 0,
             billed_seconds = 0, billed_calls = 0, deducted_at = ?,
             end_reason = 'abandoned_before_conversation', updated_at = ?
         WHERE id = ? AND deducted_at IS NULL`
      ).run(nowIso, nowIso, nowIso, sess.id);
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

    deductCallUsageTx(db, sess, measuredSec, "abnormal_disconnect_settled", "abandoned");
    settled += 1;
  }

  return settled;
}

// FIFO(유효기간 임박 순) 권한 차감 + 멱등 원장 기록
function deductCallUsageTx(
  db: DatabaseSync,
  session: CallSessionRecord,
  billedSeconds: number,
  endReason: string,
  finalStatus: "ended" | "abandoned" | "failed"
): { billedSeconds: number; billedCalls: number; balance: UsageBalance } {
  const now = new Date().toISOString();
  const idemKey = `call_deduct:${session.id}`;

  // 중복 차감 방지 (이미 원장에 기록되었으면 스킵)
  const existingLedger = db
    .prepare("SELECT id FROM usage_ledger WHERE idempotency_key = ?")
    .get(idemKey) as { id: string } | undefined;

  if (existingLedger || session.deductedAt) {
    const bal = recomputeUserBalanceTx(db, session.userId);
    return {
      billedSeconds: session.billedSeconds,
      billedCalls: session.billedCalls,
      balance: bal,
    };
  }

  let toDeductSec = Math.max(0, Math.round(billedSeconds));
  let deductedCalls = 0;

  if (toDeductSec > 0) {
    const activeEnts = db
      .prepare(
        `SELECT * FROM entitlements
         WHERE user_id = ? AND status = 'active' AND (remaining_seconds > 0 OR remaining_calls > 0)
         ORDER BY CASE WHEN expires_at IS NULL THEN 1 ELSE 0 END, expires_at ASC, created_at ASC`
      )
      .all(session.userId) as Record<string, unknown>[];

    let remainingToDeduct = toDeductSec;
    for (const entRow of activeEnts) {
      if (remainingToDeduct <= 0) break;
      const ent = mapEntitlement(entRow);
      if (ent.remainingSeconds > 0) {
        const take = Math.min(ent.remainingSeconds, remainingToDeduct);
        const nextRemSec = ent.remainingSeconds - take;
        let nextRemCalls = ent.remainingCalls;
        if (ent.remainingCalls > 0 && deductedCalls === 0) {
          nextRemCalls = Math.max(0, ent.remainingCalls - 1);
          deductedCalls = 1;
        }
        db.prepare(
          `UPDATE entitlements SET remaining_seconds = ?, remaining_calls = ?, updated_at = ? WHERE id = ?`
        ).run(nextRemSec, nextRemCalls, now, ent.id);
        remainingToDeduct -= take;
      }
    }
    toDeductSec = toDeductSec - remainingToDeduct;
  }

  const estCost = estimateCallApiCostKrw(toDeductSec, session.avatarProvider);

  db.prepare(
    `UPDATE call_sessions
     SET status = ?, ended_at = ?, server_measured_seconds = ?,
         billed_seconds = ?, billed_calls = ?, estimated_api_cost_krw = ?,
         deducted_at = ?, end_reason = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    finalStatus,
    now,
    billedSeconds,
    toDeductSec,
    deductedCalls,
    estCost,
    now,
    endReason,
    now,
    session.id
  );

  const balance = recomputeUserBalanceTx(db, session.userId);

  if (toDeductSec > 0 || deductedCalls > 0) {
    db.prepare(
      `INSERT INTO usage_ledger (
         id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
         reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'call_deduction', 'call_session', ?, ?, ?, ?, ?)`
    ).run(
      generateId("ldg"),
      session.userId,
      -toDeductSec,
      -deductedCalls,
      balance.availableSeconds,
      balance.availableCalls,
      session.id,
      idemKey,
      `영상통화 ${toDeductSec}초 사용 정산 (${endReason})`,
      session.isTest ? 1 : 0,
      now
    );
  }

  return { billedSeconds: toDeductSec, billedCalls: deductedCalls, balance };
}

// =========================================================================
// 상품 조회
// =========================================================================
export function listProducts(includeInactive = false): Product[] {
  const db = getDb();
  const rows = (
    includeInactive
      ? db.prepare("SELECT * FROM products ORDER BY sort_order ASC, created_at ASC").all()
      : db
          .prepare("SELECT * FROM products WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC")
          .all()
  ) as Record<string, unknown>[];
  return rows.map(mapProduct);
}

export function getProductById(productId: string): Product | null {
  const db = getDb();
  const row = db.prepare("SELECT * FROM products WHERE id = ?").get(productId) as
    | Record<string, unknown>
    | undefined;
  return row ? mapProduct(row) : null;
}

// =========================================================================
// 주문 생성 (가격·상품 정보는 반드시 서버 DB 기준으로만 결정)
// =========================================================================
export async function createOrder(params: {
  userId: string;
  productId: string;
  provider: PaymentProviderId;
  platform: ClientPlatform;
  country: string;
  guardianVerified: boolean;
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

  const product = getProductById(params.productId);
  if (!product || !product.isActive) {
    throw new Error("PRODUCT_NOT_AVAILABLE");
  }

  const order = runInTransaction((db) => {
    if (params.idempotencyKey) {
      const existing = db
        .prepare("SELECT * FROM orders WHERE idempotency_key = ? AND user_id = ?")
        .get(params.idempotencyKey, params.userId) as Record<string, unknown> | undefined;
      if (existing) {
        return mapOrder(existing);
      }
    }

    const now = new Date().toISOString();
    const orderId = generateId("ord");
    const orderNo = `SNT-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${crypto
      .randomBytes(3)
      .toString("hex")
      .toUpperCase()}`;

    const isTest = provider.isTestOnly ? 1 : 0;

    db.prepare(
      `INSERT INTO orders (
         id, order_no, user_id, product_id, product_snapshot_json,
         amount, currency, provider, status, is_test, guardian_verified_at,
         idempotency_key, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)`
    ).run(
      orderId,
      orderNo,
      params.userId,
      product.id,
      JSON.stringify(product),
      product.priceAmount,
      product.currency,
      provider.id,
      isTest,
      now,
      params.idempotencyKey || null,
      now,
      now
    );

    const inserted = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId) as Record<
      string,
      unknown
    >;
    return mapOrder(inserted);
  });

  const paymentRequest = await provider.requestPayment(order, product);
  return { order, product, paymentRequest };
}

// =========================================================================
// 주문 승인 후 권한 지급 (멱등성 보장: payment_events + usage_ledger UNIQUE)
// =========================================================================
function grantEntitlementsForOrderTx(
  db: DatabaseSync,
  order: Order,
  product: Product,
  providerSubId?: string
): { granted: boolean; balance: UsageBalance; subscription?: SubscriptionRecord } {
  const now = new Date();
  const nowIso = now.toISOString();
  const ledgerIdemKey = `order_grant:${order.id}`;

  const existingGrant = db
    .prepare("SELECT id FROM usage_ledger WHERE idempotency_key = ?")
    .get(ledgerIdemKey) as { id: string } | undefined;

  if (existingGrant) {
    return { granted: false, balance: recomputeUserBalanceTx(db, order.userId) };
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

    db.prepare(
      `INSERT INTO subscriptions (
         id, user_id, product_id, provider, provider_sub_id, billing_cycle,
         status, auto_renew, current_period_start, current_period_end,
         next_billing_at, is_test, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, ?, ?, ?, ?)`
    ).run(
      subId,
      order.userId,
      product.id,
      order.provider,
      providerSubId || `sub_${order.orderNo}`,
      cycle,
      nowIso,
      periodEndIso,
      periodEndIso,
      order.isTest ? 1 : 0,
      nowIso,
      nowIso
    );

    const subRow = db
      .prepare(
        `SELECT s.*, p.name AS product_name FROM subscriptions s
         LEFT JOIN products p ON p.id = s.product_id WHERE s.id = ?`
      )
      .get(subId) as Record<string, unknown>;
    createdSub = mapSubscription(subRow);
  } else if (product.productType === "season_pass") {
    sourceType = "season_pass";
  }

  const entType: EntitlementRecord["entitlementType"] =
    product.productType === "season_pass"
      ? "season_pass"
      : product.productType === "one_time_count"
      ? "call_count"
      : "call_time";

  db.prepare(
    `INSERT INTO entitlements (
       id, user_id, source_type, source_id, product_id, entitlement_type,
       status, granted_seconds, remaining_seconds, granted_calls, remaining_calls,
       starts_at, expires_at, is_test, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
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
    order.isTest ? 1 : 0,
    nowIso,
    nowIso
  );

  // 프리미엄 콘텐츠 접근 권한 별도 부여
  if (product.premiumContent && entType !== "season_pass") {
    db.prepare(
      `INSERT INTO entitlements (
         id, user_id, source_type, source_id, product_id, entitlement_type,
         status, granted_seconds, remaining_seconds, granted_calls, remaining_calls,
         starts_at, expires_at, is_test, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, 'premium_content', 'active', 0, 0, 0, 0, ?, ?, ?, ?, ?)`
    ).run(
      generateId("ent"),
      order.userId,
      sourceType,
      sourceId,
      product.id,
      nowIso,
      expiresAt,
      order.isTest ? 1 : 0,
      nowIso,
      nowIso
    );
  }

  const balance = recomputeUserBalanceTx(db, order.userId);

  db.prepare(
    `INSERT INTO usage_ledger (
       id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
       reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, 'purchase_grant', 'order', ?, ?, ?, ?, ?)`
  ).run(
    generateId("ldg"),
    order.userId,
    product.grantSeconds,
    product.grantCallCount,
    balance.availableSeconds,
    balance.availableCalls,
    order.id,
    ledgerIdemKey,
    `${product.name} 결제 완료 지급`,
    order.isTest ? 1 : 0,
    nowIso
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
  const db = getDb();
  const orderRow = db
    .prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?")
    .get(params.orderId, params.userId) as Record<string, unknown> | undefined;

  if (!orderRow) {
    throw new Error("ORDER_NOT_FOUND");
  }
  const order = mapOrder(orderRow);
  const product = getProductById(order.productId);
  if (!product) {
    throw new Error("PRODUCT_NOT_FOUND");
  }

  const provider = assertProviderAllowedForRequest(
    order.provider,
    params.platform,
    params.country
  );

  // 이미 결제 완료된 주문이면 멱등 응답 반환 (중복 지급 방지)
  if (order.status === "paid") {
    const balance = runInTransaction((tx) => recomputeUserBalanceTx(tx, order.userId));
    return {
      ok: true,
      duplicate: true,
      order,
      balance,
      message: "이미 승인 및 지급 완료된 주문입니다.",
    };
  }

  const verification = await provider.verifyAndApprovePayment({
    order,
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
  const eventId =
    params.eventId ||
    `confirm:${order.provider}:${order.id}:${verification.providerTxId || Date.now()}`;

  return runInTransaction((tx) => {
    const now = new Date().toISOString();

    // 이벤트 중복 확인
    const existingEvt = tx
      .prepare("SELECT id FROM payment_events WHERE event_id = ?")
      .get(eventId) as { id: string } | undefined;
    if (existingEvt) {
      const freshOrder = mapOrder(
        tx.prepare("SELECT * FROM orders WHERE id = ?").get(order.id) as Record<string, unknown>
      );
      return {
        ok: freshOrder.status === "paid",
        duplicate: true,
        order: freshOrder,
        balance: recomputeUserBalanceTx(tx, order.userId),
        message: "중복 결제 이벤트가 감지되어 안전하게 무시되었습니다.",
      };
    }

    // 서버 주문 금액과 최종 승인 금액 불일치 차단
    if (verification.ok && verification.approvedAmount !== order.amount) {
      tx.prepare(
        `INSERT INTO payment_events (id, provider, event_id, event_type, order_id, payload_json, status, processed_at, created_at)
         VALUES (?, ?, ?, 'payment.failed', ?, ?, 'failed', ?, ?)`
      ).run(
        generateId("evt"),
        order.provider,
        eventId,
        order.id,
        JSON.stringify({ reason: "AMOUNT_MISMATCH" }),
        now,
        now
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

    tx.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ?").run(
      nextOrderStatus,
      now,
      order.id
    );

    tx.prepare(
      `INSERT INTO payments (
         id, order_id, user_id, provider, provider_tx_id, amount, currency,
         status, method, safe_metadata_json, is_test, approved_at, failed_reason, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(provider_tx_id) DO UPDATE SET
         status = excluded.status,
         approved_at = excluded.approved_at,
         failed_reason = excluded.failed_reason,
         updated_at = excluded.updated_at`
    ).run(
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
      order.isTest ? 1 : 0,
      verification.ok ? now : null,
      verification.failedReason || null,
      now,
      now
    );

    tx.prepare(
      `INSERT INTO payment_events (id, provider, event_id, event_type, order_id, payload_json, status, processed_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'processed', ?, ?)`
    ).run(
      generateId("evt"),
      order.provider,
      eventId,
      verification.ok ? "payment.approved" : `payment.${verification.status}`,
      order.id,
      JSON.stringify({ status: verification.status, method: verification.method }),
      now,
      now
    );

    const updatedOrder = mapOrder(
      tx.prepare("SELECT * FROM orders WHERE id = ?").get(order.id) as Record<string, unknown>
    );

    if (!verification.ok) {
      return {
        ok: false,
        duplicate: false,
        order: updatedOrder,
        balance: recomputeUserBalanceTx(tx, order.userId),
        failedReason: verification.failedReason || "결제가 승인되지 않았습니다.",
      };
    }

    const grantResult = grantEntitlementsForOrderTx(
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

// =========================================================================
// 웹훅 / 플랫폼 서버 알림 처리 (멱등성 + 서명 검증)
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

  return runInTransaction((db) => {
    const now = new Date().toISOString();

    const dup = db
      .prepare("SELECT id, status FROM payment_events WHERE event_id = ?")
      .get(parsed.eventId) as { id: string; status: string } | undefined;

    if (dup) {
      return {
        ok: true,
        duplicate: true,
        eventId: parsed.eventId,
        message: "이미 처리된 웹훅 이벤트입니다 (중복 지급 차단).",
      };
    }

    db.prepare(
      `INSERT INTO payment_events (id, provider, event_id, event_type, order_id, payload_json, status, processed_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'processed', ?, ?)`
    ).run(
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
      now
    );

    if (parsed.eventType === "payment.approved" && parsed.orderId) {
      const orderRow = db
        .prepare("SELECT * FROM orders WHERE id = ?")
        .get(parsed.orderId) as Record<string, unknown> | undefined;
      if (!orderRow) {
        return { ok: false, duplicate: false, eventId: parsed.eventId, message: "ORDER_NOT_FOUND" };
      }
      const order = mapOrder(orderRow);
      if (typeof parsed.amount === "number" && parsed.amount !== order.amount) {
        throw new Error("WEBHOOK_AMOUNT_MISMATCH");
      }
      const product = getProductById(order.productId);
      if (!product) {
        throw new Error("PRODUCT_NOT_FOUND");
      }
      db.prepare("UPDATE orders SET status = 'paid', updated_at = ? WHERE id = ?").run(now, order.id);
      const grant = grantEntitlementsForOrderTx(db, order, product, parsed.providerSubId);
      return {
        ok: true,
        duplicate: !grant.granted,
        eventId: parsed.eventId,
        balance: grant.balance,
      };
    }

    if (parsed.eventType === "subscription.renewed" && parsed.providerSubId) {
      const subRow = db
        .prepare("SELECT * FROM subscriptions WHERE provider_sub_id = ?")
        .get(parsed.providerSubId) as Record<string, unknown> | undefined;
      if (subRow) {
        const sub = mapSubscription(subRow);
        const res = renewSubscriptionTx(db, sub, parsed.eventId);
        return { ok: true, duplicate: false, eventId: parsed.eventId, ...res };
      }
    }

    if (parsed.eventType === "subscription.renewal_failed" && parsed.providerSubId) {
      db.prepare(
        "UPDATE subscriptions SET status = 'past_due', updated_at = ? WHERE provider_sub_id = ?"
      ).run(now, parsed.providerSubId);
      return { ok: true, duplicate: false, eventId: parsed.eventId };
    }

    if (parsed.eventType === "subscription.expired" && parsed.providerSubId) {
      const subRow = db
        .prepare("SELECT * FROM subscriptions WHERE provider_sub_id = ?")
        .get(parsed.providerSubId) as Record<string, unknown> | undefined;
      if (subRow) {
        const sub = mapSubscription(subRow);
        const res = expireSubscriptionTx(db, sub);
        return { ok: true, duplicate: false, eventId: parsed.eventId, ...res };
      }
    }

    return { ok: true, duplicate: false, eventId: parsed.eventId };
  });
}

// =========================================================================
// 환불 및 이용권 회수
// =========================================================================
export async function refundOrder(params: {
  orderId: string;
  userId?: string;
  reason: string;
  isAdmin?: boolean;
}) {
  const db = getDb();
  const orderRow = params.isAdmin
    ? (db.prepare("SELECT * FROM orders WHERE id = ?").get(params.orderId) as
        | Record<string, unknown>
        | undefined)
    : (db
        .prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?")
        .get(params.orderId, params.userId || "") as Record<string, unknown> | undefined);

  if (!orderRow) throw new Error("ORDER_NOT_FOUND");
  const order = mapOrder(orderRow);
  if (order.status !== "paid") {
    throw new Error("ORDER_NOT_REFUNDABLE");
  }

  const paymentRow = db
    .prepare("SELECT * FROM payments WHERE order_id = ? AND status = 'approved' ORDER BY created_at DESC LIMIT 1")
    .get(order.id) as Record<string, unknown> | undefined;
  const payment = paymentRow ? mapPayment(paymentRow) : null;

  const provider = getPaymentProvider(order.provider);
  const providerRefund = await provider.cancelOrRefundPayment({
    order,
    providerTxId: payment?.providerTxId || null,
    amount: order.amount,
    reason: params.reason || "보호자 환불 요청",
  });

  if (!providerRefund.ok) {
    throw new Error(providerRefund.error || "REFUND_PROVIDER_REJECTED");
  }

  return runInTransaction((tx) => {
    const now = new Date().toISOString();
    const idemKey = `refund_revoke:${order.id}`;

    const existingLedger = tx
      .prepare("SELECT id FROM usage_ledger WHERE idempotency_key = ?")
      .get(idemKey) as { id: string } | undefined;
    if (existingLedger) {
      return {
        ok: true,
        duplicate: true,
        balance: recomputeUserBalanceTx(tx, order.userId),
      };
    }

    // 해당 주문 또는 해당 주문으로 생성된 구독에서 부여된 권한 모두 회수
    const subRows = tx
      .prepare("SELECT id FROM subscriptions WHERE user_id = ? AND provider_sub_id = ?")
      .all(order.userId, `sub_${order.orderNo}`) as Array<{ id: string }>;
    const sourceIds = [order.id, ...subRows.map((s) => s.id)];

    const entRows = tx
      .prepare(
        `SELECT * FROM entitlements WHERE user_id = ? AND status = 'active' AND source_id IN (${sourceIds
          .map(() => "?")
          .join(",")})`
      )
      .all(order.userId, ...sourceIds) as Record<string, unknown>[];

    let revokedSec = 0;
    let revokedCalls = 0;
    for (const r of entRows) {
      const e = mapEntitlement(r);
      revokedSec += e.remainingSeconds;
      revokedCalls += e.remainingCalls;
      tx.prepare(
        "UPDATE entitlements SET status = 'revoked', remaining_seconds = 0, remaining_calls = 0, updated_at = ? WHERE id = ?"
      ).run(now, e.id);
    }

    for (const s of subRows) {
      tx.prepare(
        "UPDATE subscriptions SET status = 'cancelled', auto_renew = 0, next_billing_at = NULL, cancelled_at = ?, cancel_reason = ?, updated_at = ? WHERE id = ?"
      ).run(now, params.reason || "환불로 인한 구독 해지", now, s.id);
    }

    tx.prepare("UPDATE orders SET status = 'refunded', updated_at = ? WHERE id = ?").run(
      now,
      order.id
    );
    if (payment) {
      tx.prepare("UPDATE payments SET status = 'refunded', updated_at = ? WHERE id = ?").run(
        now,
        payment.id
      );
    }

    const refundId = generateId("ref");
    tx.prepare(
      `INSERT INTO refunds (
         id, order_id, payment_id, user_id, amount, currency, reason,
         status, revoked_seconds, revoked_calls, provider_refund_id, is_test, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?)`
    ).run(
      refundId,
      order.id,
      payment?.id || null,
      order.userId,
      order.amount,
      order.currency,
      params.reason || "보호자 환불 요청",
      revokedSec,
      revokedCalls,
      providerRefund.providerRefundId || null,
      order.isTest ? 1 : 0,
      now,
      now
    );

    const balance = recomputeUserBalanceTx(tx, order.userId);

    tx.prepare(
      `INSERT INTO usage_ledger (
         id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
         reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'refund_revoke', 'refund', ?, ?, ?, ?, ?)`
    ).run(
      generateId("ldg"),
      order.userId,
      -revokedSec,
      -revokedCalls,
      balance.availableSeconds,
      balance.availableCalls,
      refundId,
      idemKey,
      `주문 ${order.orderNo} 환불 및 미사용 이용권 회수`,
      order.isTest ? 1 : 0,
      now
    );

    return {
      ok: true,
      duplicate: false,
      refundId,
      revokedSeconds: revokedSec,
      revokedCalls,
      balance,
    };
  });
}

// =========================================================================
// 구독 관리 (해지 · 갱신 · 결제 실패 · 만료)
// =========================================================================
function renewSubscriptionTx(
  db: DatabaseSync,
  sub: SubscriptionRecord,
  renewalKey: string
) {
  const now = new Date();
  const nowIso = now.toISOString();
  const product = getProductById(sub.productId);
  if (!product) throw new Error("PRODUCT_NOT_FOUND");

  const ledgerIdemKey = `sub_renew:${sub.id}:${renewalKey}`;
  const dup = db
    .prepare("SELECT id FROM usage_ledger WHERE idempotency_key = ?")
    .get(ledgerIdemKey) as { id: string } | undefined;
  if (dup) {
    return { renewed: false, balance: recomputeUserBalanceTx(db, sub.userId) };
  }

  const periodDays = sub.billingCycle === "yearly" ? 365 : 30;
  const nextEndIso = new Date(now.getTime() + periodDays * 86_400_000).toISOString();

  db.prepare(
    `UPDATE subscriptions
     SET status = 'active', auto_renew = 1, current_period_start = ?,
         current_period_end = ?, next_billing_at = ?, updated_at = ?
     WHERE id = ?`
  ).run(nowIso, nextEndIso, nextEndIso, nowIso, sub.id);

  db.prepare(
    `INSERT INTO entitlements (
       id, user_id, source_type, source_id, product_id, entitlement_type,
       status, granted_seconds, remaining_seconds, granted_calls, remaining_calls,
       starts_at, expires_at, is_test, created_at, updated_at
     ) VALUES (?, ?, 'subscription', ?, ?, 'call_time', 'active', ?, ?, 0, 0, ?, ?, ?, ?, ?)`
  ).run(
    generateId("ent"),
    sub.userId,
    sub.id,
    product.id,
    product.grantSeconds,
    product.grantSeconds,
    nowIso,
    nextEndIso,
    sub.isTest ? 1 : 0,
    nowIso,
    nowIso
  );

  const balance = recomputeUserBalanceTx(db, sub.userId);

  db.prepare(
    `INSERT INTO usage_ledger (
       id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
       reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
     ) VALUES (?, ?, ?, 0, ?, ?, 'subscription_renewal', 'subscription', ?, ?, ?, ?, ?)`
  ).run(
    generateId("ldg"),
    sub.userId,
    product.grantSeconds,
    balance.availableSeconds,
    balance.availableCalls,
    sub.id,
    ledgerIdemKey,
    `${product.name} 정기결제 갱신 지급`,
    sub.isTest ? 1 : 0,
    nowIso
  );

  return { renewed: true, balance, nextBillingAt: nextEndIso };
}

function expireSubscriptionTx(db: DatabaseSync, sub: SubscriptionRecord) {
  const nowIso = new Date().toISOString();
  const entRows = db
    .prepare(
      "SELECT * FROM entitlements WHERE user_id = ? AND source_id = ? AND status = 'active'"
    )
    .all(sub.userId, sub.id) as Record<string, unknown>[];

  let expiredSec = 0;
  for (const r of entRows) {
    const e = mapEntitlement(r);
    expiredSec += e.remainingSeconds;
    db.prepare(
      "UPDATE entitlements SET status = 'expired', remaining_seconds = 0, remaining_calls = 0, updated_at = ? WHERE id = ?"
    ).run(nowIso, e.id);
  }

  db.prepare(
    "UPDATE subscriptions SET status = 'expired', auto_renew = 0, next_billing_at = NULL, current_period_end = ?, updated_at = ? WHERE id = ?"
  ).run(nowIso, nowIso, sub.id);

  const balance = recomputeUserBalanceTx(db, sub.userId);

  if (expiredSec > 0) {
    db.prepare(
      `INSERT OR IGNORE INTO usage_ledger (
         id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
         reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
       ) VALUES (?, ?, ?, 0, ?, ?, 'expiry_revoke', 'subscription', ?, ?, '구독 만료에 따른 잔여 시간 만료', ?, ?)`
    ).run(
      generateId("ldg"),
      sub.userId,
      -expiredSec,
      balance.availableSeconds,
      balance.availableCalls,
      sub.id,
      `sub_expire:${sub.id}`,
      sub.isTest ? 1 : 0,
      nowIso
    );
  }

  return { expired: true, expiredSeconds: expiredSec, balance };
}

export async function cancelUserSubscription(params: {
  userId: string;
  subscriptionId: string;
  reason: string;
}) {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM subscriptions WHERE id = ? AND user_id = ?")
    .get(params.subscriptionId, params.userId) as Record<string, unknown> | undefined;
  if (!row) throw new Error("SUBSCRIPTION_NOT_FOUND");
  const sub = mapSubscription(row);

  const provider = getPaymentProvider(sub.provider);
  const res = await provider.cancelSubscription(sub, params.reason);
  if (!res.ok) {
    throw new Error(res.error || "SUBSCRIPTION_CANCEL_FAILED");
  }

  // Apple / Google IAP는 플랫폼 구독 관리 URL 안내
  if (sub.provider === "apple_iap" || sub.provider === "google_play") {
    return {
      ok: true,
      managedExternally: true,
      managementUrl: res.managementUrl,
      message: res.error || "플랫폼 구독 관리 화면에서 해지할 수 있습니다.",
    };
  }

  return runInTransaction((tx) => {
    const now = new Date().toISOString();
    tx.prepare(
      `UPDATE subscriptions
       SET status = 'cancel_at_period_end', auto_renew = 0, next_billing_at = NULL,
           cancelled_at = ?, cancel_reason = ?, updated_at = ?
       WHERE id = ?`
    ).run(now, params.reason || "사용자 해지 요청", now, sub.id);

    const updated = mapSubscription(
      tx
        .prepare(
          `SELECT s.*, p.name AS product_name FROM subscriptions s
           LEFT JOIN products p ON p.id = s.product_id WHERE s.id = ?`
        )
        .get(sub.id) as Record<string, unknown>
    );

    return {
      ok: true,
      managedExternally: false,
      subscription: updated,
      balance: recomputeUserBalanceTx(tx, sub.userId),
      message: "자동 갱신이 해지되었습니다. 현재 결제 기간 만료일까지 계속 이용할 수 있습니다.",
    };
  });
}

/**
 * 개발/테스트 전용 구독 시뮬레이션 (갱신 / 정기결제 실패 / 만료)
 * 프로덕션 환경에서는 절대 차단됩니다.
 */
export function simulateSubscriptionEvent(params: {
  userId: string;
  subscriptionId: string;
  action: "renew" | "fail_renewal" | "expire";
}) {
  if (!isMockPaymentAllowed()) {
    throw new Error("MOCK_BLOCKED_IN_PRODUCTION");
  }

  return runInTransaction((db) => {
    const row = db
      .prepare("SELECT * FROM subscriptions WHERE id = ? AND user_id = ?")
      .get(params.subscriptionId, params.userId) as Record<string, unknown> | undefined;
    if (!row) throw new Error("SUBSCRIPTION_NOT_FOUND");
    const sub = mapSubscription(row);
    const now = new Date().toISOString();

    if (params.action === "renew") {
      return renewSubscriptionTx(db, sub, `sim_${Date.now()}`);
    }

    if (params.action === "fail_renewal") {
      db.prepare(
        "UPDATE subscriptions SET status = 'past_due', updated_at = ? WHERE id = ?"
      ).run(now, sub.id);
      return {
        ok: true,
        status: "past_due",
        balance: recomputeUserBalanceTx(db, sub.userId),
        message: "정기결제 실패 상태(past_due)가 시뮬레이션되었습니다. 추가 시간은 지급되지 않습니다.",
      };
    }

    return expireSubscriptionTx(db, sub);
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

  const summary = runInTransaction((db) => {
    // 결제 완료되었으나 누락된 지급이 있는지 서버 원장 교차 검증
    const paidOrders = db
      .prepare("SELECT * FROM orders WHERE user_id = ? AND status = 'paid'")
      .all(userId) as Record<string, unknown>[];

    let repaired = 0;
    for (const row of paidOrders) {
      const ord = mapOrder(row);
      const prod = getProductById(ord.productId);
      if (prod) {
        const res = grantEntitlementsForOrderTx(db, ord, prod);
        if (res.granted) repaired += 1;
      }
    }

    settleStaleCallSessionsTx(db, userId);
    const balance = recomputeUserBalanceTx(db, userId);
    return { paidOrdersCount: paidOrders.length, repaired, balance };
  });

  return {
    ok: providerResult.ok,
    repairedGrants: summary.repaired,
    totalPaidOrders: summary.paidOrdersCount,
    balance: summary.balance,
    message:
      summary.repaired > 0
        ? `누락된 이용권 ${summary.repaired}건을 복원하고 잔액을 동기화했습니다.`
        : providerResult.message,
  };
}

// =========================================================================
// 사용자 커머스 요약 조회
// =========================================================================
export function getUserCommerceSummary(params: {
  userId: string;
  displayName: string;
  platform: ClientPlatform;
  country: string;
}): UserCommerceSummary {
  const db = getDb();

  const balance = runInTransaction((tx) => {
    settleStaleCallSessionsTx(tx, params.userId);
    return recomputeUserBalanceTx(tx, params.userId);
  });

  const entitlements = (
    db
      .prepare(
        `SELECT e.*, p.name AS product_name
         FROM entitlements e
         LEFT JOIN products p ON p.id = e.product_id
         WHERE e.user_id = ?
         ORDER BY e.created_at DESC LIMIT 30`
      )
      .all(params.userId) as Record<string, unknown>[]
  ).map(mapEntitlement);

  const subscriptions = (
    db
      .prepare(
        `SELECT s.*, p.name AS product_name
         FROM subscriptions s
         LEFT JOIN products p ON p.id = s.product_id
         WHERE s.user_id = ?
         ORDER BY s.created_at DESC LIMIT 20`
      )
      .all(params.userId) as Record<string, unknown>[]
  ).map(mapSubscription);

  const orders = (
    db
      .prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 30")
      .all(params.userId) as Record<string, unknown>[]
  ).map(mapOrder);

  const payments = (
    db
      .prepare("SELECT * FROM payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 30")
      .all(params.userId) as Record<string, unknown>[]
  ).map(mapPayment);

  const refunds = (
    db
      .prepare("SELECT * FROM refunds WHERE user_id = ? ORDER BY created_at DESC LIMIT 20")
      .all(params.userId) as Record<string, unknown>[]
  ).map(mapRefund);

  const ledger = (
    db
      .prepare("SELECT * FROM usage_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 40")
      .all(params.userId) as Record<string, unknown>[]
  ).map(mapLedger);

  const callSessions = (
    db
      .prepare("SELECT * FROM call_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20")
      .all(params.userId) as Record<string, unknown>[]
  ).map(mapCallSession);

  return {
    user: {
      id: params.userId,
      displayName: params.displayName,
      platform: params.platform,
      country: params.country,
    },
    balance,
    entitlements,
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
// 영상통화 이용권 검증 · 동시 통화 방지 · 세션 발급
// =========================================================================
export function authorizeCallSession(params: {
  userId: string;
  roomName: string;
  avatarProvider: string;
}):
  | { ok: true; session: CallSessionRecord; balance: UsageBalance }
  | {
      ok: false;
      code: "INSUFFICIENT_BALANCE" | "CONCURRENT_CALL_ACTIVE";
      message: string;
      balance: UsageBalance;
      activeSessionId?: string;
    } {
  return runInTransaction((db) => {
    settleStaleCallSessionsTx(db, params.userId, 45);
    const balance = recomputeUserBalanceTx(db, params.userId);

    // 1. 동시 통화 및 중복 사용 방지
    const nowIso = new Date().toISOString();
    const activeCutoff = new Date(Date.now() - 45_000).toISOString();
    const activeCall = db
      .prepare(
        `SELECT id FROM call_sessions
         WHERE user_id = ?
           AND status IN ('connected', 'conversation_started')
           AND deducted_at IS NULL
           AND COALESCE(last_heartbeat_at, started_at, created_at) >= ?
         LIMIT 1`
      )
      .get(params.userId, activeCutoff) as { id: string } | undefined;

    if (activeCall) {
      return {
        ok: false as const,
        code: "CONCURRENT_CALL_ACTIVE" as const,
        message: "이미 진행 중인 영상통화가 있습니다. 기존 통화를 먼저 종료해 주세요.",
        balance,
        activeSessionId: activeCall.id,
      };
    }

    // 2. 잔여 시간 확인 (최소 10초 이상 필요)
    if (balance.availableSeconds < 10) {
      return {
        ok: false as const,
        code: "INSUFFICIENT_BALANCE" as const,
        message: "남은 영상통화 시간이 부족합니다. 보호자님께서 이용권을 충전해 주세요.",
        balance,
      };
    }

    // 3. 통화 세션 생성
    const sessionId = generateId("call");
    db.prepare(
      `INSERT INTO call_sessions (
         id, user_id, room_name, avatar_provider, status,
         allowed_seconds_at_start, is_test, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 'issued', ?, ?, ?, ?)`
    ).run(
      sessionId,
      params.userId,
      params.roomName,
      params.avatarProvider || "anam",
      balance.availableSeconds,
      isMockPaymentAllowed() ? 1 : 0,
      nowIso,
      nowIso
    );

    const inserted = mapCallSession(
      db.prepare("SELECT * FROM call_sessions WHERE id = ?").get(sessionId) as Record<
        string,
        unknown
      >
    );

    return { ok: true as const, session: inserted, balance };
  });
}

// =========================================================================
// 영상통화 진행 중 이벤트 (connected / conversation_started / heartbeat / failed / end)
// =========================================================================
export function recordCallSessionEvent(params: {
  userId: string;
  sessionId: string;
  event: "connected" | "conversation_started" | "heartbeat" | "failed" | "end";
  reason?: string;
  /** 테스트 환경에서만 경과 초를 강제 시뮬레이션할 때 사용 (프로덕션 무시) */
  testElapsedOverrideSeconds?: number;
}) {
  return runInTransaction((db) => {
    const row = db
      .prepare("SELECT * FROM call_sessions WHERE id = ? AND user_id = ?")
      .get(params.sessionId, params.userId) as Record<string, unknown> | undefined;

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
        balance: recomputeUserBalanceTx(db, params.userId),
      };
    }

    if (params.event === "connected") {
      db.prepare(
        `UPDATE call_sessions
         SET status = CASE WHEN status = 'issued' THEN 'connected' ELSE status END,
             started_at = COALESCE(started_at, ?),
             last_heartbeat_at = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(nowIso, nowIso, nowIso, session.id);

      const updated = mapCallSession(
        db.prepare("SELECT * FROM call_sessions WHERE id = ?").get(session.id) as Record<
          string,
          unknown
        >
      );
      return {
        ok: true,
        alreadySettled: false,
        session: updated,
        remainingSeconds: updated.allowedSecondsAtStart,
        warning: null as "60s" | "30s" | "exhausted" | null,
        balance: recomputeUserBalanceTx(db, params.userId),
      };
    }

    if (params.event === "conversation_started") {
      db.prepare(
        `UPDATE call_sessions
         SET status = 'conversation_started',
             started_at = COALESCE(started_at, ?),
             conversation_started_at = COALESCE(conversation_started_at, ?),
             last_heartbeat_at = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(nowIso, nowIso, nowIso, nowIso, session.id);

      const updated = mapCallSession(
        db.prepare("SELECT * FROM call_sessions WHERE id = ?").get(session.id) as Record<
          string,
          unknown
        >
      );
      return {
        ok: true,
        alreadySettled: false,
        session: updated,
        remainingSeconds: updated.allowedSecondsAtStart,
        warning: null as "60s" | "30s" | "exhausted" | null,
        balance: recomputeUserBalanceTx(db, params.userId),
      };
    }

    if (params.event === "failed") {
      // 연결 실패 시 절대 차감하지 않음
      const settled = deductCallUsageTx(
        db,
        session,
        0,
        params.reason || "connection_failed",
        "failed"
      );
      const updated = mapCallSession(
        db.prepare("SELECT * FROM call_sessions WHERE id = ?").get(session.id) as Record<
          string,
          unknown
        >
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

    // 서버 기준 경과 시간 측정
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
      db.prepare(
        `UPDATE call_sessions
         SET last_heartbeat_at = ?, server_measured_seconds = ?, updated_at = ?
         WHERE id = ?`
      ).run(nowIso, serverMeasured, nowIso, session.id);

      let warning: "60s" | "30s" | "exhausted" | null = null;
      if (remaining <= 0) {
        warning = "exhausted";
      } else if (remaining <= 30) {
        warning = "30s";
      } else if (remaining <= 60) {
        warning = "60s";
      }

      const updated = mapCallSession(
        db.prepare("SELECT * FROM call_sessions WHERE id = ?").get(session.id) as Record<
          string,
          unknown
        >
      );

      return {
        ok: true,
        alreadySettled: false,
        session: updated,
        remainingSeconds: remaining,
        warning,
        balance: recomputeUserBalanceTx(db, params.userId),
      };
    }

    // params.event === "end"
    // 실제 산타와 대화가 시작되지 않았으면 0초 차감!
    const billable = session.conversationStartedAt
      ? Math.max(1, Math.min(serverMeasured, session.allowedSecondsAtStart))
      : 0;

    const settled = deductCallUsageTx(
      db,
      session,
      billable,
      params.reason || (billable === 0 ? "ended_before_conversation" : "normal_end"),
      "ended"
    );

    const updated = mapCallSession(
      db.prepare("SELECT * FROM call_sessions WHERE id = ?").get(session.id) as Record<
        string,
        unknown
      >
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

// =========================================================================
// 관리자 기능 및 감사 로그
// =========================================================================
export function writeAdminAuditLog(
  db: DatabaseSync,
  params: {
    actorId: string;
    action: string;
    targetType: string;
    targetId: string;
    before?: unknown;
    after?: unknown;
  }
) {
  db.prepare(
    `INSERT INTO admin_audit_logs (id, actor_id, action, target_type, target_id, before_json, after_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    generateId("aud"),
    params.actorId,
    params.action,
    params.targetType,
    params.targetId,
    params.before !== undefined ? JSON.stringify(params.before) : null,
    params.after !== undefined ? JSON.stringify(params.after) : null,
    new Date().toISOString()
  );
}

export function adminSaveProduct(params: {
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
}): Product {
  return runInTransaction((db) => {
    const now = new Date().toISOString();
    const existing = params.id
      ? (db.prepare("SELECT * FROM products WHERE id = ?").get(params.id) as
          | Record<string, unknown>
          | undefined)
      : undefined;

    if (existing) {
      const before = mapProduct(existing);
      db.prepare(
        `UPDATE products SET
           code = ?, name = ?, subtitle = ?, description = ?, product_type = ?,
           price_amount = ?, currency = ?, price_status = ?, grant_seconds = ?,
           grant_call_count = ?, validity_days = ?, billing_cycle = ?, season_end_at = ?,
           premium_content = ?, features_json = ?, terms_summary = ?, is_active = ?,
           sort_order = ?, updated_at = ?
         WHERE id = ?`
      ).run(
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
        params.premiumContent !== undefined ? (params.premiumContent ? 1 : 0) : before.premiumContent ? 1 : 0,
        JSON.stringify(params.features ?? before.features),
        (params.termsSummary ?? before.termsSummary).trim(),
        params.isActive !== undefined ? (params.isActive ? 1 : 0) : before.isActive ? 1 : 0,
        params.sortOrder ?? before.sortOrder,
        now,
        before.id
      );

      const after = mapProduct(
        db.prepare("SELECT * FROM products WHERE id = ?").get(before.id) as Record<
          string,
          unknown
        >
      );
      writeAdminAuditLog(db, {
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
    db.prepare(
      `INSERT INTO products (
         id, code, name, subtitle, description, product_type,
         price_amount, currency, price_status, grant_seconds, grant_call_count,
         validity_days, billing_cycle, season_end_at, premium_content,
         features_json, terms_summary, is_active, sort_order, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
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
      params.premiumContent ? 1 : 0,
      JSON.stringify(params.features || []),
      (params.termsSummary || "").trim(),
      params.isActive === false ? 0 : 1,
      params.sortOrder ?? 100,
      now,
      now
    );

    const created = mapProduct(
      db.prepare("SELECT * FROM products WHERE id = ?").get(newId) as Record<
        string,
        unknown
      >
    );
    writeAdminAuditLog(db, {
      actorId: params.actorId,
      action: "product.create",
      targetType: "product",
      targetId: newId,
      after: created,
    });
    return created;
  });
}

export function getAdminOverview(dataFilter: "all" | "live" | "test" = "all") {
  const db = getDb();
  const isTestClause =
    dataFilter === "live"
      ? "WHERE is_test = 0"
      : dataFilter === "test"
      ? "WHERE is_test = 1"
      : "";
  const isTestAnd =
    dataFilter === "live"
      ? "AND s.is_test = 0"
      : dataFilter === "test"
      ? "AND s.is_test = 1"
      : "";

  const products = listProducts(true);

  const users = db
    .prepare(
      `SELECT u.id, u.display_name, u.platform, u.country, u.created_at,
              COALESCE(b.available_seconds, 0) AS available_seconds,
              COALESCE(b.available_calls, 0) AS available_calls,
              COALESCE(b.has_premium_content, 0) AS has_premium_content,
              b.active_season_pass_until
       FROM users u
       LEFT JOIN usage_balances b ON b.user_id = u.id
       ORDER BY u.created_at DESC LIMIT 100`
    )
    .all() as Record<string, unknown>[];

  const orders = (
    db
      .prepare(`SELECT * FROM orders ${isTestClause} ORDER BY created_at DESC LIMIT 100`)
      .all() as Record<string, unknown>[]
  ).map(mapOrder);

  const refunds = (
    db
      .prepare(`SELECT * FROM refunds ${isTestClause} ORDER BY created_at DESC LIMIT 100`)
      .all() as Record<string, unknown>[]
  ).map(mapRefund);

  const subscriptions = (
    db
      .prepare(
        `SELECT s.*, p.name AS product_name
         FROM subscriptions s
         LEFT JOIN products p ON p.id = s.product_id
         WHERE 1=1 ${isTestAnd}
         ORDER BY s.created_at DESC LIMIT 100`
      )
      .all() as Record<string, unknown>[]
  ).map(mapSubscription);

  const callSessions = (
    db
      .prepare(`SELECT * FROM call_sessions ${isTestClause} ORDER BY created_at DESC LIMIT 100`)
      .all() as Record<string, unknown>[]
  ).map(mapCallSession);

  const auditLogs = (
    db
      .prepare("SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT 100")
      .all() as Record<string, unknown>[]
  ).map(
    (r): AdminAuditLog => ({
      id: String(r.id),
      actorId: String(r.actor_id),
      action: String(r.action),
      targetType: String(r.target_type),
      targetId: String(r.target_id),
      beforeJson: r.before_json ? String(r.before_json) : null,
      afterJson: r.after_json ? String(r.after_json) : null,
      createdAt: String(r.created_at),
    })
  );

  const totalRevenueKrw = orders
    .filter((o) => o.status === "paid")
    .reduce((acc, o) => acc + o.amount, 0);
  const totalRefundedKrw = refunds
    .filter((r) => r.status === "completed")
    .reduce((acc, r) => acc + r.amount, 0);
  const totalCallSeconds = callSessions.reduce((acc, c) => acc + c.billedSeconds, 0);
  const totalApiCostKrw = callSessions.reduce((acc, c) => acc + c.estimatedApiCostKrw, 0);

  return {
    filter: dataFilter,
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
      displayName: String(u.display_name),
      platform: String(u.platform),
      country: String(u.country),
      availableSeconds: Number(u.available_seconds || 0),
      availableCalls: Number(u.available_calls || 0),
      hasPremiumContent: Boolean(u.has_premium_content),
      activeSeasonPassUntil: u.active_season_pass_until
        ? String(u.active_season_pass_until)
        : null,
      createdAt: String(u.created_at),
    })),
    orders,
    refunds,
    subscriptions,
    callSessions,
    auditLogs,
  };
}
