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

function wrapPostgresSql(sqlClient: Sql): DbClient {
  return {
    async query<T = Record<string, unknown>>(sqlText: string, params: unknown[] = []): Promise<T[]> {
      try {
        const rows = await sqlClient.unsafe(sqlText, params as never[]);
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
        const res = await sqlClient.unsafe(sqlText, params as never[]);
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
    if (!state.pgSql || state.migratedTargetKey !== dbUrl) {
      if (state.pgSql) {
        await state.pgSql.end({ timeout: 2 }).catch(() => {});
      }
      state.driver = "supabase_postgres";
      state.pgSql = postgres(dbUrl, createPgOptions(dbUrl, false));
      state.migrationsPromise = undefined;
      state.migratedTargetKey = dbUrl;
    }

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
    return wrapPostgresSql(state.pgSql);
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
    try {
      return (await state.pgSql.begin(async (txSql) => {
        const txClient = wrapPostgresSql(txSql as unknown as Sql);
        return await fn(txClient);
      })) as T;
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
