// 서버 측 서명된 사용자 세션 쿠키(HMAC-SHA256), 관리자 인증, 민감정보 로그 마스킹 (PostgreSQL 비동기 버전)
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { seasonalCouponName } from "@/lib/coupons";
import { DbClient, generateId, getDb, runInTransaction } from "@/lib/db";
import { ClientPlatform } from "@/types/commerce";

const USER_COOKIE_NAME = "santa_uid_session";
const ADMIN_COOKIE_NAME = "santa_admin_session";
const ADMIN_SESSION_TTL_SEC = 60 * 60 * 8;

function getBaseSigningSecret(): string {
  const configured = process.env.SANTA_SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("SANTA_SESSION_SECRET_REQUIRED_IN_PRODUCTION");
  }
  return (
    process.env.LIVEKIT_API_SECRET?.trim() ||
    "santa-local-dev-session-secret-change-in-prod"
  );
}

/** 사용자·관리자 쿠키 서명 키를 용도별로 분리한다 */
function deriveKey(purpose: "user" | "admin"): Buffer {
  const base = getBaseSigningSecret();
  if (purpose === "user") {
    // 기존 발급된 사용자 쿠키(santa_uid_session)와 호환 유지
    return Buffer.from(base);
  }
  return crypto.createHmac("sha256", base).update("santa-admin-session-v2").digest();
}

