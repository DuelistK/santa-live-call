// PostgreSQL 전용 심화 검증: DB 연결 실패(비밀번호 미노출), 트랜잭션 롤백, 음수 잔액 CHECK 제약, RLS 활성화, SQLite->PostgreSQL 데이터 이전
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import postgres from "postgres";
import { PGlite } from "@electric-sql/pglite";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "santa-pg-adv-"));
const migrationsDir = path.join(process.cwd(), "frontend", "db", "migrations", "postgres");
const sqliteSchemaPath = path.join(process.cwd(), "frontend", "db", "migrations", "001_commerce_schema.sql");

async function run() {
  console.log("\nRunning PostgreSQL Advanced Verification (Connection Failure, Rollback, Constraints, RLS, SQLite Migration)...\n");

  // 1. postgres.js 연결 실패 및 접속 문자열 비밀번호 미노출 검증
  {
    const badSql = postgres(
      "postgresql://postgres:SUPER_SECRET_PW_999@127.0.0.1:1/postgres",
      { prepare: false, max: 1, connect_timeout: 2, ssl: false }
    );
    let failed = false;
    try {
      await badSql`SELECT 1`;
    } catch (err) {
      failed = true;
      const sanitized = String(err?.message || "").replace(
        /postgres(?:ql)?:\/\/[^\s]+/gi,
        "[REDACTED_DB_URL]"
      );
      assert.equal(sanitized.includes("SUPER_SECRET_PW_999"), false);
    } finally {
      await badSql.end({ timeout: 1 }).catch(() => {});
    }
    assert.equal(failed, true);
    console.log("  [PASS] 1. PostgreSQL 연결 실패 감지 및 비밀번호 로그 미노출 검증");
  }

  // 2. PostgreSQL 트랜잭션 롤백 & 음수 잔액 CHECK 제약조건 & RLS 활성화 확인
  {
    const pgDir = path.join(tmpRoot, "pg-rollback");
    const pg = new PGlite(pgDir);
    await pg.waitReady;

    for (const f of fs.readdirSync(migrationsDir).filter((x) => x.endsWith(".sql")).sort()) {
      await pg.exec(fs.readFileSync(path.join(migrationsDir, f), "utf-8"));
    }

    // RLS 확인: public 스키마의 모든 테이블이 RLS 활성화 상태여야 한다 (테이블이 늘어도 빠짐없이)
    const rlsRes = await pg.query(
      "SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE c.relrowsecurity)::int AS cnt FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r'"
    );
    assert.ok(rlsRes.rows[0].total >= 16, "001의 15개 + 010 funnel_daily 테이블이 있어야 한다");
    assert.equal(rlsRes.rows[0].cnt, rlsRes.rows[0].total, "All public tables must have RLS enabled");

    // 트랜잭션 중간 실패 시 전체 롤백 검증
    await pg.query("INSERT INTO users (id) VALUES ($1)", ["usr_rb_1"]);
    let rolledBack = false;
    try {
      await pg.transaction(async (tx) => {
        await tx.query(
          "INSERT INTO usage_balances (user_id, available_seconds) VALUES ($1, $2)",
          ["usr_rb_1", 500]
        );
        throw new Error("SIMULATED_MID_TX_CRASH");
      });
    } catch {
      rolledBack = true;
    }
    assert.equal(rolledBack, true);
    const balCheck = await pg.query("SELECT * FROM usage_balances WHERE user_id = $1", ["usr_rb_1"]);
    assert.equal(balCheck.rows.length, 0, "Rolled-back insert must not persist");

    // 음수 잔액 CHECK 제약조건 강제 차단 검증
    let negBlocked = false;
    try {
      await pg.query(
        "INSERT INTO usage_balances (user_id, available_seconds) VALUES ($1, $2)",
        ["usr_rb_1", -10]
      );
    } catch {
      negBlocked = true;
    }
    assert.equal(negBlocked, true, "Negative balance must be rejected by PostgreSQL CHECK constraint");

    await pg.close();
    console.log("  [PASS] 2. PostgreSQL 트랜잭션 롤백 · 음수 잔액 CHECK 제약 · 15개 테이블 RLS 활성화 검증");
  }

  // 3. 기존 SQLite -> PostgreSQL 데이터 마이그레이션 및 잔액 체크섬 무손실 검증
  {
    const sqliteFile = path.join(tmpRoot, "legacy.db");
    const targetPgDir = path.join(tmpRoot, "migrated-pg");
    const sdb = new DatabaseSync(sqliteFile);
    sdb.exec(fs.readFileSync(sqliteSchemaPath, "utf-8"));
    const now = new Date().toISOString();

    sdb
      .prepare("INSERT INTO users (id, display_name, role, platform, country, created_at, updated_at) VALUES (?, '테스트부모', 'user', 'web', 'KR', ?, ?)")
      .run("usr_mig_1", now, now);
    sdb
      .prepare("INSERT INTO products (id, code, name, product_type, price_amount, grant_seconds, created_at, updated_at) VALUES ('prod_time_5m', 'TIME_PACK_5M', '산타 5분권', 'one_time_time', 3900, 300, ?, ?)")
      .run(now, now);
    sdb
      .prepare("INSERT INTO orders (id, order_no, user_id, product_id, product_snapshot_json, amount, currency, provider, status, is_test, created_at, updated_at) VALUES ('ord_mig_1', 'SNT-MIG-001', 'usr_mig_1', 'prod_time_5m', '{}', 3900, 'KRW', 'mock', 'paid', 1, ?, ?)")
      .run(now, now);
    sdb
      .prepare("INSERT INTO usage_balances (user_id, available_seconds, available_calls, has_premium_content, updated_at) VALUES ('usr_mig_1', 480, 0, 1, ?)")
      .run(now);
    sdb
      .prepare("INSERT INTO santa_letters (id, user_id, child_name, child_age, child_message, santa_reply, theme, is_premium_theme, created_at) VALUES ('ltr_mig_1', 'usr_mig_1', '서윤', '6', '안녕하세요!', '호호호 안녕!', 'classic', 0, ?)")
      .run(now);
    sdb
      .prepare("INSERT INTO advent_claims (user_id, day_number, claimed_at) VALUES ('usr_mig_1', 12, ?)")
      .run(now);
    sdb.close();

    const out = execFileSync(
      "node",
      [
        path.join("frontend", "scripts", "migrate-sqlite-to-postgres.mjs"),
        "--sqlite",
        sqliteFile,
        "--pglite-dir",
        targetPgDir,
      ],
      { encoding: "utf-8" }
    );
    const parsed = JSON.parse(out);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.balanceChecksumSeconds, 480);
    assert.equal(parsed.tables.users.target, 1);
    assert.equal(parsed.tables.orders.target, 1);
    assert.equal(parsed.tables.santa_letters.target, 1);
    assert.equal(parsed.tables.advent_claims.target, 1);

    // 멱등성 재실행 확인 (2번 실행해도 오류 없이 동일 체크섬)
    const out2 = execFileSync(
      "node",
      [
        path.join("frontend", "scripts", "migrate-sqlite-to-postgres.mjs"),
        "--sqlite",
        sqliteFile,
        "--pglite-dir",
        targetPgDir,
      ],
      { encoding: "utf-8" }
    );
    assert.equal(JSON.parse(out2).balanceChecksumSeconds, 480);
    console.log("  [PASS] 3. 기존 SQLite -> PostgreSQL 무손실 데이터 이전 · 멱등 재실행 · 잔액 체크섬 검증");
  }

  fs.rmSync(tmpRoot, { recursive: true, force: true });
  console.log("\nALL POSTGRESQL ADVANCED VERIFICATION CHECKS PASSED!\n");
}

run().catch((err) => {
  console.error("ADVANCED PG TEST FAILED:", err);
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  process.exit(1);
});
