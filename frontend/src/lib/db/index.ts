// Supabase PostgreSQL (postgres.js + Supavisor Transaction Pooler) & 개발/테스트용 임베디드 PostgreSQL(PGlite) 비동기 DB 계층
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import postgres, { Sql } from "postgres";

export interface DbClient {
  query<T = Record<string, unknown>>(
    sqlText: string,
    params?: unknown[]
  ): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(
    sqlText: string,
    params?: unknown[]
  ): Promise<T | null>;
  execute(sqlText: string, params?: unknown[]): Promise<{ rowCount: number }>;
}

export type DbDriverKind = "supabase_postgres" | "embedded_pglite";

export class DatabaseError extends Error {
  readonly code: string;
  readonly isConnectionError: boolean;

  constructor(message: string, code = "DB_ERROR", isConnectionError = false) {
    super(message);
    this.name = "DatabaseError";
    this.code = code;
    this.isConnectionError = isConnectionError;
  }
}

interface GlobalDbState {
  driver?: DbDriverKind;
  pgSql?: Sql;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pglite?: any;
  pgliteDir?: string;
  pgliteLock?: Promise<void>;
  migrationsPromise?: Promise<void>;
  migratedTargetKey?: string;
  /** 진행 중인 PostgreSQL 쿼리·트랜잭션 수 (유휴 연결 재생성 판단용) */
  pgInFlight?: number;
  /** 마지막으로 PostgreSQL을 쓴 시각 (ms) */
  pgLastUsedAt?: number;
}

/**
 * 서버리스(Vercel) 인스턴스는 요청 사이에 일시정지될 수 있다. 그동안 DB 소켓이 조용히 끊기면
 * 다음 쿼리가 응답 없이 영원히 기다리고, 연결이 1개뿐이라 그 인스턴스의 모든 요청이 멈춘다.
 * 그래서 오래 쉰 연결은 쓰기 전에 새로 만들고, 응답이 없으면 시간 제한으로 끊는다.
 */
const PG_IDLE_RECYCLE_MS = Math.max(1000, parseInt(process.env.PG_IDLE_RECYCLE_MS || "15000", 10) || 15000);
const PG_QUERY_TIMEOUT_MS = Math.max(1000, parseInt(process.env.PG_QUERY_TIMEOUT_MS || "10000", 10) || 10000);
const PG_TX_TIMEOUT_MS = Math.max(PG_QUERY_TIMEOUT_MS, parseInt(process.env.PG_TX_TIMEOUT_MS || "20000", 10) || 20000);

/** 현재 연결 풀을 버린다. 대기 중인 쿼리는 소켓이 닫히며 실패하고, 다음 요청이 새 풀을 만든다 */
function discardPgPool(state: GlobalDbState) {
  const old = state.pgSql;
  state.pgSql = undefined;
  state.pgInFlight = 0;
  if (old) void old.end({ timeout: 0 }).catch(() => {});
}

/** PostgreSQL 작업을 시간 제한과 함께 실행한다. 시간을 넘기면 풀을 버리고 503용 연결 오류를 던진다 */
async function trackPg<T>(work: () => Promise<T>, timeoutMs: number): Promise<T> {
  const state = getState();
  const pool = state.pgSql;
  state.pgInFlight = (state.pgInFlight || 0) + 1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          if (state.pgSql === pool) discardPgPool(state);
          reject(
            new DatabaseError(
              "데이터베이스 응답이 늦어 연결을 다시 만듭니다. 잠시 후 다시 시도해 주세요.",
              "DB_TIMEOUT",
              true
            )
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (state.pgSql === pool) state.pgInFlight = Math.max(0, (state.pgInFlight || 1) - 1);
    state.pgLastUsedAt = Date.now();
  }
}

const globalForDb = globalThis as unknown as {
  __santaPgState?: GlobalDbState;
};

function getState(): GlobalDbState {
  if (!globalForDb.__santaPgState) {
    globalForDb.__santaPgState = {};
  }
  return globalForDb.__santaPgState;
}

function getConfiguredDatabaseUrl(): string | null {
  const raw = (process.env.DATABASE_URL || "").trim();
  if (
    !raw ||
    raw.startsWith("your_") ||
    raw.includes("[YOUR-PASSWORD]") ||
    raw.includes("your-project-ref")
  ) {
    return null;
  }
  return raw;
}

function getConfiguredDirectUrl(): string | null {
  const raw = (process.env.DIRECT_URL || "").trim();
  if (
    !raw ||
    raw.startsWith("your_") ||
    raw.includes("[YOUR-PASSWORD]") ||
    raw.includes("your-project-ref")
  ) {
    return null;
  }
  return raw;
}