function signToken(payload: string, purpose: "user" | "admin" = "user"): string {
  const sig = crypto
    .createHmac("sha256", deriveKey(purpose))
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

function verifyToken(token: string | undefined, purpose: "user" | "admin" = "user"): string | null {
  if (!token) return null;
  const idx = token.lastIndexOf(".");
  if (idx <= 0) return null;
  const payload = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = crypto
    .createHmac("sha256", deriveKey(purpose))
    .update(payload)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  return payload;
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export interface SessionUser {
  id: string;
  displayName: string;
  role: "user" | "admin";
  platform: ClientPlatform;
  country: string;
  isNewCookie: boolean;
  /** Supabase Auth 계정과 연결된 회원인지 (결제는 회원만 가능) */
  isMember: boolean;
  email: string | null;
}

function detectPlatform(req: NextRequest): ClientPlatform {
  // 운영 환경에서는 클라이언트가 임의 헤더로 결제 플랫폼 정책을 우회하지 못하게 막는다
  if (process.env.NODE_ENV !== "production") {
    const explicit = req.headers.get("x-santa-platform")?.toLowerCase();
    if (explicit === "ios" || explicit === "android" || explicit === "web") {
      return explicit;
    }
  }
  const ua = req.headers.get("user-agent") || "";
  if (ua.includes("SantaNativeiOS")) return "ios";
  if (ua.includes("SantaNativeAndroid")) return "android";
  return "web";
}

function detectCountry(req: NextRequest): string {
  const devOverride =
    process.env.NODE_ENV !== "production" ? req.headers.get("x-santa-country") : null;
  const country = devOverride || req.headers.get("x-vercel-ip-country") || "KR";
  return country.toUpperCase().slice(0, 2);
}

/**
 * 요청 쿠키(또는 개발/테스트 전용 헤더 x-santa-test-user-id)에서 서명이 검증된 사용자 ID만 읽습니다.
 * 사용자를 새로 만들지 않습니다.
 */
export function readSessionUserId(req: NextRequest): string | null {
  // 자동화 테스트 편의를 위해 비프로덕션 환경에서만 테스트 헤더 허용
  if (process.env.NODE_ENV !== "production") {
    const testUser = req.headers.get("x-santa-test-user-id")?.trim();
    if (testUser && /^[a-zA-Z0-9_-]{4,64}$/.test(testUser)) {
      return testUser;
    }
  }
  return verifyToken(req.cookies.get(USER_COOKIE_NAME)?.value);
}

/**
 * 요청 쿠키(또는 개발/테스트 전용 헤더 x-santa-test-user-id)의 사용자가 DB에 있으면 돌려주고, 없으면 null.
 * 사용자를 새로 만들지 않으므로 로그인 상태·상품 목록 같은 단순 조회에 씁니다 (방문만으로 사용자가 쌓이지 않게).
 */
export async function getExistingSessionUser(req: NextRequest): Promise<SessionUser | null> {
  const userId = readSessionUserId(req);
  if (!userId) return null;
  const db = await getDb();
  const existing = await db.queryOne<{
    id: string;
    display_name: string;
    role: "user" | "admin";
    auth_user_id: string | null;
    email: string | null;
  }>("SELECT id, display_name, role, auth_user_id, email FROM users WHERE id = $1", [userId]);
  if (!existing) return null;
  return {
    id: existing.id,
    displayName: existing.display_name,
    role: existing.role,
    platform: detectPlatform(req),
    country: detectCountry(req),
    isNewCookie: false,
    isMember: Boolean(existing.auth_user_id),
    email: existing.email,
  };
}

/**
 * 요청 쿠키(또는 개발/테스트 전용 헤더 x-santa-test-user-id)에서
 * 서버 검증된 사용자를 비동기로 로드하거나 원자적으로 신규 생성합니다.
 * 비로그인 사용자에게는 체험 시간을 주지 않습니다. 체험 시간을 켜 두면 첫 로그인 때 계정당 한 번 지급합니다 (linkAuthIdentity).
 */
export async function getOrCreateSessionUser(req: NextRequest): Promise<SessionUser> {
  const existing = await getExistingSessionUser(req);
  if (existing) return existing;

  const platform = detectPlatform(req);
  const country = detectCountry(req);
  const cookieUserId = readSessionUserId(req);
  const targetUserId = cookieUserId || generateId("usr");

  await runInTransaction((tx) => insertUserTx(tx, targetUserId, platform, country, null));

  return {
    id: targetUserId,
    displayName: "보호자",
    role: "user",
    platform,
    country,
    isNewCookie: !cookieUserId,
    isMember: false,
    email: null,
  };
}

interface AuthIdentity {
  authUserId: string;
  email: string | null;
  provider: string;
}

// 동시 첫 요청 시에도 중복 생성이 발생하지 않도록 ON CONFLICT DO NOTHING 적용 (체험 시간은 여기서 주지 않음)
async function insertUserTx(
  tx: DbClient,
  targetUserId: string,
  platform: ClientPlatform,
  country: string,
  identity: AuthIdentity | null
): Promise<void> {
  const now = new Date().toISOString();
  await tx.execute(
    `INSERT INTO users (
       id, display_name, role, platform, country, email, auth_user_id, auth_provider, linked_at, created_at, updated_at
     )
     VALUES ($1, '보호자', 'user', $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (id) DO NOTHING`,
    [
      targetUserId,
      platform,
      country,
      identity?.email ?? null,
      identity?.authUserId ?? null,
      identity?.provider ?? null,
      identity ? now : null,
      now,
      now,
    ]
  );
  await tx.execute(
    `INSERT INTO usage_balances (
       user_id, available_seconds, available_calls, has_premium_content, active_season_pass_until, updated_at
     ) VALUES ($1, 0, 0, FALSE, NULL, $2)
     ON CONFLICT (user_id) DO NOTHING`,
    [targetUserId, now]
  );
}

/**
 * 무료 체험 시간을 계정당 한 번 지급합니다. 기본값은 0초(체험 없음)이고, WELCOME_TRIAL_SECONDS를 넣으면 켜집니다.
 * 멱등 키 welcome:<userId>가 이미 있으면
 * (예: 이 변경 전에 비로그인 방문으로 이미 받은 사용자) 다시 주지 않습니다.
 */
async function grantWelcomeTrialTx(tx: DbClient, userId: string): Promise<void> {
  const trialSeconds = Math.max(0, parseInt(process.env.WELCOME_TRIAL_SECONDS || "0", 10) || 0);
  if (trialSeconds <= 0) return;
  const now = new Date().toISOString();
  const isTest = process.env.NODE_ENV !== "production";

  const bal = await tx.queryOne<{ available_seconds: number; available_calls: number }>(
    "SELECT available_seconds, available_calls FROM usage_balances WHERE user_id = $1 FOR UPDATE",
    [userId]
  );
  const before = Number(bal?.available_seconds ?? 0);
  const calls = Number(bal?.available_calls ?? 0);

  const ledgerInsert = await tx.execute(
    `INSERT INTO usage_ledger (
       id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
       reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
     ) VALUES ($1, $2, $3, 0, $4, $5, 'welcome_grant', 'user', $6, $7, '첫 로그인 무료 체험 시간 지급', $8, $9)
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [generateId("ldg"), userId, trialSeconds, before + trialSeconds, calls, userId, `welcome:${userId}`, isTest, now]
  );
  if (ledgerInsert.rowCount === 0) return;

  await tx.execute(
    `INSERT INTO entitlements (
       id, user_id, source_type, source_id, product_id, entitlement_type,
       status, granted_seconds, remaining_seconds, granted_calls, remaining_calls,
       starts_at, expires_at, is_test, created_at, updated_at
     ) VALUES ($1, $2, 'welcome_trial', $3, NULL, 'call_time', 'active', $4, $5, 0, 0, $6, NULL, $7, $8, $9)`,
    [generateId("ent"), userId, `welcome:${userId}`, trialSeconds, trialSeconds, now, isTest, now, now]
  );
  await tx.execute(
    "UPDATE usage_balances SET available_seconds = available_seconds + $2, updated_at = $3 WHERE user_id = $1",
    [userId, trialSeconds, now]
  );
}

/**
 * 관리자 콘솔에서 '신규 가입 할인 쿠폰'을 켜 둔 경우, 최초 회원가입(계정 연결) 시 1회 자동 발급합니다.
 * 멱등 키 signup_coupon:<userId>로 중복 발급을 원천 차단하며, 017 마이그레이션 미적용 DB에서도 안전하게 건너뜁니다.
 */
async function grantSignupWelcomeCouponTx(tx: DbClient, userId: string): Promise<void> {
  try {
    const policy = await tx.queryOne<{
      id: string;
      enabled: boolean;
      coupon_name: string;
      discount_percent: number;
      valid_days: number;
    }>("SELECT id, enabled, coupon_name, discount_percent, valid_days FROM coupon_policies WHERE id = 'signup_welcome'");
    if (!policy || !policy.enabled) return;

    const discountPercent = Math.min(90, Math.max(1, Math.floor(Number(policy.discount_percent) || 10)));
    const validDays = Math.min(365, Math.max(1, Math.floor(Number(policy.valid_days) || 7)));
    const savedName = String(policy.coupon_name || "신규 가입 환영 할인 쿠폰").trim().slice(0, 60) || "신규 가입 환영 할인 쿠폰";

    const nowMs = Date.now();
    const couponName = seasonalCouponName(savedName, new Date(nowMs));
    const nowIso = new Date(nowMs).toISOString();
    const expiresAtIso = new Date(nowMs + validDays * 86_400_000).toISOString();

    await tx.execute(
      `INSERT INTO user_coupons (
         id, user_id, policy_id, source_type, idempotency_key, coupon_name, discount_percent,
         status, issued_at, expires_at, created_at, updated_at
       ) VALUES ($1, $2, $3, 'signup_welcome', $4, $5, $6, 'available', $7, $8, $9, $10)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        generateId("cpn"),
        userId,
        policy.id,
        `signup_coupon:${userId}`,
        couponName,
        discountPercent,
        nowIso,
        expiresAtIso,
        nowIso,
        nowIso,
      ]
    );
  } catch (err) {
    const code = (err as { code?: string })?.code;
    const msg = err instanceof Error ? err.message : "";
    if (code === "42P01" || msg.includes("coupon_policies") || msg.includes("user_coupons")) {
      return;
    }
    throw err;
  }
}

