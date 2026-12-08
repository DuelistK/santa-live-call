// 서버 측 서명된 사용자 세션 쿠키, 관리자 인증, 보호자 확인 토큰 및 민감정보 로그 마스킹
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb, generateId } from "@/lib/db";
import { ClientPlatform } from "@/types/commerce";

const USER_COOKIE_NAME = "santa_uid_session";
const ADMIN_COOKIE_NAME = "santa_admin_session";

function getSigningSecret(): string {
  const envSecret =
    process.env.SANTA_SESSION_SECRET ||
    process.env.LIVEKIT_API_SECRET ||
    "santa-local-dev-session-secret-change-in-prod";
  return envSecret;
}

function signToken(payload: string): string {
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

function verifyToken(token: string | undefined): string | null {
  if (!token) return null;
  const idx = token.lastIndexOf(".");
  if (idx <= 0) return null;
  const payload = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  return payload;
}

export interface SessionUser {
  id: string;
  displayName: string;
  role: "user" | "admin";
  platform: ClientPlatform;
  country: string;
  isNewCookie: boolean;
}

function detectPlatform(req: NextRequest): ClientPlatform {
  const explicit = req.headers.get("x-santa-platform")?.toLowerCase();
  if (explicit === "ios" || explicit === "android" || explicit === "web") {
    return explicit;
  }
  const ua = req.headers.get("user-agent") || "";
  if (ua.includes("SantaNativeiOS")) return "ios";
  if (ua.includes("SantaNativeAndroid")) return "android";
  return "web";
}

function detectCountry(req: NextRequest): string {
  const country =
    req.headers.get("x-santa-country") ||
    req.headers.get("x-vercel-ip-country") ||
    "KR";
  return country.toUpperCase().slice(0, 2);
}

/**
 * 요청 쿠키(또는 테스트 헤더 x-santa-test-user-id - 비프로덕션 전용)에서
 * 서버 검증된 사용자를 로드하거나 신규 생성합니다.
 */
export function getOrCreateSessionUser(req: NextRequest): SessionUser {
  const db = getDb();
  const platform = detectPlatform(req);
  const country = detectCountry(req);

  let userId: string | null = null;
  let isNewCookie = false;

  // 자동화 테스트 편의를 위해 개발/테스트 환경에서만 테스트 헤더 허용
  if (process.env.NODE_ENV !== "production") {
    const testUser = req.headers.get("x-santa-test-user-id")?.trim();
    if (testUser && /^[a-zA-Z0-9_-]{4,64}$/.test(testUser)) {
      userId = testUser;
    }
  }

  if (!userId) {
    const rawCookie = req.cookies.get(USER_COOKIE_NAME)?.value;
    userId = verifyToken(rawCookie);
  }

  if (!userId) {
    userId = generateId("usr");
    isNewCookie = true;
  }

  const now = new Date().toISOString();
  const existing = db
    .prepare("SELECT id, display_name, role, platform, country FROM users WHERE id = ?")
    .get(userId) as
    | {
        id: string;
        display_name: string;
        role: "user" | "admin";
        platform: ClientPlatform;
        country: string;
      }
    | undefined;

  if (!existing) {
    db.prepare(
      `INSERT INTO users (id, display_name, role, platform, country, created_at, updated_at)
       VALUES (?, '보호자', 'user', ?, ?, ?, ?)`
    ).run(userId, platform, country, now, now);

    // 신규 사용자에게 웰컴 체험 시간 부여 (환경변수 WELCOME_TRIAL_SECONDS, 기본 180초 = 3분)
    const trialSeconds = Math.max(
      0,
      parseInt(process.env.WELCOME_TRIAL_SECONDS || "180", 10) || 0
    );

    db.prepare(
      `INSERT OR IGNORE INTO usage_balances (
        user_id, available_seconds, available_calls, has_premium_content, active_season_pass_until, updated_at
      ) VALUES (?, ?, 0, 0, NULL, ?)`
    ).run(userId, trialSeconds, now);

    if (trialSeconds > 0) {
      const entId = generateId("ent");
      db.prepare(
        `INSERT INTO entitlements (
          id, user_id, source_type, source_id, product_id, entitlement_type,
          status, granted_seconds, remaining_seconds, granted_calls, remaining_calls,
          starts_at, expires_at, is_test, created_at, updated_at
        ) VALUES (?, ?, 'welcome_trial', ?, NULL, 'call_time', 'active', ?, ?, 0, 0, ?, NULL, ?, ?, ?)`
      ).run(
        entId,
        userId,
        `welcome:${userId}`,
        trialSeconds,
        trialSeconds,
        now,
        process.env.NODE_ENV === "production" ? 0 : 1,
        now,
        now
      );

      db.prepare(
        `INSERT OR IGNORE INTO usage_ledger (
          id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
          reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
        ) VALUES (?, ?, ?, 0, ?, 0, 'welcome_grant', 'user', ?, ?, '신규 가입 무료 체험 시간 지급', ?, ?)`
      ).run(
        generateId("ldg"),
        userId,
        trialSeconds,
        trialSeconds,
        userId,
        `welcome:${userId}`,
        process.env.NODE_ENV === "production" ? 0 : 1,
        now
      );
    }

    return {
      id: userId,
      displayName: "보호자",
      role: "user",
      platform,
      country,
      isNewCookie,
    };
  }

  return {
    id: existing.id,
    displayName: existing.display_name,
    role: existing.role,
    platform,
    country,
    isNewCookie,
  };
}

export function attachSessionCookie(res: NextResponse, user: SessionUser): NextResponse {
  if (user.isNewCookie) {
    res.cookies.set(USER_COOKIE_NAME, signToken(user.id), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 180,
    });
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
  // 개발/테스트 환경 전용 기본 키 (프로덕션에서는 절대 허용하지 않음)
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
  if (headerKey && headerKey.length === expected.length) {
    const a = Buffer.from(headerKey);
    const b = Buffer.from(expected);
    if (crypto.timingSafeEqual(a, b)) {
      return { ok: true, actorId: "admin_key_header" };
    }
  }

  const cookieVal = req.cookies.get(ADMIN_COOKIE_NAME)?.value;
  const verified = verifyToken(cookieVal);
  if (verified && verified.startsWith("admin:")) {
    return { ok: true, actorId: verified };
  }

  return { ok: false, actorId: "" };
}

export function setAdminCookie(res: NextResponse, actorId = "admin:console"): NextResponse {
  res.cookies.set(ADMIN_COOKIE_NAME, signToken(actorId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 8,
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
]);

export function sanitizeForStorageOrLog(
  input: Record<string, unknown> | null | undefined
): Record<string, unknown> {
  if (!input || typeof input !== "object") return {};
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    const lower = k.toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (FORBIDDEN_SENSITIVE_KEYS.has(lower)) {
      continue; // 카드번호/CVC/시크릿은 아예 저장·로그에서 제거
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
