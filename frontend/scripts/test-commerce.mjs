// 전체 결제·이용권·구독·통화 시간 차감·관리자·보안 14+ 시나리오 자동 회귀 테스트 스크립트
import assert from "node:assert/strict";

const BASE = process.env.TEST_BASE_URL || "http://127.0.0.1:3099";
const TEST_USER = `usr_test_${Date.now()}`;
const ADMIN_KEY = process.env.ADMIN_ACCESS_KEY || "santa-admin-dev-2026";

async function api(path, opts = {}) {
  const headers = {
    "Content-Type": "application/json",
    "x-santa-test-user-id": opts.userId || TEST_USER,
    ...(opts.headers || {}),
  };
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method || "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, ok: res.ok, json };
}

async function run() {
  const results = [];
  const check = async (name, fn) => {
    await fn();
    results.push(`PASS: ${name}`);
    console.log(`  [PASS] ${name}`);
  };

  console.log(`\nRunning Santa Commerce & Metering Regression Suite against ${BASE}...\n`);

  // 1. 상품 조회 (하드코딩 없이 서버 DB에서 로드)
  let products = [];
  await check("1. 서버 상품 목록 조회 (일회성/구독/시즌패스)", async () => {
    const r = await api("/api/commerce/products");
    assert.equal(r.status, 200);
    products = r.json.products;
    assert.ok(products.length >= 6);
    assert.ok(products.some((p) => p.productType === "one_time_time"));
    assert.ok(products.some((p) => p.productType === "one_time_count"));
    assert.ok(products.some((p) => p.productType === "one_time_split"));
    assert.ok(products.some((p) => p.productType === "subscription"));
    assert.ok(products.some((p) => p.productType === "season_pass"));
  });

  // 2. 보호자 미확인 주문 차단
  await check("2. 보호자 확인 누락 시 주문 생성 차단 (403)", async () => {
    const r = await api("/api/payments/orders", {
      method: "POST",
      body: { productId: "prod_time_5m", provider: "mock", guardianVerified: false },
    });
    assert.equal(r.status, 403);
  });

  // 3. 결제 성공 + 이용권 충전 + 금액 변조 차단 + 중복 결제 멱등성
  let paidOrderId = "";
  let balanceAfterTopup = 0;
  await check("3. 결제 성공 및 이용권 충전 + 금액 변조 거절 + 중복 이벤트 멱등성", async () => {
    const before = (await api("/api/commerce/me")).json.balance.availableSeconds;

    // 3-a. 금액 변조 시도 차단
    const tamperOrd = await api("/api/payments/orders", {
      method: "POST",
      body: { productId: "prod_time_5m", provider: "mock", guardianVerified: true },
    });
    assert.equal(tamperOrd.status, 201);
    const tamperConfirm = await api("/api/payments/confirm", {
      method: "POST",
      body: {
        orderId: tamperOrd.json.order.id,
        mockOutcome: "success",
        reportedAmount: 100, // 서버 가격 3900원과 불일치
      },
    });
    assert.equal(tamperConfirm.status, 400);
    assert.equal(tamperConfirm.json.ok, false);

    // 3-b. 정상 결제 성공
    const ord = await api("/api/payments/orders", {
      method: "POST",
      body: { productId: "prod_time_5m", provider: "mock", guardianVerified: true },
    });
    assert.equal(ord.status, 201);
    paidOrderId = ord.json.order.id;

    const conf1 = await api("/api/payments/confirm", {
      method: "POST",
      body: {
        orderId: paidOrderId,
        providerTxId: ord.json.paymentRequest.providerTxId,
        mockOutcome: "success",
        reportedAmount: ord.json.order.amount,
      },
    });
    assert.equal(conf1.status, 200);
    assert.equal(conf1.json.ok, true);
    balanceAfterTopup = conf1.json.balance.availableSeconds;
    assert.equal(balanceAfterTopup, before + 300);

    // 3-c. 동일 주문 중복 승인 요청 -> 멱등하게 무시, 잔액 변화 없음
    const conf2 = await api("/api/payments/confirm", {
      method: "POST",
      body: {
        orderId: paidOrderId,
        providerTxId: ord.json.paymentRequest.providerTxId,
        mockOutcome: "success",
        reportedAmount: ord.json.order.amount,
      },
    });
    assert.equal(conf2.status, 200);
    assert.equal(conf2.json.duplicate, true);
    assert.equal(conf2.json.balance.availableSeconds, balanceAfterTopup);

    // 3-d. 동일 eventId 웹훅 2회 수신 -> 중복 지급 차단
    const evtId = `evt_dup_${Date.now()}`;
    const wh1 = await api("/api/payments/webhook/mock", {
      method: "POST",
      body: { eventId: evtId, eventType: "payment.approved", orderId: paidOrderId },
    });
    const wh2 = await api("/api/payments/webhook/mock", {
      method: "POST",
      body: { eventId: evtId, eventType: "payment.approved", orderId: paidOrderId },
    });
    assert.equal(wh1.status, 200);
    assert.equal(wh2.json.duplicate, true);
    assert.equal((await api("/api/commerce/me")).json.balance.availableSeconds, balanceAfterTopup);
  });

  // 4. 결제 실패 · 사용자 취소 · 결제 중 네트워크 단절 시나리오
  await check("4. 결제 실패 · 사용자 취소 · 결제 중 네트워크 단절 (미지급 검증)", async () => {
    for (const outcome of ["fail", "cancel", "network_disconnect"]) {
      const ord = await api("/api/payments/orders", {
        method: "POST",
        body: { productId: "prod_time_5m", provider: "mock", guardianVerified: true },
      });
      const conf = await api("/api/payments/confirm", {
        method: "POST",
        body: { orderId: ord.json.order.id, mockOutcome: outcome },
      });
      assert.equal(conf.json.ok, false);
    }
    const afterBal = (await api("/api/commerce/me")).json.balance.availableSeconds;
    assert.equal(afterBal, balanceAfterTopup);
  });

  // 5. 환불 및 이용권 회수
  await check("5. 환불 및 미사용 이용권 회수", async () => {
    const ref = await api("/api/payments/refund", {
      method: "POST",
      body: { orderId: paidOrderId, reason: "테스트 환불" },
    });
    assert.equal(ref.status, 200);
    assert.equal(ref.json.ok, true);
    assert.equal(ref.json.revokedSeconds, 300);
    assert.equal(ref.json.balance.availableSeconds, balanceAfterTopup - 300);
  });

  // 6. 구독 등록 · 갱신 · 정기결제 실패 · 해지 · 만료
  await check("6. 구독 등록 · 갱신 · 결제 실패 · 해지 · 만료 전체 라이프사이클", async () => {
    const ord = await api("/api/payments/orders", {
      method: "POST",
      body: { productId: "prod_sub_monthly", provider: "mock", guardianVerified: true },
    });
    const conf = await api("/api/payments/confirm", {
      method: "POST",
      body: { orderId: ord.json.order.id, mockOutcome: "success" },
    });
    assert.equal(conf.json.ok, true);
    const subId = conf.json.subscription.id;
    assert.equal(conf.json.balance.hasPremiumContent, true);
    const balAfterSub = conf.json.balance.availableSeconds;

    // 갱신
    const renew = await api(`/api/payments/subscriptions/${subId}`, {
      method: "POST",
      body: { action: "renew" },
    });
    assert.equal(renew.status, 200);
    assert.equal(renew.json.balance.availableSeconds, balAfterSub + 1200);

    // 정기결제 실패 -> past_due, 추가 지급 없음
    const failSub = await api(`/api/payments/subscriptions/${subId}`, {
      method: "POST",
      body: { action: "fail_renewal" },
    });
    assert.equal(failSub.json.status, "past_due");
    assert.equal(failSub.json.balance.availableSeconds, balAfterSub + 1200);

    // 해지 -> cancel_at_period_end
    const cancelSub = await api(`/api/payments/subscriptions/${subId}`, {
      method: "POST",
      body: { action: "cancel", reason: "테스트 해지" },
    });
    assert.equal(cancelSub.json.subscription.status, "cancel_at_period_end");

    // 만료 -> 잔여 구독 시간 회수
    const expireSub = await api(`/api/payments/subscriptions/${subId}`, {
      method: "POST",
      body: { action: "expire" },
    });
    assert.equal(expireSub.json.expired, true);
    assert.ok(expireSub.json.expiredSeconds >= 2400);
  });

  // 7. 영상통화: 연결 실패/대화 시작 전 0초 차감 + 동시 통화 차단 + 정상 차감 + 중복 차감 방지 + 잔여 시간 소진 차단
  await check("7. 영상통화 미차감·동시통화 방지·차감·중복차감 방지·소진(402)", async () => {
    const callUser = `usr_call_${Date.now()}`;
    const initBal = (await api("/api/commerce/me", { userId: callUser })).json.balance
      .availableSeconds; // default 180s

    // 7-a. 연결 실패 -> 0초 차감
    const connFail = await api("/api/connection-details", {
      method: "POST",
      userId: callUser,
      body: { childName: "서윤", avatarProvider: "anam" },
    });
    assert.equal(connFail.status, 200);
    const failRes = await api(`/api/call-sessions/${connFail.json.callSessionId}/event`, {
      method: "POST",
      userId: callUser,
      body: { event: "failed", reason: "network_error" },
    });
    assert.equal(failRes.json.balance.availableSeconds, initBal);

    // 7-b. 정상 통화 시작 + 동시 통화 시도 차단(409) + 60/30초 경고 + 100초 차감 + 중복 종료 방지
    const conn1 = await api("/api/connection-details", {
      method: "POST",
      userId: callUser,
      body: { childName: "서윤", avatarProvider: "anam" },
    });
    assert.equal(conn1.status, 200);
    const sid = conn1.json.callSessionId;
    await api(`/api/call-sessions/${sid}/event`, {
      method: "POST",
      userId: callUser,
      body: { event: "connected" },
    });
    await api(`/api/call-sessions/${sid}/event`, {
      method: "POST",
      userId: callUser,
      body: { event: "conversation_started" },
    });

    // 동시 통화 차단 확인
    const concurrent = await api("/api/connection-details", {
      method: "POST",
      userId: callUser,
      body: { childName: "서윤" },
    });
    assert.equal(concurrent.status, 409);
    assert.equal(concurrent.json.code, "CONCURRENT_CALL_ACTIVE");

    // 60초 전 / 30초 전 경고 확인
    const hb60 = await api(`/api/call-sessions/${sid}/event`, {
      method: "POST",
      userId: callUser,
      body: { event: "heartbeat", testElapsedOverrideSeconds: initBal - 45 },
    });
    assert.equal(hb60.json.warning, "60s");

    const hb30 = await api(`/api/call-sessions/${sid}/event`, {
      method: "POST",
      userId: callUser,
      body: { event: "heartbeat", testElapsedOverrideSeconds: initBal - 20 },
    });
    assert.equal(hb30.json.warning, "30s");

    // 정상 종료: 전체 소진(initBal초) 차감
    const end1 = await api(`/api/call-sessions/${sid}/event`, {
      method: "POST",
      userId: callUser,
      body: { event: "end", testElapsedOverrideSeconds: initBal },
    });
    assert.equal(end1.json.billedSeconds, initBal);
    assert.equal(end1.json.balance.availableSeconds, 0);

    // 중복 종료 호출 -> 중복 차감 방지
    const end2 = await api(`/api/call-sessions/${sid}/event`, {
      method: "POST",
      userId: callUser,
      body: { event: "end", testElapsedOverrideSeconds: initBal },
    });
    assert.equal(end2.json.alreadySettled, true);
    assert.equal(end2.json.balance.availableSeconds, 0);

    // 잔여 시간 0초 상태에서 통화 시도 -> 402 INSUFFICIENT_BALANCE
    const exhaustedConn = await api("/api/connection-details", {
      method: "POST",
      userId: callUser,
      body: { childName: "서윤" },
    });
    assert.equal(exhaustedConn.status, 402);
    assert.equal(exhaustedConn.json.code, "INSUFFICIENT_BALANCE");
  });

  // 8. 관리자 권한 차단 + 인증 후 상품 가격 변경 + 감사 로그 + PG 미연동 차단
  await check("8. 관리자 무인증 차단(401) · 상품 가격 수정 · 감사 로그 · PG 미설정 차단", async () => {
    const unauth = await api("/api/admin/overview");
    assert.equal(unauth.status, 401);

    const authOv = await api("/api/admin/overview?filter=test", {
      headers: { "x-admin-key": ADMIN_KEY },
    });
    assert.equal(authOv.status, 200);
    assert.ok(authOv.json.metrics.totalApiCostKrw >= 0);

    const upd = await api("/api/admin/products", {
      method: "POST",
      headers: { "x-admin-key": ADMIN_KEY },
      body: {
        id: "prod_time_5m",
        code: "TIME_PACK_5M",
        name: "산타 통화 5분 충전권",
        productType: "one_time_time",
        priceAmount: 3900,
        grantSeconds: 300,
        isActive: true,
      },
    });
    assert.equal(upd.status, 200);

    const afterOv = await api("/api/admin/overview", {
      headers: { "x-admin-key": ADMIN_KEY },
    });
    assert.ok(afterOv.json.auditLogs.some((l) => l.action === "product.update"));

    // PG 미설정 상태에서 PG 주문 차단 확인
    const pgOrd = await api("/api/payments/orders", {
      method: "POST",
      body: { productId: "prod_time_5m", provider: "pg", guardianVerified: true },
    });
    assert.equal(pgOrd.status, 400);
  });

  // 9. 편지 & 어드벤트 API + 구매 복원
  await check("9. 산타 편지 · 어드벤트 캘린더 · 구매 복원 동기화", async () => {
    const ltr = await api("/api/letters", {
      method: "POST",
      body: { childName: "서윤", childAge: "6", childMessage: "선물 받고 싶어요!", theme: "classic" },
    });
    assert.equal(ltr.status, 201);
    assert.ok(ltr.json.letter.santaReply.length > 10);

    const adv = await api("/api/advent", { method: "POST", body: { day: 8 } });
    assert.equal(adv.status, 200);
    assert.ok(adv.json.claimedDays.includes(8));

    const restore = await api("/api/payments/restore", { method: "POST" });
    assert.equal(restore.status, 200);
    assert.equal(restore.json.ok, true);
  });

  console.log(`\nALL ${results.length} REGRESSION & SECURITY CHECKS PASSED!\n`);
}

run().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