/**
 * Supabase Auth로 확인된 계정을 앱 사용자(users 행)와 연결하고, 세션 쿠키에 쓸 사용자 ID를 돌려줍니다.
 * 1) 이미 연결된 users 행이 있으면 그 사용자로 전환 (체험 시간은 이미 받았으므로 다시 주지 않음)
 * 2) 없고 현재 쿠키 사용자가 미연결이면 현재 사용자에 연결하고 체험 시간 지급 (계정당 1회)
 * 3) 현재 사용자가 이미 다른 계정과 연결돼 있거나 없으면 새 회원을 만들고 체험 시간 지급
 */
export async function linkAuthIdentity(params: {
  currentUserId: string | null;
  identity: AuthIdentity;
  platform: ClientPlatform;
  country: string;
}): Promise<{ userId: string; outcome: "existing" | "linked_current" | "created" }> {
  const { identity } = params;
  const email = identity.email?.trim().toLowerCase().slice(0, 320) || null;
  const normalized: AuthIdentity = { ...identity, email };

  const attempt = () =>
    runInTransaction(async (tx) => {
      const linked = await tx.queryOne<{ id: string }>(
        "SELECT id FROM users WHERE auth_user_id = $1",
        [identity.authUserId]
      );
      if (linked) {
        await tx.execute("UPDATE users SET email = COALESCE($2, email), updated_at = $3 WHERE id = $1", [
          linked.id,
          email,
          new Date().toISOString(),
        ]);
        return { userId: linked.id, outcome: "existing" as const };
      }

      if (params.currentUserId) {
        const current = await tx.queryOne<{ id: string; auth_user_id: string | null }>(
          "SELECT id, auth_user_id FROM users WHERE id = $1 FOR UPDATE",
          [params.currentUserId]
        );
        if (current && !current.auth_user_id) {
          const now = new Date().toISOString();
          await tx.execute(
            `UPDATE users
             SET auth_user_id = $2, auth_provider = $3, email = $4, linked_at = $5, updated_at = $5
             WHERE id = $1`,
            [current.id, identity.authUserId, identity.provider, email, now]
          );
          await grantWelcomeTrialTx(tx, current.id);
          await grantSignupWelcomeCouponTx(tx, current.id);
          return { userId: current.id, outcome: "linked_current" as const };
        }
      }

      const newUserId = generateId("usr");
      await insertUserTx(tx, newUserId, params.platform, params.country, normalized);
      await grantWelcomeTrialTx(tx, newUserId);
      await grantSignupWelcomeCouponTx(tx, newUserId);
      return { userId: newUserId, outcome: "created" as const };
    });

  try {
    return await attempt();
  } catch (err) {
    // 같은 계정의 동시 로그인으로 auth_user_id 유니크 인덱스가 충돌하면, 먼저 연결된 행을 다시 찾습니다.
    const db = await getDb();
    const linked = await db.queryOne<{ id: string }>(
      "SELECT id FROM users WHERE auth_user_id = $1",
      [identity.authUserId]
    );
    if (linked) return { userId: linked.id, outcome: "existing" };
    throw err;
  }
}

