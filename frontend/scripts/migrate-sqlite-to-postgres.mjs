// 기존 SQLite(santa-commerce.db) -> Supabase PostgreSQL(또는 검증용 PGlite) 무손실 데이터 이전 및 정합성 검증 CLI
// Usage:
//   DIRECT_URL="postgresql://..." node frontend/scripts/migrate-sqlite-to-postgres.mjs --sqlite frontend/data/santa-commerce.db
//   node frontend/scripts/migrate-sqlite-to-postgres.mjs --sqlite /tmp/old.db --pglite-dir /tmp/new-pg
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import postgres from "postgres";

function getArg(flag, fallback = "") {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

const sqlitePath = path.resolve(
  getArg("--sqlite", process.env.SANTA_SQLITE_SOURCE || "frontend/data/santa-commerce.db")
);
const pgliteDir = getArg("--pglite-dir", "");
const directUrl = (process.env.DIRECT_URL || process.env.DATABASE_URL || "").trim();

if (!fs.existsSync(sqlitePath)) {
  console.error(`[migrate-sqlite] SQLite source file not found: ${sqlitePath}`);
  process.exit(1);
}

const usePglite = Boolean(pgliteDir);
if (!usePglite && (!directUrl || directUrl.startsWith("your_") || directUrl.includes("[YOUR-PASSWORD]"))) {
  console.error(
    "[migrate-sqlite] ERROR: DIRECT_URL 또는 DATABASE_URL(또는 테스트용 --pglite-dir)을 지정하세요."
  );
  process.exit(1);
}

const migrationsDir = fs.existsSync(path.join(process.cwd(), "db", "migrations", "postgres"))
  ? path.join(process.cwd(), "db", "migrations", "postgres")
  : path.join(process.cwd(), "frontend", "db", "migrations", "postgres");

const migrationFiles = fs
  .readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort();

const sqliteDb = new DatabaseSync(sqlitePath, { readOnly: true });

function readSqliteTable(tableName) {
  const exists = sqliteDb
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
    .get(tableName);
  if (!exists) return [];
  return sqliteDb.prepare(`SELECT * FROM ${tableName}`).all();
}

async function createTarget() {
  if (usePglite) {
    const { PGlite } = await import("@electric-sql/pglite");
    fs.mkdirSync(path.resolve(pgliteDir), { recursive: true });
    const pg = new PGlite(path.resolve(pgliteDir));
    await pg.waitReady;
    return {
      exec: (sqlText) => pg.exec(sqlText),
      query: async (sqlText, params = []) => (await pg.query(sqlText, params)).rows,
      close: () => pg.close(),
    };
  }
  const isLocal = directUrl.includes("localhost") || directUrl.includes("127.0.0.1");
  const sql = postgres(directUrl, {
    prepare: false,
    max: 1,
    ssl: isLocal ? false : "require",
    connect_timeout: 15,
  });
  return {
    exec: (sqlText) => sql.unsafe(sqlText),
    query: async (sqlText, params = []) => Array.from(await sql.unsafe(sqlText, params)),
    close: () => sql.end({ timeout: 3 }),
  };
}

const boolVal = (v) => Boolean(Number(v));
const jsonVal = (v, fallback) => {
  if (v === null || v === undefined || v === "") return fallback;
  if (typeof v === "string") {
    try {
      JSON.parse(v);
      return v;
    } catch {
      return fallback;
    }
  }
  return JSON.stringify(v);
};

const target = await createTarget();

try {
  // 1. PostgreSQL 마이그레이션 먼저 적용
  for (const file of migrationFiles) {
    const content = fs.readFileSync(path.join(migrationsDir, file), "utf-8");
    await target.exec(content);
    await target.query(
      "INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING",
      [file]
    );
  }

  // 2. FK 순서대로 14개 테이블 멱등 이전
  const users = readSqliteTable("users");
  for (const r of users) {
    await target.query(
      `INSERT INTO users (id, display_name, email, role, platform, country, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING`,
      [r.id, r.display_name, r.email ?? null, r.role, r.platform, r.country, r.created_at, r.updated_at]
    );
  }

  const products = readSqliteTable("products");
  for (const r of products) {
    await target.query(
      `INSERT INTO products (
         id, code, name, subtitle, description, product_type, price_amount, currency, price_status,
         grant_seconds, grant_call_count, validity_days, billing_cycle, season_end_at, premium_content,
         features_json, terms_summary, is_active, sort_order, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,$19,$20,$21)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name, price_amount = EXCLUDED.price_amount, price_status = EXCLUDED.price_status,
         grant_seconds = EXCLUDED.grant_seconds, is_active = EXCLUDED.is_active, updated_at = EXCLUDED.updated_at`,
      [
        r.id, r.code, r.name, r.subtitle, r.description, r.product_type, r.price_amount, r.currency,
        r.price_status, r.grant_seconds, r.grant_call_count, r.validity_days ?? null, r.billing_cycle,
        r.season_end_at ?? null, boolVal(r.premium_content), jsonVal(r.features_json, "[]"),
        r.terms_summary, boolVal(r.is_active), r.sort_order, r.created_at, r.updated_at,
      ]
    );
  }

  const orders = readSqliteTable("orders");
  for (const r of orders) {
    await target.query(
      `INSERT INTO orders (
         id, order_no, user_id, product_id, product_snapshot_json, amount, currency,
         provider, status, is_test, guardian_verified_at, idempotency_key, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (id) DO NOTHING`,
      [
        r.id, r.order_no, r.user_id, r.product_id, jsonVal(r.product_snapshot_json, "{}"),
        r.amount, r.currency, r.provider, r.status, boolVal(r.is_test),
        r.guardian_verified_at ?? null, r.idempotency_key ?? null, r.created_at, r.updated_at,
      ]
    );
  }

  const payments = readSqliteTable("payments");
  for (const r of payments) {
    await target.query(
      `INSERT INTO payments (
         id, order_id, user_id, provider, provider_tx_id, amount, currency, status,
         method, safe_metadata_json, is_test, approved_at, failed_reason, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14,$15) ON CONFLICT (id) DO NOTHING`,
      [
        r.id, r.order_id, r.user_id, r.provider, r.provider_tx_id ?? null, r.amount, r.currency,
        r.status, r.method, jsonVal(r.safe_metadata_json, "{}"), boolVal(r.is_test),
        r.approved_at ?? null, r.failed_reason ?? null, r.created_at, r.updated_at,
      ]
    );
  }

  const subscriptions = readSqliteTable("subscriptions");
  for (const r of subscriptions) {
    await target.query(
      `INSERT INTO subscriptions (
         id, user_id, product_id, provider, provider_sub_id, billing_cycle, status, auto_renew,
         current_period_start, current_period_end, next_billing_at, cancelled_at, cancel_reason,
         is_test, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT (id) DO NOTHING`,
      [
        r.id, r.user_id, r.product_id, r.provider, r.provider_sub_id ?? null, r.billing_cycle,
        r.status, boolVal(r.auto_renew), r.current_period_start, r.current_period_end,
        r.next_billing_at ?? null, r.cancelled_at ?? null, r.cancel_reason ?? null,
        boolVal(r.is_test), r.created_at, r.updated_at,
      ]
    );
  }

  const entitlements = readSqliteTable("entitlements");
  for (const r of entitlements) {
    await target.query(
      `INSERT INTO entitlements (
         id, user_id, source_type, source_id, product_id, entitlement_type, status,
         granted_seconds, remaining_seconds, granted_calls, remaining_calls,
         starts_at, expires_at, is_test, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT (id) DO NOTHING`,
      [
        r.id, r.user_id, r.source_type, r.source_id, r.product_id ?? null, r.entitlement_type,
        r.status, r.granted_seconds, r.remaining_seconds, r.granted_calls, r.remaining_calls,
        r.starts_at, r.expires_at ?? null, boolVal(r.is_test), r.created_at, r.updated_at,
      ]
    );
  }

  const balances = readSqliteTable("usage_balances");
  for (const r of balances) {
    await target.query(
      `INSERT INTO usage_balances (
         user_id, available_seconds, available_calls, has_premium_content, active_season_pass_until, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (user_id) DO UPDATE SET
         available_seconds = EXCLUDED.available_seconds,
         available_calls = EXCLUDED.available_calls,
         has_premium_content = EXCLUDED.has_premium_content,
         active_season_pass_until = EXCLUDED.active_season_pass_until,
         updated_at = EXCLUDED.updated_at`,
      [
        r.user_id, r.available_seconds, r.available_calls, boolVal(r.has_premium_content),
        r.active_season_pass_until ?? null, r.updated_at,
      ]
    );
  }

  const ledger = readSqliteTable("usage_ledger");
  for (const r of ledger) {
    await target.query(
      `INSERT INTO usage_ledger (
         id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
         reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (id) DO NOTHING`,
      [
        r.id, r.user_id, r.delta_seconds, r.delta_calls, r.balance_after_seconds, r.balance_after_calls,
        r.reason, r.reference_type, r.reference_id, r.idempotency_key, r.note, boolVal(r.is_test), r.created_at,
      ]
    );
  }

  const calls = readSqliteTable("call_sessions");
  for (const r of calls) {
    await target.query(
      `INSERT INTO call_sessions (
         id, user_id, child_profile_id, room_name, avatar_provider, status, allowed_seconds_at_start,
         started_at, conversation_started_at, last_heartbeat_at, ended_at, server_measured_seconds,
         billed_seconds, billed_calls, estimated_api_cost_krw, deducted_at, end_reason, is_test, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) ON CONFLICT (id) DO NOTHING`,
      [
        r.id, r.user_id, r.child_profile_id || "default", r.room_name, r.avatar_provider, r.status,
        r.allowed_seconds_at_start, r.started_at ?? null, r.conversation_started_at ?? null,
        r.last_heartbeat_at ?? null, r.ended_at ?? null, r.server_measured_seconds,
        r.billed_seconds, r.billed_calls, r.estimated_api_cost_krw, r.deducted_at ?? null,
        r.end_reason ?? null, boolVal(r.is_test), r.created_at, r.updated_at,
      ]
    );
  }

  const refunds = readSqliteTable("refunds");
  for (const r of refunds) {
    await target.query(
      `INSERT INTO refunds (
         id, order_id, payment_id, user_id, amount, currency, reason, status,
         revoked_seconds, revoked_calls, provider_refund_id, is_test, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (id) DO NOTHING`,
      [
        r.id, r.order_id, r.payment_id ?? null, r.user_id, r.amount, r.currency, r.reason,
        r.status, r.revoked_seconds, r.revoked_calls, r.provider_refund_id ?? null,
        boolVal(r.is_test), r.created_at, r.updated_at,
      ]
    );
  }

  const events = readSqliteTable("payment_events");
  for (const r of events) {
    await target.query(
      `INSERT INTO payment_events (id, provider, event_id, event_type, order_id, payload_json, status, processed_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9) ON CONFLICT (id) DO NOTHING`,
      [
        r.id, r.provider, r.event_id, r.event_type, r.order_id ?? null,
        jsonVal(r.payload_json, "{}"), r.status, r.processed_at ?? null, r.created_at,
      ]
    );
  }

  const audits = readSqliteTable("admin_audit_logs");
  for (const r of audits) {
    await target.query(
      `INSERT INTO admin_audit_logs (id, actor_id, action, target_type, target_id, before_json, after_json, created_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8) ON CONFLICT (id) DO NOTHING`,
      [
        r.id, r.actor_id, r.action, r.target_type, r.target_id,
        r.before_json ? jsonVal(r.before_json, "null") : null,
        r.after_json ? jsonVal(r.after_json, "null") : null,
        r.created_at,
      ]
    );
  }

  const letters = readSqliteTable("santa_letters");
  for (const r of letters) {
    await target.query(
      `INSERT INTO santa_letters (id, user_id, child_profile_id, child_name, child_age, child_message, santa_reply, theme, is_premium_theme, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
      [
        r.id, r.user_id, r.child_profile_id || "default", r.child_name, r.child_age,
        r.child_message, r.santa_reply, r.theme, boolVal(r.is_premium_theme), r.created_at,
      ]
    );
  }

  const advents = readSqliteTable("advent_claims");
  for (const r of advents) {
    await target.query(
      `INSERT INTO advent_claims (user_id, child_profile_id, day_number, claimed_at)
       VALUES ($1,$2,$3,$4) ON CONFLICT (user_id, child_profile_id, day_number) DO NOTHING`,
      [r.user_id, r.child_profile_id || "default", r.day_number, r.claimed_at]
    );
  }

  // 3. 정합성 검증 (행 수 & 잔여 통화 시간 합계 대조)
  const tablesToCheck = [
    ["users", users.length],
    ["orders", orders.length],
    ["payments", payments.length],
    ["subscriptions", subscriptions.length],
    ["entitlements", entitlements.length],
    ["usage_balances", balances.length],
    ["usage_ledger", ledger.length],
    ["call_sessions", calls.length],
    ["refunds", refunds.length],
    ["payment_events", events.length],
    ["admin_audit_logs", audits.length],
    ["santa_letters", letters.length],
    ["advent_claims", advents.length],
  ];

  const report = {};
  for (const [tbl, srcCount] of tablesToCheck) {
    const [{ cnt }] = await target.query(`SELECT COUNT(*)::int AS cnt FROM ${tbl}`);
    report[tbl] = { source: srcCount, target: Number(cnt) };
    if (Number(cnt) < srcCount) {
      throw new Error(`Row count mismatch on ${tbl}: source=${srcCount}, target=${cnt}`);
    }
  }

  const srcBalanceSum = balances.reduce((acc, r) => acc + Number(r.available_seconds || 0), 0);
  const [{ sum_sec }] = await target.query(
    "SELECT COALESCE(SUM(available_seconds), 0)::int AS sum_sec FROM usage_balances"
  );
  if (Number(sum_sec) !== srcBalanceSum) {
    throw new Error(`Balance checksum mismatch: source=${srcBalanceSum}, target=${sum_sec}`);
  }

  console.log(
    JSON.stringify(
      { ok: true, balanceChecksumSeconds: srcBalanceSum, tables: report },
      null,
      2
    )
  );
} finally {
  sqliteDb.close();
  await target.close();
}