function resolveSslOption(connectionString: string): "require" | false {
  const explicit = (process.env.PGSSLMODE || "").toLowerCase();
  if (explicit === "disable") return false;
  if (explicit === "require" || explicit === "verify-full") return "require";
  try {
    const u = new URL(connectionString);
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") {
      return false;
    }
    if (u.searchParams.get("sslmode") === "disable") {
      return false;
    }
  } catch {
    // ignore URL parse error; default to require for remote hosts
  }
  return "require";
}

function resolvePgliteDataDir(): string {
  if (process.env.SANTA_PGLITE_DIR) {
    return path.resolve(process.env.SANTA_PGLITE_DIR);
  }
  const localDir = path.join(process.cwd(), "data", "pglite-dev");
  try {
    fs.mkdirSync(localDir, { recursive: true });
    fs.accessSync(localDir, fs.constants.W_OK);
    return localDir;
  } catch {
    const tmpDir = path.join("/tmp", "santa-pglite-dev");
    fs.mkdirSync(tmpDir, { recursive: true });
    return tmpDir;
  }
}

export function getActiveDbDriver(): DbDriverKind {
  return getConfiguredDatabaseUrl() ? "supabase_postgres" : "embedded_pglite";
}

function createPgOptions(connectionString: string, forMigration = false) {
  const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
  const maxPool = forMigration
    ? 1
    : isServerless
    ? 1
    : Math.max(1, parseInt(process.env.PG_POOL_MAX || "10", 10) || 10);

  return {
    // Supabase Supavisor Transaction Pooler(:6543) 필수 옵션: 세션 단위 prepared statement 비활성화
    prepare: false,
    // Supavisor Transaction Pooler는 한 연결에 여러 쿼리를 몰아 보내면(파이프라이닝) 일부 응답을 잃는다.
    // 그러면 기다리던 쿼리가 영원히 멈추므로 한 연결에는 한 번에 한 쿼리만 보낸다
    max_pipeline: 1,
    max: maxPool,
    idle_timeout: 20,
    connect_timeout: Math.max(2, parseInt(process.env.PG_CONNECT_TIMEOUT_SEC || "8", 10) || 8),
    max_lifetime: 60 * 30,
    ssl: resolveSslOption(connectionString),
    onnotice: () => {},
  };
}

function wrapDbError(err: unknown): DatabaseError {
  if (err instanceof DatabaseError) return err;
  const e = err as { code?: string; message?: string; errno?: string };
  const code = String(e?.code || e?.errno || "DB_QUERY_ERROR");
  const rawMsg = String(e?.message || "Database operation failed");
  const isConn =
    code === "ECONNREFUSED" ||
    code === "ENOTFOUND" ||
    code === "ETIMEDOUT" ||
    code === "CONNECT_TIMEOUT" ||
    code === "28P01" ||
    code === "3D000" ||
    code === "57P01" ||
    rawMsg.toLowerCase().includes("connect") ||
    rawMsg.toLowerCase().includes("timeout");

  // DB 비밀번호나 호스트 주소가 에러 메시지에 노출되지 않도록 정제
  const safeMsg = isConn
    ? `데이터베이스 연결에 실패했습니다 (${code}). DATABASE_URL 및 네트워크 상태를 확인해 주세요.`
    : rawMsg.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[REDACTED_DB_URL]");

  return new DatabaseError(safeMsg, code, isConn);
}

function loadPostgresMigrationFiles(): Array<{ version: string; sql: string }> {
  const candidates = [
    path.join(process.cwd(), "db", "migrations", "postgres"),
    path.join(process.cwd(), "frontend", "db", "migrations", "postgres"),
  ];
  const dir = candidates.find((d) => fs.existsSync(d));
  if (!dir) {
    throw new DatabaseError("PostgreSQL 마이그레이션 디렉토리를 찾을 수 없습니다.", "MIGRATION_DIR_MISSING");
  }
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  return files.map((file) => ({
    version: file,
    sql: fs.readFileSync(path.join(dir, file), "utf-8"),
  }));
}