/** 로그인 요청의 기기 정보를 계정 연결에 넘기기 위한 헬퍼 */
export function detectClientContext(req: NextRequest): { platform: ClientPlatform; country: string } {
  return { platform: detectPlatform(req), country: detectCountry(req) };
}

/** 결제 관련 API에서 비회원이면 401 응답을, 회원이면 null을 돌려줍니다. (비인증 요청에 DB 사용자를 만들지 않음) */
export function requireMember(user: SessionUser | null): NextResponse | null {
  if (user?.isMember) return null;
  const res = NextResponse.json(
    { error: "결제는 로그인한 보호자 회원만 할 수 있어요.", code: "LOGIN_REQUIRED" },
    { status: 401 }
  );
  return user ? attachSessionCookie(res, user) : res;
}

export function setUserSessionCookie(res: NextResponse, userId: string): NextResponse {
  res.cookies.set(USER_COOKIE_NAME, signToken(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  });
  return res;
}

export function clearUserSessionCookie(res: NextResponse): NextResponse {
  res.cookies.set(USER_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}

export function attachSessionCookie(res: NextResponse, user: SessionUser): NextResponse {
  if (user.isNewCookie) {
    setUserSessionCookie(res, user.id);
  }
  return res;
}

// =========================================================================
// 관리자 인증 (프로덕션에서는 반드시 ADMIN_ACCESS_KEY 환경변수 필수)
// =========================================================================
export function getExpectedAdminKey(): string | null {
  const configured = process.env.ADMIN_ACCESS_KEY?.trim();
  if (configured && configured.length >= 8) {
    return configured;
  }
  if (process.env.NODE_ENV !== "production") {
    return "santa-admin-dev-2026";
  }
  return null;
}

export function verifyAdminRequest(req: NextRequest): { ok: boolean; actorId: string } {
  const expected = getExpectedAdminKey();
  if (!expected) {
    return { ok: false, actorId: "" };
  }

  const headerKey = req.headers.get("x-admin-key")?.trim();
  if (headerKey && timingSafeStringEqual(headerKey, expected)) {
    return { ok: true, actorId: "admin_key_header" };
  }

  const cookieVal = req.cookies.get(ADMIN_COOKIE_NAME)?.value;
  const verified = verifyToken(cookieVal, "admin");
  if (verified && verified.startsWith("admin:")) {
    // 서버 측 만료 시각(exp) 검증: 유출된 쿠키가 영구 유효하지 않도록 제한
    const expSep = verified.lastIndexOf("|exp=");
    if (expSep > 0) {
      const actorId = verified.slice(0, expSep);
      const expSec = Number(verified.slice(expSep + 5));
      if (Number.isFinite(expSec) && expSec > Math.floor(Date.now() / 1000)) {
        return { ok: true, actorId };
      }
    }
  }

  return { ok: false, actorId: "" };
}

export function setAdminCookie(res: NextResponse, actorId = "admin:console"): NextResponse {
  const expSec = Math.floor(Date.now() / 1000) + ADMIN_SESSION_TTL_SEC;
  res.cookies.set(ADMIN_COOKIE_NAME, signToken(`${actorId}|exp=${expSec}`, "admin"), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_SESSION_TTL_SEC,
  });
  return res;
}

