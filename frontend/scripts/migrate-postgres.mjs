// Supabase PostgreSQL 마이그레이션 실행 CLI (운영 배포 전 DIRECT_URL 또는 DATABASE_URL로 실행)
// Usage: node frontend/scripts/migrate-postgres.mjs
import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";

const connectionUrl = (process.env.DIRECT_URL || process.env.DATABASE_URL || "").trim();
if (
  !connectionUrl ||
  connectionUrl.startsWith("your_") ||
  connectionUrl.includes("[YOUR-PASSWORD]")
) {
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

const isLocal =
  connectionUrl.includes("localhost") || connectionUrl.includes("127.0.0.1");

const sql = postgres(connectionUrl, {
  prepare: false,
  max: 1,
  ssl: isLocal ? false : "require",
  connect_timeout: 15,
});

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
  console.error("[migrate-postgres] Migration failed:", err?.message || err);
  process.exit(1);
} finally {
  await sql.end({ timeout: 3 });
}
