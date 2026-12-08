// Supabase PostgreSQL 마이그레이션 실행 CLI (운영 배포 전 DIRECT_URL 또는 Session Pooler로 실행)
// Usage: node --env-file=.env.local scripts/migrate-postgres.mjs
import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";

function redactSecret(msg) {
  return String(msg || "")
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "[REDACTED_DB_URL]")
    .replace(/password=[^\s&'"]+/gi, "password=[REDACTED]");
}

function deriveSessionPoolerUrl(databaseUrl) {
  try {
    const u = new URL(databaseUrl);
    if (u.hostname.includes("pooler.supabase.com") && u.port === "6543") {
      u.port = "5432";
      return u.toString();
    }
  } catch {
    // ignore
  }
  return null;
}

const directUrl = (process.env.DIRECT_URL || "").trim();
const databaseUrl = (process.env.DATABASE_URL || "").trim();
const isValid = (v) => Boolean(v) && !v.startsWith("your_") && !v.includes("[YOUR-PASSWORD]");

const candidates = [];
if (isValid(directUrl)) {
  candidates.push({ label: "DIRECT_URL", url: directUrl });
}
if (isValid(databaseUrl)) {
  const sessionUrl = deriveSessionPoolerUrl(databaseUrl);
  if (sessionUrl && sessionUrl !== directUrl) {
    candidates.push({ label: "Session Pooler (:5432 derived from DATABASE_URL)", url: sessionUrl });
  }
  if (databaseUrl !== directUrl) {
    candidates.push({ label: "DATABASE_URL", url: databaseUrl });
  }
}

if (candidates.length === 0) {
  console.error(
    "[migrate-postgres] ERROR: DIRECT_URL 또는 DATABASE_URL 환경변수를 먼저 설정하세요."
  );
  process.exit(1);
}

const migrationsDir = fs.existsSync(path.join(process.cwd(), "db", "migrations", "postgres"))
  ? path.join(process.cwd(), "db", "migrations", "postgres")
  : path.join(process.cwd(), "frontend", "db", "migrations", "postgres");

const files = fs
  .readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort();

let sql = null;
let connectedLabel = "";

for (const c of candidates) {
  const isLocal = c.url.includes("localhost") || c.url.includes("127.0.0.1");
  const client = postgres(c.url, {
    prepare: false,
    max: 1,
    ssl: isLocal ? false : "require",
    connect_timeout: 15,
  });
  try {
    await client`SELECT 1`;
    sql = client;
    connectedLabel = c.label;
    break;
  } catch (err) {
    await client.end({ timeout: 2 }).catch(() => {});
    const code = err?.code || "";
    const msg = redactSecret(err?.message || err);
    if (
      c.label === "DIRECT_URL" &&
      /ENOTFOUND|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN/i.test(`${code} ${msg}`)
    ) {
      console.warn(
        `[migrate-postgres] WARN: DIRECT_URL 연결 실패(${code || "NETWORK"}). Supabase Direct connection은 기본 IPv6 전용이므로 IPv4 환경에서는 Session pooler(:5432) 사용을 권장합니다. 대체 경로를 시도합니다...`
      );
      continue;
    }
    console.error(`[migrate-postgres] ${c.label} 연결 실패:`, msg);
    if (candidates.indexOf(c) === candidates.length - 1) {
      process.exit(1);
    }
  }
}

if (!sql) {
  console.error("[migrate-postgres] ERROR: 사용 가능한 PostgreSQL 연결 경로가 없습니다.");
  process.exit(1);
}

console.log(`[migrate-postgres] Connected via ${connectedLabel}`);

try {
  await sql.unsafe(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW());"
  );
  const applied = new Set(
    (await sql.unsafe("SELECT version FROM schema_migrations")).map((r) => r.version)
  );

  for (const file of files) {
    if (applied.has(file)) {
      console.log(`[SKIP] ${file} (already applied)`);
      continue;
    }
    const content = fs.readFileSync(path.join(migrationsDir, file), "utf-8");
    console.log(`[APPLY] ${file} ...`);
    await sql.begin(async (tx) => {
      await tx.unsafe(content);
      await tx.unsafe(
        "INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING",
        [file]
      );
    });
    console.log(`[OK] ${file}`);
  }
  console.log("[migrate-postgres] All PostgreSQL migrations applied successfully.");
} catch (err) {
  console.error("[migrate-postgres] Migration failed:", redactSecret(err?.message || err));
  process.exit(1);
} finally {
  await sql.end({ timeout: 3 });
}