export function clearAdminCookie(res: NextResponse): NextResponse {
  res.cookies.set(ADMIN_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}

// =========================================================================
// 개인정보 및 결제정보 로그 노출 차단 필터 (카드번호·CVC·비밀키 절대 마스킹)
// =========================================================================
const FORBIDDEN_SENSITIVE_KEYS = new Set([
  "cardnumber",
  "card_number",
  "pan",
  "cvc",
  "cvv",
  "securitycode",
  "password",
  "pin",
  "secret",
  "apikey",
  "api_key",
  "authorization",
  "billingkey",
  "billing_key",
  "databaseurl",
  "database_url",
]);

export function sanitizeForStorageOrLog(
  input: Record<string, unknown> | null | undefined
): Record<string, unknown> {
  if (!input || typeof input !== "object") return {};
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    const lower = k.toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (FORBIDDEN_SENSITIVE_KEYS.has(lower)) {
      continue;
    }
    if (v && typeof v === "object" && !Array.isArray(v)) {
      result[k] = sanitizeForStorageOrLog(v as Record<string, unknown>);
    } else if (typeof v === "string" && /\b\d{13,19}\b/.test(v)) {
      result[k] = "[REDACTED_NUMBER]";
    } else {
      result[k] = v;
    }
  }
  return result;
}