function wrapPostgresSql(sqlClient: Sql, trackTimeout = false): DbClient {
  const run = <T>(work: () => Promise<T>) =>
    trackTimeout ? trackPg(work, PG_QUERY_TIMEOUT_MS) : work();
  return {
    async query<T = Record<string, unknown>>(sqlText: string, params: unknown[] = []): Promise<T[]> {
      try {
        const rows = await run(() => sqlClient.unsafe(sqlText, params as never[]));
        return Array.from(rows) as unknown as T[];
      } catch (err) {
        throw wrapDbError(err);
      }
    },
    async queryOne<T = Record<string, unknown>>(
      sqlText: string,
      params: unknown[] = []
    ): Promise<T | null> {
      const rows = await this.query<T>(sqlText, params);
      return rows[0] ?? null;
    },
    async execute(sqlText: string, params: unknown[] = []): Promise<{ rowCount: number }> {
      try {
        const res = await run(() => sqlClient.unsafe(sqlText, params as never[]));
        return { rowCount: typeof res.count === "number" ? res.count : res.length };
      } catch (err) {
        throw wrapDbError(err);
      }
    },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function wrapPgliteClient(pg: any): DbClient {
  return {
    async query<T = Record<string, unknown>>(sqlText: string, params: unknown[] = []): Promise<T[]> {
      try {
        const res = await pg.query(sqlText, params);
        return (res.rows || []) as T[];
      } catch (err) {
        throw wrapDbError(err);
      }
    },
    async queryOne<T = Record<string, unknown>>(
      sqlText: string,
      params: unknown[] = []
    ): Promise<T | null> {
      const rows = await this.query<T>(sqlText, params);
      return rows[0] ?? null;
    },
    async execute(sqlText: string, params: unknown[] = []): Promise<{ rowCount: number }> {
      try {
        const res = await pg.query(sqlText, params);
        return { rowCount: Number(res.affectedRows ?? res.rows?.length ?? 0) };
      } catch (err) {
        throw wrapDbError(err);
      }
    },
  };
}

async function ensureBackendInitialized(): Promise<GlobalDbState> {
  const state = getState();
  const dbUrl = getConfiguredDatabaseUrl();

  if (dbUrl) {
    const idleMs = Date.now() - (state.pgLastUsedAt || 0);
    if (state.pgSql && state.migratedTargetKey === dbUrl && !state.pgInFlight && idleMs > PG_IDLE_RECYCLE_MS) {
      discardPgPool(state);
    }
    if (!state.pgSql || state.migratedTargetKey !== dbUrl) {
      if (state.pgSql) {
        await state.pgSql.end({ timeout: 2 }).catch(() => {});
      }
      state.driver = "supabase_postgres";
      state.pgSql = postgres(dbUrl, createPgOptions(dbUrl, false));
      // 유휴 연결 재생성일 때는 같은 DB이므로 마이그레이션 확인을 다시 하지 않는다
      if (state.migratedTargetKey !== dbUrl) state.migrationsPromise = undefined;
      state.migratedTargetKey = dbUrl;
      state.pgInFlight = 0;
    }
    // 풀을 건네는 순간도 사용으로 친다. 그래야 동시에 들어온 다른 요청이 막 건넨 풀을 버리지 않는다
    state.pgLastUsedAt = Date.now();

    if (process.env.SANTA_AUTO_MIGRATE !== "false") {
      if (!state.migrationsPromise) {
        state.migrationsPromise = applyPostgresMigrationsRemote(dbUrl).catch((err) => {
          state.migrationsPromise = undefined;
          throw err;
        });
      }
      await state.migrationsPromise;
    }
    return state;
  }

  // 운영 환경(NODE_ENV=production)에서는 DATABASE_URL 미설정 시 임베디드 DB 폴백을 원칙적으로 차단합니다.
  const allowLocalProdSmoke =
    !process.env.VERCEL && process.env.SANTA_LOCAL_TEST_PGLITE === "1";
  if (process.env.NODE_ENV === "production" && !allowLocalProdSmoke) {
    throw new DatabaseError(
      "운영 환경에서는 DATABASE_URL(Supabase PostgreSQL) 환경변수가 필수입니다.",
      "DATABASE_URL_REQUIRED_IN_PRODUCTION",
      true
    );
  }

  const targetDir = resolvePgliteDataDir();
  if (!state.pglite || state.pgliteDir !== targetDir) {
    if (state.pglite) {
      await state.pglite.close().catch(() => {});
    }
    const { PGlite } = await import("@electric-sql/pglite");
    state.driver = "embedded_pglite";
    state.pgliteDir = targetDir;
    state.pglite = new PGlite(targetDir);
    await state.pglite.waitReady;
    state.migrationsPromise = undefined;
    state.migratedTargetKey = targetDir;
  }

  if (!state.migrationsPromise) {
    state.migrationsPromise = applyPgliteMigrations(state.pglite).catch((err) => {
      state.migrationsPromise = undefined;
      throw err;
    });
  }
  await state.migrationsPromise;
  return state;
}

async function applyPostgresMigrationsRemote(fallbackUrl: string): Promise<void> {
  const migrationUrl = getConfiguredDirectUrl() || fallbackUrl;
  const migSql = postgres(migrationUrl, createPgOptions(migrationUrl, true));
  try {
    const migrations = loadPostgresMigrationFiles();
    await migSql.unsafe(
      "CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW());"
    );
    const appliedRows = (await migSql.unsafe(
      "SELECT version FROM schema_migrations"
    )) as Array<{ version: string }>;
    const applied = new Set(appliedRows.map((r) => r.version));

    for (const m of migrations) {
      if (applied.has(m.version)) continue;
      await migSql.begin(async (tx) => {
        await tx.unsafe(m.sql);
        await tx.unsafe(
          "INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING",
          [m.version]
        );
      });
    }
  } catch (err) {
    throw wrapDbError(err);
  } finally {
    await migSql.end({ timeout: 3 }).catch(() => {});
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function applyPgliteMigrations(pglite: any): Promise<void> {
  try {
    const migrations = loadPostgresMigrationFiles();
    await pglite.exec(
      "CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW());"
    );
    const appliedRes = await pglite.query("SELECT version FROM schema_migrations");
    const applied = new Set(
      (appliedRes.rows as Array<{ version: string }>).map((r) => r.version)
    );

    for (const m of migrations) {
      if (applied.has(m.version)) continue;
      await pglite.exec(m.sql);
      await pglite.query(
        "INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING",
        [m.version]
      );
    }
  } catch (err) {
    throw wrapDbError(err);
  }
}

export async function getDb(): Promise<DbClient> {
  const state = await ensureBackendInitialized();
  if (state.driver === "supabase_postgres" && state.pgSql) {
    return wrapPostgresSql(state.pgSql, true);
  }
  return wrapPgliteClient(state.pglite);
}

/**
 * ACID 트랜잭션 실행기:
 * - Supabase PostgreSQL: postgres.js `sql.begin()`으로 실제 BEGIN/COMMIT/ROLLBACK 수행
 * - 임베디드 PGlite: 단일 연결 동시성 보호 뮤텍스 + `pglite.transaction()`으로 원자적 실행
 */
export async function runInTransaction<T>(
  fn: (tx: DbClient) => Promise<T>
): Promise<T> {
  const state = await ensureBackendInitialized();

  if (state.driver === "supabase_postgres" && state.pgSql) {
    const pool = state.pgSql;
    try {
      return (await trackPg(
        () =>
          pool.begin(async (txSql) => {
            const txClient = wrapPostgresSql(txSql as unknown as Sql);
            return await fn(txClient);
          }),
        PG_TX_TIMEOUT_MS
      )) as T;
    } catch (err) {
      if (err instanceof DatabaseError) throw err;
      // 비즈니스 도메인 에러는 그대로 전파, 드라이버 에러만 정제
      if (err instanceof Error && /^[A-Z0-9_:]+$/.test(err.message)) {
        throw err;
      }
      throw wrapDbError(err);
    }
  }

  // PGlite는 단일 세션이므로 동시 트랜잭션 진입을 직렬화하여 실제 PostgreSQL의 FOR UPDATE 격리와 동일하게 보장
  const prev = state.pgliteLock || Promise.resolve();
  let release!: () => void;
  state.pgliteLock = new Promise<void>((resolve) => {
    release = resolve;
  });

  await prev;
  try {
    return (await state.pglite.transaction(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      async (txPg: any) => {
        const txClient = wrapPgliteClient(txPg);
        return await fn(txClient);
      }
    )) as T;
  } finally {
    release();
  }
}

/**
 * 사용자 단위 행 잠금(SELECT ... FOR UPDATE):
 * 멀티 인스턴스(Vercel 서버리스 등) 동시 충전/차감/환불/동시통화 경합을 PostgreSQL 행 잠금으로 원천 직렬화합니다.
 */
export async function lockUserForUpdate(tx: DbClient, userId: string): Promise<void> {
  await tx.queryOne("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);
}

export async function checkDatabaseHealth(): Promise<{
  ok: boolean;
  driver: DbDriverKind;
  error?: string;
}> {
  const driver = getActiveDbDriver();
  try {
    const db = await getDb();
    await db.queryOne("SELECT 1 AS ok");
    return { ok: true, driver };
  } catch (err) {
    const dbErr = wrapDbError(err);
    return { ok: false, driver, error: dbErr.message };
  }
}

export async function closeDbForTests(): Promise<void> {
  const state = getState();
  if (state.pgSql) {
    await state.pgSql.end({ timeout: 2 }).catch(() => {});
    state.pgSql = undefined;
  }
  if (state.pglite) {
    await state.pglite.close().catch(() => {});
    state.pglite = undefined;
  }
  state.migrationsPromise = undefined;
  state.migratedTargetKey = undefined;
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}
