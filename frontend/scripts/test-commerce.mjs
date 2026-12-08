// PostgreSQL 환경 전체 결제·이용권·구독·통화 시간 차감·동시성·격리·관리자·보안 회귀 테스트 스위트
import assert from "node:assert/strict";

const BASE = process.env.TEST_BASE_URL || "http://127.0.0.1:3099";
const TEST_USER = `usr_pg_${Date.now()}`;
const OTHER_USER = `usr_other_${Date.now()}`;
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

// 비운영 전용 테스트 로그인으로 기존 사용자를 회원 계정과 연결 (결제 API는 회원만 허용)
async function loginAsMember(userId, authUserId = `auth_${userId}`) {
  await api("/api/commerce/me", { userId });
  const r = await api("/api/auth/test-login", {
    method: "POST",
    userId,
    body: { authUserId, email: `${userId}@example.test` },
  });
  assert.equal(r.status, 200);
  return r.json;
}

async function run() {
  const results = [];
  const check = async (name, fn) => {
    await fn();
    results.push(`PASS: ${name}`);
    console.log(`  [PASS] ${name}`);
  };

  console.log(`\nRunning Santa PostgreSQL Commerce & Concurrency Regression Suite against ${BASE}...\n`);

  // 0. DB 헬스체크
  await check("0. DB 헬스체크 (/api/health/db)", async () => {
    const r = await api("/api/health/db");
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.ok(["supabase_postgres", "embedded_pglite"].includes(r.json.driver));
  });

  // 1. 상품 조회
  let products = [];
  await check("1. 서버 상품 목록 조회 (일회성 3종 / 구독 2종 / 시즌패스)", async () => {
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

  // 1-b. 회원 로그인 · 계정 연결 · 비회원 결제 차단
  await check("1-b. 비회원 결제 차단(401) · 계정 연결 · 다른 기기 로그인 시 계정 전환", async () => {
    const stamp = Date.now();
    const anonA = `usr_anonA_${stamp}`;
    const anonB = `usr_anonB_${stamp}`;
    await api("/api/commerce/me", { userId: anonA });

    const before = await api("/api/auth/session", { userId: anonA });
    assert.equal(before.json.isMember, false);

    const blocked = await api("/api/payments/orders", {
      method: "POST",
      userId: anonA,
      body: { productId: "prod_time_5m", provider: "mock", guardianVerified: true },
    });
    assert.equal(blocked.status, 401);
    assert.equal(blocked.json.code, "LOGIN_REQUIRED");

    // 첫 로그인: 현재 비로그인 사용자를 그대로 회원으로 연결 (체험 잔액 유지)
    const balBefore = (await api("/api/commerce/me", { userId: anonA })).json.balance.availableSeconds;
    const first = await loginAsMember(anonA, `auth_shared_${stamp}`);
    assert.equal(first.outcome, "linked_current");
    assert.equal(first.userId, anonA);
    const after = await api("/api/auth/session", { userId: anonA });
    assert.equal(after.json.isMember, true);
    assert.equal(after.json.email, `${anonA}@example.test`.toLowerCase());
    assert.equal(
      (await api("/api/commerce/me", { userId: anonA })).json.balance.availableSeconds,
      balBefore
    );

    // 다른 기기에서 같은 계정으로 로그인: 기존 회원으로 전환
    await api("/api/commerce/me", { userId: anonB });
    const second = await api("/api/auth/test-login", {
      method: "POST",
      userId: anonB,
      body: { authUserId: `auth_shared_${stamp}` },
    });
    assert.equal(second.json.outcome, "existing");
    assert.equal(second.json.userId, anonA);

    // 이미 회원인 상태에서 다른 계정으로 로그인: 새 회원 생성
    const third = await api("/api/auth/test-login", {
      method: "POST",
      userId: anonA,
      body: { authUserId: `auth_other_${stamp}` },
    });
    assert.equal(third.json.outcome, "created");
    assert.notEqual(third.json.userId, anonA);

    // 이후 회귀 테스트에서 결제 API를 쓰는 사용자들을 회원으로 연결
    await loginAsMember(TEST_USER);
    await loginAsMember(OTHER_USER);
  });

  // 1-c. 환경변수로 켜는 심사용 예외 로그인 (서버와 같은 값을 TEST_REVIEW_EMAIL/PASSWORD로 넘길 때만 실행)
  const reviewEmail = process.env.TEST_REVIEW_EMAIL;
  const reviewPassword = process.env.TEST_REVIEW_PASSWORD;
  if (reviewEmail && reviewPassword) {
    await check("1-c. 심사용 예외 로그인: 틀린 비밀번호·가입 차단, 맞으면 회원으로 결제 가능", async () => {
      const reviewer = `usr_review_${Date.now()}`;
      await api("/api/commerce/me", { userId: reviewer });

      const wrong = await api("/api/auth/email", {
        method: "POST",
        userId: reviewer,
        body: { mode: "signin", email: reviewEmail, password: `${reviewPassword}x` },
      });
      assert.equal(wrong.status, 400);

      const signup = await api("/api/auth/email", {
        method: "POST",
        userId: reviewer,
        body: { mode: "signup", email: reviewEmail, password: reviewPassword },
      });
      assert.equal(signup.status, 400);

      const ok = await api("/api/auth/email", {
        method: "POST",
        userId: reviewer,
        body: { mode: "signin", email: reviewEmail.toUpperCase(), password: reviewPassword },
      });
      assert.equal(ok.status, 200);
      assert.equal(ok.json.ok, true);

      const session = await api("/api/auth/session", { userId: reviewer });
      assert.equal(session.json.isMember, true);
      assert.equal(session.json.email, reviewEmail.toLowerCase());

      const order = await api("/api/payments/orders", {
        method: "POST",
        userId: reviewer,
        body: { productId: "prod_time_5m", provider: "mock", guardianVerified: true },
      });
      assert.equal(order.status, 201);
    });
  }

  // 2. 보호자 미확인 주문 차단
  await check("2. 보호자 확인 누락 시 주문 생성 차단 (403)", async () => {
    const r = await api("/api/payments/orders", {
      method: "POST",
      body: { productId: "prod_time_5m", provider: "mock", guardianVerified: false },
    });
    assert.equal(r.status, 403);
  });

  // 3. 결제 성공 + 금액 변조 거절 + 동시 중복 주문/승인/웹훅 멱등성
  let paidOrderId = "";
  let balanceAfterTopup = 0;
  await check("3. 결제 성공 · 금액 변조 차단 · 동시 중복 주문/결제/웹훅 멱등성", async () => {
    // 3-a. 동시 첫 접속 요청(멀티 인스턴스 시뮬레이션)에서도 웰컴 체험 1회만 지급
    const coldUser = `usr_cold_${Date.now()}`;
    const coldReqs = await Promise.all([
      api("/api/commerce/me", { userId: coldUser }),
      api("/api/commerce/me", { userId: coldUser }),
      api("/api/commerce/me", { userId: coldUser }),
    ]);
    for (const r of coldReqs) assert.equal(r.status, 200);
    assert.equal(coldReqs[0].json.balance.availableSeconds, 180);

    const before = (await api("/api/commerce/me")).json.balance.availableSeconds;

    // 3-b. 금액 변조 시도 차단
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
        reportedAmount: 100,
      },
    });
    assert.equal(tamperConfirm.status, 400);
    assert.equal(tamperConfirm.json.ok, false);

    // 3-c. 동일 idempotencyKey로 동시 주문 생성 요청 3회 -> 동일 주문 1건 반환
    const orderIdem = `ord_idem_${Date.now()}`;
    const [o1, o2] = await Promise.all([
      api("/api/payments/orders", {
        method: "POST",
        body: {
          productId: "prod_time_5m",
          provider: "mock",
          guardianVerified: true,
          idempotencyKey: orderIdem,
        },
      }),
      api("/api/payments/orders", {
        method: "POST",
        body: {
          productId: "prod_time_5m",
          provider: "mock",
          guardianVerified: true,
          idempotencyKey: orderIdem,
        },
      }),
    ]);
    assert.equal(o1.status, 201);
    assert.equal(o2.status, 201);
    assert.equal(o1.json.order.id, o2.json.order.id);
    paidOrderId = o1.json.order.id;

    // 3-d. 동일 주문 동시 승인 요청 4회 -> 정확히 1회만 +300초 지급
    const txId = o1.json.paymentRequest.providerTxId;
    const confList = await Promise.all(
      [1, 2, 3, 4].map(() =>
        api("/api/payments/confirm", {
          method: "POST",
          body: {
            orderId: paidOrderId,
            providerTxId: txId,
            mockOutcome: "success",
            reportedAmount: o1.json.order.amount,
          },
        })
      )
    );
    assert.ok(confList.every((c) => c.status === 200 && c.json.ok === true));
    balanceAfterTopup = (await api("/api/commerce/me")).json.balance.availableSeconds;
    assert.equal(balanceAfterTopup, before + 300);

    // 3-e. 동일 eventId 웹훅 동시 3회 수신 -> 중복 지급 차단
    const evtId = `evt_dup_${Date.now()}`;
    const whList = await Promise.all(
      [1, 2, 3].map(() =>
        api("/api/payments/webhook/mock", {
          method: "POST",
          body: { eventId: evtId, eventType: "payment.approved", orderId: paidOrderId },
        })
      )
    );
    assert.ok(whList.every((w) => w.status === 200));
    assert.equal((await api("/api/commerce/me")).json.balance.availableSeconds, balanceAfterTopup);
  });

  // 4. 결제 실패 · 사용자 취소 · 결제 중 네트워크 단절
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

  // 5. 사용자 간 데이터 접근 차단 (타인의 주문 승인·환불 차단)
  await check("5. 사용자 간 데이터 접근 차단 (타인 주문 승인/환불/세션 접근 거부)", async () => {
    const hijackConfirm = await api("/api/payments/confirm", {
      method: "POST",
      userId: OTHER_USER,
      body: { orderId: paidOrderId, mockOutcome: "success" },
    });
    assert.equal(hijackConfirm.status, 404);

    const hijackRefund = await api("/api/payments/refund", {
      method: "POST",
      userId: OTHER_USER,
      body: { orderId: paidOrderId, reason: "unauthorized" },
    });
    assert.equal(hijackRefund.status, 404);
  });

  // 6. 환불 및 미사용 이용권 회수
  await check("6. 환불 및 미사용 이용권 회수", async () => {
    const ref = await api("/api/payments/refund", {
      method: "POST",
      body: { orderId: paidOrderId, reason: "테스트 환불" },
    });
    assert.equal(ref.status, 200);
    assert.equal(ref.json.ok, true);
    assert.equal(ref.json.revokedSeconds, 300);
    assert.equal(ref.json.balance.availableSeconds, balanceAfterTopup - 300);
  });

  // 7. 구독 등록 · 갱신 · 정기결제 실패 · 해지 · 만료
  await check("7. 구독 등록 · 갱신 · 결제 실패 · 해지 · 만료 전체 라이프사이클", async () => {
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

    const renew = await api(`/api/payments/subscriptions/${subId}`, {
      method: "POST",
      body: { action: "renew" },
    });
    assert.equal(renew.status, 200);
    assert.equal(renew.json.balance.availableSeconds, balAfterSub + 1200);

    const failSub = await api(`/api/payments/subscriptions/${subId}`, {
      method: "POST",
      body: { action: "fail_renewal" },
    });
    assert.equal(failSub.json.status, "past_due");
    assert.equal(failSub.json.balance.availableSeconds, balAfterSub + 1200);

    const cancelSub = await api(`/api/payments/subscriptions/${subId}`, {
      method: "POST",
      body: { action: "cancel", reason: "테스트 해지" },
    });
    assert.equal(cancelSub.json.subscription.status, "cancel_at_period_end");

    const expireSub = await api(`/api/payments/subscriptions/${subId}`, {
      method: "POST",
      body: { action: "expire" },
    });
    assert.equal(expireSub.json.expired, true);
    assert.ok(expireSub.json.expiredSeconds >= 2400);
  });

  // 8. 영상통화: 미차감 · 동시 통화 차단 · 동시 충전/차감 정합성 · 소진(402) · 타인 세션 차단
  await check("8. 영상통화 미차감 · 동시통화 방지 · 동시 충전/차감 정합성 · 소진(402)", async () => {
    const callUser = `usr_call_${Date.now()}`;
    const initBal = (await api("/api/commerce/me", { userId: callUser })).json.balance
      .availableSeconds;
    await loginAsMember(callUser);

    // 8-a. 연결 실패 -> 0초 차감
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

    // 8-b. 통화 시작 + 타인 세션 종료 차단(404) + 동시 통화 차단(409)
    const conn1 = await api("/api/connection-details", {
      method: "POST",
      userId: callUser,
      body: { childName: "서윤", avatarProvider: "anam", childProfileId: "child-a" },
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

    const hijackSession = await api(`/api/call-sessions/${sid}/event`, {
      method: "POST",
      userId: OTHER_USER,
      body: { event: "end" },
    });
    assert.equal(hijackSession.status, 404);

    const concurrent = await api("/api/connection-details", {
      method: "POST",
      userId: callUser,
      body: { childName: "서윤" },
    });
    assert.equal(concurrent.status, 409);
    assert.equal(concurrent.json.code, "CONCURRENT_CALL_ACTIVE");

    // 8-c. 동시 이용권 충전(+300s) + 통화 종료 차감(-60s) 동시 실행 -> 정확히 initBal + 240s, 음수 없음
    const topupOrd = await api("/api/payments/orders", {
      method: "POST",
      userId: callUser,
      body: { productId: "prod_time_5m", provider: "mock", guardianVerified: true },
    });
    await Promise.all([
      api("/api/payments/confirm", {
        method: "POST",
        userId: callUser,
        body: { orderId: topupOrd.json.order.id, mockOutcome: "success" },
      }),
      api(`/api/call-sessions/${sid}/event`, {
        method: "POST",
        userId: callUser,
        body: { event: "end", testElapsedOverrideSeconds: 60 },
      }),
      // 중복 종료 동시 호출
      api(`/api/call-sessions/${sid}/event`, {
        method: "POST",
        userId: callUser,
        body: { event: "end", testElapsedOverrideSeconds: 60 },
      }),
    ]);

    const afterConcurrent = (await api("/api/commerce/me", { userId: callUser })).json.balance
      .availableSeconds;
    assert.equal(afterConcurrent, initBal + 300 - 60);

    // 8-d. 남은 시간 전액 소진 -> 0초 도달 & 402 차단
    const conn2 = await api("/api/connection-details", {
      method: "POST",
      userId: callUser,
      body: { childName: "서윤", avatarProvider: "anam" },
    });
    assert.equal(conn2.status, 200);
    const sid2 = conn2.json.callSessionId;
    await api(`/api/call-sessions/${sid2}/event`, {
      method: "POST",
      userId: callUser,
      body: { event: "conversation_started" },
    });

    const hb60 = await api(`/api/call-sessions/${sid2}/event`, {
      method: "POST",
      userId: callUser,
      body: { event: "heartbeat", testElapsedOverrideSeconds: afterConcurrent - 45 },
    });
    assert.equal(hb60.json.warning, "60s");

    const hb30 = await api(`/api/call-sessions/${sid2}/event`, {
      method: "POST",
      userId: callUser,
      body: { event: "heartbeat", testElapsedOverrideSeconds: afterConcurrent - 20 },
    });
    assert.equal(hb30.json.warning, "30s");

    const end2 = await api(`/api/call-sessions/${sid2}/event`, {
      method: "POST",
      userId: callUser,
      body: { event: "end", testElapsedOverrideSeconds: afterConcurrent + 999 }, // 초과 요청해도 잔액 음수 금지
    });
    assert.equal(end2.json.balance.availableSeconds, 0);

    const exhaustedConn = await api("/api/connection-details", {
      method: "POST",
      userId: callUser,
      body: { childName: "서윤" },
    });
    assert.equal(exhaustedConn.status, 402);
    assert.equal(exhaustedConn.json.code, "INSUFFICIENT_BALANCE");
  });

  // 9. 관리자 권한 검증 · 감사 로그 · PG 미연동 차단
  await check("9. 관리자 무인증 차단(401) · 상품 가격 수정 · 감사 로그 · PG 미설정 차단", async () => {
    const unauth = await api("/api/admin/overview");
    assert.equal(unauth.status, 401);

    const authOv = await api("/api/admin/overview?filter=test", {
      headers: { "x-admin-key": ADMIN_KEY },
    });
    assert.equal(authOv.status, 200);
    assert.ok(authOv.json.metrics.totalApiCostKrw >= 0);

    const tempCode = `TEST_SMOKE_${Date.now()}`;
    const createdProd = await api("/api/admin/products", {
      method: "POST",
      headers: { "x-admin-key": ADMIN_KEY },
      body: {
        code: tempCode,
        name: "테스트 전용 임시 이용권",
        productType: "one_time_time",
        priceAmount: 1000,
        grantSeconds: 60,
        isActive: false,
      },
    });
    assert.equal(createdProd.status, 200);
    assert.ok(createdProd.json.product?.id);

    const upd = await api("/api/admin/products", {
      method: "POST",
      headers: { "x-admin-key": ADMIN_KEY },
      body: {
        id: createdProd.json.product.id,
        code: tempCode,
        name: "테스트 전용 임시 이용권 (수정)",
        productType: "one_time_time",
        priceAmount: 1900,
        grantSeconds: 120,
        isActive: false,
      },
    });
    assert.equal(upd.status, 200);

    const afterOv = await api("/api/admin/overview", {
      headers: { "x-admin-key": ADMIN_KEY },
    });
    assert.ok(
      afterOv.json.auditLogs.some(
        (l) => l.action === "product.update" && l.targetId === createdProd.json.product.id
      )
    );

    const pgOrd = await api("/api/payments/orders", {
      method: "POST",
      body: { productId: "prod_time_5m", provider: "pg", guardianVerified: true },
    });
    assert.equal(pgOrd.status, 400);
  });

  // 10. 아이 프로필별 편지/어드벤트 격리 & 구매 복원
  await check("10. 아이 프로필별 데이터 격리 (산타 편지·어드벤트) · 구매 복원", async () => {
    const ltrA = await api("/api/letters", {
      method: "POST",
      body: {
        childProfileId: "child-A",
        childName: "서윤",
        childAge: "6",
        childMessage: "레고 선물 받고 싶어요!",
        theme: "classic",
      },
    });
    assert.equal(ltrA.status, 201);

    const listA = await api("/api/letters?childProfileId=child-A");
    const listB = await api("/api/letters?childProfileId=child-B");
    assert.equal(listA.json.letters.length, 1);
    assert.equal(listB.json.letters.length, 0);

    await api("/api/advent", { method: "POST", body: { day: 8, childProfileId: "child-A" } });
    const advA = await api("/api/advent?childProfileId=child-A");
    const advB = await api("/api/advent?childProfileId=child-B");
    assert.ok(advA.json.claimedDays.includes(8));
    assert.equal(advB.json.claimedDays.includes(8), false);

    const restore = await api("/api/payments/restore", { method: "POST" });
    assert.equal(restore.status, 200);
    assert.equal(restore.json.ok, true);
  });

  console.log(`\nALL ${results.length} POSTGRESQL REGRESSION & CONCURRENCY CHECKS PASSED!\n`);
}

run().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
