// Node.js 24 내장 SQLite(node:sqlite) 기반 커머스·이용권·세션 데이터베이스 계층
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const globalForDb = globalThis as unknown as {
  __santaSqliteDb?: DatabaseSync;
  __santaSqlitePath?: string;
};

function resolveDbPath(): string {
  if (process.env.SANTA_DB_PATH) {
    return path.resolve(process.env.SANTA_DB_PATH);
  }
  const localDataDir = path.join(process.cwd(), "data");
  try {
    fs.mkdirSync(localDataDir, { recursive: true });
    fs.accessSync(localDataDir, fs.constants.W_OK);
    return path.join(localDataDir, "santa-commerce.db");
  } catch {
    return path.join("/tmp", "santa-commerce.db");
  }
}

function loadSchemaSql(): string {
  const candidates = [
    path.join(process.cwd(), "db", "migrations", "001_commerce_schema.sql"),
    path.join(process.cwd(), "frontend", "db", "migrations", "001_commerce_schema.sql"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate, "utf-8");
    }
  }
  throw new Error("001_commerce_schema.sql migration file not found");
}

function seedDefaultProducts(db: DatabaseSync) {
  const countRow = db.prepare("SELECT COUNT(*) AS cnt FROM products").get() as {
    cnt: number;
  };
  if (countRow.cnt > 0) return;

  const now = new Date().toISOString();
  const seasonEnd = `${new Date().getFullYear()}-12-31T23:59:59.000Z`;

  const defaults = [
    {
      id: "prod_time_5m",
      code: "TIME_PACK_5M",
      name: "산타 통화 5분 충전권",
      subtitle: "필요할 때 바로 쓰는 일회성 시간 충전",
      description:
        "산타할아버지와의 실시간 영상통화 5분(300초)을 충전합니다. 한 번에 다 쓰지 않아도 유효기간 동안 이어서 사용할 수 있어요.",
      product_type: "one_time_time",
      price_amount: 3900,
      currency: "KRW",
      price_status: "tentative",
      grant_seconds: 300,
      grant_call_count: 0,
      validity_days: 90,
      billing_cycle: "none",
      season_end_at: null,
      premium_content: 0,
      features_json: JSON.stringify([
        "실시간 양방향 산타 영상통화 5분 제공",
        "통화 연결 실패·대화 시작 전 미차감 보장",
        "하이라이트 영상 저장 및 부모 비밀 리포트 포함",
      ]),
      terms_summary:
        "일회성 결제(자동 갱신 없음) · 구매일로부터 90일 유효 · 미사용 시 7일 이내 전액 환불 가능",
      is_active: 1,
      sort_order: 10,
    },
    {
      id: "prod_count_3",
      code: "CALL_COUNT_3",
      name: "산타 통화 3회 이용권",
      subtitle: "형제·자매 또는 3일 나눠 쓰기 좋은 횟수권",
      description:
        "최대 3회(회당 기본 3분, 총 9분 풀 지원) 영상통화를 즐길 수 있는 횟수 기반 이용권입니다.",
      product_type: "one_time_count",
      price_amount: 6900,
      currency: "KRW",
      price_status: "tentative",
      grant_seconds: 540,
      grant_call_count: 3,
      validity_days: 120,
      billing_cycle: "none",
      season_end_at: null,
      premium_content: 0,
      features_json: JSON.stringify([
        "산타 영상통화 3회(총 9분) 이용 가능",
        "다자녀 프로필과 자유롭게 나누어 사용",
        "산타 기억 연동(지난 약속·소원 기억)",
      ]),
      terms_summary:
        "일회성 결제(자동 갱신 없음) · 구매일로부터 120일 유효 · 미사용 회차 기준 환불 정책 적용",
      is_active: 1,
      sort_order: 20,
    },
    {
      id: "prod_split_15m",
      code: "SPLIT_TIME_15M",
      name: "나눠 쓰는 15분 패밀리 타임권",
      subtitle: "초 단위로 차감되어 여러 번 나눠 쓰는 시간제",
      description:
        "총 15분(900초)을 실제 대화한 시간만 초 단위로 차감해 여러 날에 걸쳐 여유롭게 나눠 사용할 수 있습니다.",
      product_type: "one_time_split",
      price_amount: 9900,
      currency: "KRW",
      price_status: "tentative",
      grant_seconds: 900,
      grant_call_count: 0,
      validity_days: 180,
      billing_cycle: "none",
      season_end_at: null,
      premium_content: 0,
      features_json: JSON.stringify([
        "총 15분(900초) 초 단위 정밀 분할 사용",
        "예약 수신 전화·습관 도장판 연동",
        "구매일로부터 180일 넉넉한 유효기간",
      ]),
      terms_summary:
        "일회성 결제(자동 갱신 없음) · 구매일로부터 180일 유효 · 미사용 시간 환불 규정 적용",
      is_active: 1,
      sort_order: 30,
    },
    {
      id: "prod_sub_monthly",
      code: "SUB_NORTHPOLE_MONTHLY",
      name: "북극 패밀리 월간 구독",
      subtitle: "매달 산타 통화 + 프리미엄 편지·어드벤트 혜택",
      description:
        "매달 영상통화 20분(1,200초)이 자동 충전되고, 프리미엄 황금 편지지·시즌 전용 산타 스토리를 이용할 수 있습니다.",
      product_type: "subscription",
      price_amount: 11900,
      currency: "KRW",
      price_status: "tentative",
      grant_seconds: 1200,
      grant_call_count: 0,
      validity_days: 30,
      billing_cycle: "monthly",
      season_end_at: null,
      premium_content: 1,
      features_json: JSON.stringify([
        "매월 실시간 영상통화 20분 자동 제공",
        "프리미엄 황금 왁스실 산타 편지 테마 해금",
        "어드벤트 스페셜 보너스 및 다자녀 무제한 프로필",
        "언제든 다음 결제일 전 위약금 없이 해지 가능",
      ]),
      terms_summary:
        "월간 자동 갱신 구독 · 결제 주기 매월 1회 · 해지 시 현재 결제 기간 만료일까지 혜택 유지",
      is_active: 1,
      sort_order: 40,
    },
    {
      id: "prod_sub_yearly",
      code: "SUB_NORTHPOLE_YEARLY",
      name: "북극 패밀리 연간 구독",
      subtitle: "1년 내내 생일·어린이날·크리스마스까지",
      description:
        "연간 결제 시 240분(14,400초)의 넉넉한 통화 시간과 모든 프리미엄 콘텐츠 접근 권한을 제공합니다.",
      product_type: "subscription",
      price_amount: 99000,
      currency: "KRW",
      price_status: "tentative",
      grant_seconds: 14400,
      grant_call_count: 0,
      validity_days: 365,
      billing_cycle: "yearly",
      season_end_at: null,
      premium_content: 1,
      features_json: JSON.stringify([
        "연간 영상통화 240분 제공 (월간 대비 약 30% 절약)",
        "모든 프리미엄 편지지·시즌 콘텐츠 무제한 이용",
        "연간 결제 예정일 사전 안내 및 언제든 자동갱신 해지",
      ]),
      terms_summary:
        "연간 자동 갱신 구독 · 결제 주기 연 1회 · 해지 시 잔여 기간 동안 계속 이용 가능",
      is_active: 1,
      sort_order: 50,
    },
    {
      id: "prod_season_xmas",
      code: "SEASON_PASS_CHRISTMAS",
      name: "크리스마스 시즌 패스",
      subtitle: "12월 한 달, 크리스마스 이브까지 완벽 대비",
      description:
        "크리스마스 시즌 종료일까지 영상통화 30분(1,800초)과 시즌 한정 프리미엄 콘텐츠를 자동 갱신 부담 없이 누릴 수 있습니다.",
      product_type: "season_pass",
      price_amount: 14900,
      currency: "KRW",
      price_status: "tentative",
      grant_seconds: 1800,
      grant_call_count: 0,
      validity_days: null,
      billing_cycle: "none",
      season_end_at: seasonEnd,
      premium_content: 1,
      features_json: JSON.stringify([
        "크리스마스 시즌 종료일까지 영상통화 30분 제공",
        "자동 갱신 없는 깔끔한 시즌 기간제 이용권",
        "시즌 한정 오로라 편지지 · 이브 스페셜 산타 추적 해금",
      ]),
      terms_summary: `시즌 기간제(자동 갱신 없음) · 시즌 종료일(${seasonEnd.slice(
        0,
        10
      )})까지 이용 가능`,
      is_active: 1,
      sort_order: 60,
    },
  ];

  const stmt = db.prepare(`
    INSERT INTO products (
      id, code, name, subtitle, description, product_type,
      price_amount, currency, price_status, grant_seconds, grant_call_count,
      validity_days, billing_cycle, season_end_at, premium_content,
      features_json, terms_summary, is_active, sort_order, created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?
    )
  `);

  for (const p of defaults) {
    stmt.run(
      p.id,
      p.code,
      p.name,
      p.subtitle,
      p.description,
      p.product_type,
      p.price_amount,
      p.currency,
      p.price_status,
      p.grant_seconds,
      p.grant_call_count,
      p.validity_days,
      p.billing_cycle,
      p.season_end_at,
      p.premium_content,
      p.features_json,
      p.terms_summary,
      p.is_active,
      p.sort_order,
      now,
      now
    );
  }
}

export function getDb(): DatabaseSync {
  const targetPath = resolveDbPath();
  if (globalForDb.__santaSqliteDb && globalForDb.__santaSqlitePath === targetPath) {
    return globalForDb.__santaSqliteDb;
  }

  const db = new DatabaseSync(targetPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(loadSchemaSql());
  seedDefaultProducts(db);

  globalForDb.__santaSqliteDb = db;
  globalForDb.__santaSqlitePath = targetPath;
  return db;
}

export function runInTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn(db);
    db.exec("COMMIT");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore rollback error
    }
    throw err;
  }
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}
