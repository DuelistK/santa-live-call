// 개발/스테이징 검증에서 생성된 합성 테스트 데이터만 안전하게 정리하는 스크립트
// 운영 시드 상품(6종) 및 실제 사용자 데이터는 절대 삭제하지 않습니다.
// Usage: node --env-file=.env.local scripts/cleanup-test-data.mjs [--dry-run]
import postgres from "postgres";

const dryRun = process.argv.includes("--dry-run");
const rawUrl = (process.env.DATABASE_URL || process.env.DIRECT_URL || "").trim();

if (!rawUrl || rawUrl.startsWith("your_") || rawUrl.includes("[YOUR-PASSWORD]")) {
  console.error("[cleanup-test-data] ERROR: DATABASE_URL 또는 DIRECT_URL이 필요합니다.");
  process.exit(1);
}

const isLocal = rawUrl.includes("localhost") || rawUrl.includes("127.0.0.1");
const sql = postgres(rawUrl, {
  prepare: false,
  max: 1,
  ssl: isLocal ? false : "require",
  connect_timeout: 15,
});

const TEST_USER_PATTERNS = [
  "usr_pg_%",
  "usr_other_%",
  "usr_cold_%",
  "usr_call_%",
  "usr_persist_%",
  "usr_e2e_%",
  "usr_rb_%",
];

try {
  const summary = await sql.begin(async (tx) => {
    const testUsers = await tx.unsafe(
      `SELECT id FROM users WHERE id LIKE ANY($1::text[])`,
      [TEST_USER_PATTERNS]
    );
    const userIds = testUsers.map((r) => r.id);

    const testProducts = await tx.unsafe(
      `SELECT id FROM products WHERE code LIKE 'TEST_SMOKE_%'`
    );
    const productIds = testProducts.map((r) => r.id);

    const testOrders =
      userIds.length > 0
        ? await tx.unsafe(`SELECT id FROM orders WHERE user_id = ANY($1::text[])`, [userIds])
        : [];
    const orderIds = testOrders.map((r) => r.id);

    const testEvents = await tx.unsafe(
      `SELECT id FROM payment_events
        WHERE event_id LIKE 'evt_dup_%'
           OR event_id LIKE 'evt_test_%'
           OR order_id = ANY($1::text[])`,
      [orderIds]
    );
    const eventIds = testEvents.map((r) => r.id);

    if (dryRun) {
      return {
        dryRun: true,
        matchedUsers: userIds.length,
        matchedTestProducts: productIds.length,
        matchedTestEvents: eventIds.length,
      };
    }

    const deleted = {};

    if (eventIds.length > 0) {
      const evRes = await tx.unsafe(`DELETE FROM payment_events WHERE id = ANY($1::text[])`, [
        eventIds,
      ]);
      deleted.payment_events = evRes.count ?? 0;
    }

    // 자식 테이블 -> 부모 테이블 순서로 테스트 사용자 연관 데이터만 삭제
    if (userIds.length > 0) {
      const tablesWithUserId = [
        "advent_claims",
        "santa_letters",
        "call_sessions",
        "usage_ledger",
        "usage_balances",
        "entitlements",
        "refunds",
        "payments",
        "subscriptions",
        "orders",
      ];
      for (const tbl of tablesWithUserId) {
        const res = await tx.unsafe(
          `DELETE FROM ${tbl} WHERE user_id = ANY($1::text[])`,
          [userIds]
        );
        deleted[tbl] = res.count ?? 0;
      }
      const userRes = await tx.unsafe(`DELETE FROM users WHERE id = ANY($1::text[])`, [userIds]);
      deleted.users = userRes.count ?? 0;
    }

    if (productIds.length > 0) {
      const audRes = await tx.unsafe(
        `DELETE FROM admin_audit_logs WHERE target_id = ANY($1::text[])`,
        [productIds]
      );
      deleted.admin_audit_logs = audRes.count ?? 0;

      const prodRes = await tx.unsafe(`DELETE FROM products WHERE id = ANY($1::text[])`, [
        productIds,
      ]);
      deleted.products = prodRes.count ?? 0;
    }

    // 정리 후 잔여 상태 확인 (14개 앱 테이블 + schema_migrations)
    const counts = {};
    const allTables = [
      "users",
      "products",
      "orders",
      "payments",
      "refunds",
      "subscriptions",
      "entitlements",
      "usage_balances",
      "usage_ledger",
      "call_sessions",
      "payment_events",
      "admin_audit_logs",
      "santa_letters",
      "advent_claims",
      "schema_migrations",
    ];
    for (const tbl of allTables) {
      const [row] = await tx.unsafe(`SELECT COUNT(*)::int AS cnt FROM ${tbl}`);
      counts[tbl] = row.cnt;
    }

    return { dryRun: false, deleted, remainingCounts: counts };
  });

  console.log(JSON.stringify(summary, null, 2));
} catch (err) {
  const msg = String(err?.message || err).replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "[REDACTED]");
  console.error("[cleanup-test-data] FAILED:", msg);
  process.exit(1);
} finally {
  await sql.end({ timeout: 3 });
}
