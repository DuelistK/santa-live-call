// PostgreSQL 환경 전체 결제·이용권·구독·통화 시간 차감·동시성·격리·관리자·보안 회귀 테스트 스위트
import assert from "node:assert/strict";

const BASE = process.env.TEST_BASE_URL || "http://127.0.0.1:3099";
const TEST_USER = `usr_pg_${Date.now()}`;
const OTHER_USER = `usr_other_${Date.now()}`;
const ADMIN_KEY = process.env.ADMIN_ACCESS_KEY || "santa-admin-dev-2026";

async function api(path, opts = {}) {
  const headers = {
    "Content-Type": "application/json",
    // cookie를 직접 넘길 때는 테스트 사용자 헤더를 빼야 서버가 쿠키 세션을 쓴다
    ...(opts.cookie ? { Cookie: opts.cookie } : { "x-santa-test-user-id": opts.userId || TEST_USER }),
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
  const setCookie = res.headers.get("set-cookie") || "";
  const sessionCookie = setCookie.match(/santa_uid_session=[^;]+/)?.[0] || null;
  return { status: res.status, ok: res.ok, json, sessionCookie };
}

// 비운영 전용 테스트 로그인으로 기존 사용자를 회원 계정과 연결 (결제 API는 회원만 허용)
// 서버의 WELCOME_TRIAL_SECONDS와 같은 값 (기본 0 = 무료 체험 없음)
const TRIAL = Number(process.env.TEST_WELCOME_TRIAL_SECONDS || 0);

async function loginAsMember(userId, authUserId = `auth_${userId}`) {
  await api("/api/commerce/me", { userId });
  const r = await api("/api/auth/test-login", {
    method: "POST",
    userId,
    body: { authUserId, email: `${userId}@example.test` },
  });
  assert.equal(r.status, 200);
  // 가입 시 받는 이용약관 동의 (결제 API는 동의 기록이 있는 회원만 허용)
  const t = await api("/api/auth/terms", {
    method: "POST",
    userId,
    body: { adultGuardian: true, agreeTerms: true },
  });
  assert.equal(t.status, 200);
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
  await check("1. 서버 상품 목록 조회 (출시 가격 일회성 3종 / 구독 2종 / 시즌 패스 판매 중지)", async () => {
    const r = await api("/api/commerce/products");
    assert.equal(r.status, 200);
    products = r.json.products;
    assert.ok(products.length >= 5); // 일회성 3종 + 구독 2종 (구독은 화면에서만 숨김)
    // 005·006·015 출시 가격표: 5분 5,900 · 10분 9,900 · 30분 23,900원, 유효기간 모두 90일 통일, 3회권·15분권은 판매 중지
    const lineup = {
      prod_time_5m: [5900, 300, 90],
      prod_time_10m: [9900, 600, 90],
      prod_time_30m: [23900, 1800, 90],
    };
    for (const [id, [price, seconds, days]] of Object.entries(lineup)) {
      const p = products.find((x) => x.id === id);
      assert.ok(p, `${id} 판매 중`);
      assert.equal(p.priceAmount, price);
      assert.equal(p.grantSeconds, seconds);
      assert.equal(p.validityDays, days);
      // 009: 편지 5분 1통 · 10분 2통 · 30분 3통, 편지지 등급 0 · 1 · 2
      const letterSpec = { prod_time_5m: [1, 0], prod_time_10m: [2, 1], prod_time_30m: [3, 2] }[id];
      assert.equal(p.grantLetterCount, letterSpec[0]);
      assert.equal(p.letterThemeRank, letterSpec[1]);
      assert.equal(p.productType, "one_time_time");
    }
    assert.ok(!products.some((p) => p.id === "prod_count_3" || p.id === "prod_split_15m"));
    assert.ok(products.some((p) => p.productType === "subscription"));
    // 시즌 패스는 판매 중지, 그 혜택(프리미엄)은 10분·30분권 특전으로 이동
    assert.ok(!products.some((p) => p.productType === "season_pass"));
    assert.equal(products.find((p) => p.id === "prod_time_5m").premiumContent, false);
    assert.equal(products.find((p) => p.id === "prod_time_10m").premiumContent, true);
    assert.equal(products.find((p) => p.id === "prod_time_30m").premiumContent, true);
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

    // 비로그인 사용자는 체험 시간이 없고, 통화를 시도하면 로그인 안내(LOGIN_REQUIRED_FOR_CALL)를 받음
    const balBefore = (await api("/api/commerce/me", { userId: anonA })).json.balance.availableSeconds;
    assert.equal(balBefore, 0);
    const guestCall = await api("/api/connection-details", {
      method: "POST",
      userId: anonA,
      body: { childName: "체험", childAge: "6", childProfileId: "default" },
    });
    assert.equal(guestCall.status, 402);
    assert.equal(guestCall.json.code, "LOGIN_REQUIRED_FOR_CALL");

    // 로그인 상태·상품 목록 조회만으로는 사용자가 생기지 않음 (로그인하면 기존 행 연결이 아니라 새로 생성)
    const ghost = `usr_ghost_${stamp}`;
    assert.equal((await api("/api/auth/session", { userId: ghost })).status, 200);
    assert.equal((await api("/api/commerce/products", { userId: ghost })).status, 200);
    const ghostLogin = await api("/api/auth/test-login", {
      method: "POST",
      userId: ghost,
      body: { authUserId: `auth_ghost_${stamp}` },
    });
    assert.equal(ghostLogin.json.outcome, "created");

    // 첫 로그인: 현재 비로그인 사용자를 그대로 회원으로 연결하고 체험 시간(설정 시)을 계정당 한 번 지급
    const first = await loginAsMember(anonA, `auth_shared_${stamp}`);
    assert.equal(first.outcome, "linked_current");
    assert.equal(first.userId, anonA);
    const after = await api("/api/auth/session", { userId: anonA });
    assert.equal(after.json.isMember, true);
    assert.equal(after.json.email, `${anonA}@example.test`.toLowerCase());
    assert.equal(
      (await api("/api/commerce/me", { userId: anonA })).json.balance.availableSeconds,
      TRIAL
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
    // 같은 계정으로 다시 로그인해도 체험 시간은 다시 주지 않음
    assert.equal(
      (await api("/api/commerce/me", { userId: anonA })).json.balance.availableSeconds,
      TRIAL
    );

    // 이미 회원인 상태에서 다른 계정으로 로그인: 새 회원 생성
    const third = await api("/api/auth/test-login", {
      method: "POST",
      userId: anonA,
      body: { authUserId: `auth_other_${stamp}` },
    });
    assert.equal(third.json.outcome, "created");
    assert.notEqual(third.json.userId, anonA);
    assert.equal(
      (await api("/api/commerce/me", { userId: third.json.userId })).json.balance.availableSeconds,
      TRIAL
    );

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

      // 처음이면 지금 사용자를 회원으로 바꾸고, 이미 있는 계정이면 그 계정으로 세션을 바꾼다 (쿠키로 확인)
      assert.ok(ok.sessionCookie, "로그인 응답이 세션 쿠키를 내려줘야 한다");
      const session = await api("/api/auth/session", { cookie: ok.sessionCookie });
      assert.equal(session.json.isMember, true);
      assert.equal(session.json.email, reviewEmail.toLowerCase());

      const order = await api("/api/payments/orders", {
        method: "POST",
        cookie: ok.sessionCookie,
        body: { productId: "prod_time_5m", provider: "mock", guardianVerified: true },
      });
      assert.equal(order.status, 201);
    });
  }

  // 2. 보호자 미확인 주문 차단
  await check("1-c. 회원 가입 약관 동의 (이메일 가입 동의 필수 · 동의 없는 회원 결제·편지·통화 차단 · 버전 기록 · 중복 동의 멱등)", async () => {
    const prod = products.find((p) => p.id === "prod_time_5m");
    // 이메일 가입은 만 19세 이상 보호자 확인과 약관 동의 없이는 Supabase로 보내지 않는다
    const signup = await api("/api/auth/email", {
      method: "POST",
      body: { mode: "signup", email: "terms.check@example.test", password: "password123", next: "/store" },
    });
    assert.equal(signup.status, 400);
    assert.equal(signup.json.code, "TERMS_AGREEMENT_REQUIRED");

    const uid = `terms_${Date.now()}`;
    await api("/api/commerce/me", { userId: uid });
    // 비회원은 동의를 기록할 수 없다
    const guest = await api("/api/auth/terms", { method: "POST", userId: uid, body: { adultGuardian: true, agreeTerms: true } });
    assert.equal(guest.status, 401);

    const login = await api("/api/auth/test-login", {
      method: "POST",
      userId: uid,
      body: { authUserId: `auth_${uid}`, email: `${uid}@example.test` },
    });
    assert.equal(login.status, 200);
    const before = await api("/api/auth/session", { userId: uid });
    assert.equal(before.json.isMember, true);
    assert.equal(before.json.termsAgreed, false);

    // 동의 기록이 없는 회원(기존 회원 포함)은 주문을 만들 수 없다
    const blocked = await api("/api/payments/orders", {
      method: "POST",
      userId: uid,
      body: { productId: prod.id, provider: "mock", guardianVerified: true, idempotencyKey: `terms_${uid}` },
    });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.json.code, "TERMS_AGREEMENT_REQUIRED");
    // 편지도 동의 전에는 쓰지 못한다
    const letterBlocked = await api("/api/letters", {
      method: "POST",
      userId: uid,
      body: { childProfileId: "default", childName: "서준", childAge: "6", childMessage: "안녕하세요", theme: "classic" },
    });
    assert.equal(letterBlocked.status, 403);
    assert.equal(letterBlocked.json.code, "TERMS_AGREEMENT_REQUIRED");
    // 실제 통화(LiveKit 설정 시)도 동의 전에는 발급하지 않는다 (데모 모드는 밖으로 보내지 않아 제외)
    const callBlocked = await api("/api/connection-details", {
      method: "POST",
      userId: uid,
      body: { childName: "서준", childProfileId: "default" },
    });
    if (callBlocked.json?.demoMode !== true) {
      assert.equal(callBlocked.status, 403);
      assert.equal(callBlocked.json.code, "TERMS_AGREEMENT_REQUIRED");
    }

    // 나이 확인이나 약관 동의 중 하나라도 빠지면 기록하지 않는다
    const partial = await api("/api/auth/terms", { method: "POST", userId: uid, body: { agreeTerms: true } });
    assert.equal(partial.status, 400);

    const ok1 = await api("/api/auth/terms", { method: "POST", userId: uid, body: { adultGuardian: true, agreeTerms: true } });
    assert.equal(ok1.status, 200);
    assert.ok(ok1.json.termsVersion);
    const ok2 = await api("/api/auth/terms", { method: "POST", userId: uid, body: { adultGuardian: true, agreeTerms: true } });
    assert.equal(ok2.status, 200);
    const after = await api("/api/auth/session", { userId: uid });
    assert.equal(after.json.termsAgreed, true);


    const allowed = await api("/api/payments/orders", {
      method: "POST",
      userId: uid,
      body: { productId: prod.id, provider: "mock", guardianVerified: true, idempotencyKey: `terms2_${uid}` },
    });
    assert.equal(allowed.status, 201);
  });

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
    // 3-a. 동시 첫 접속 요청(멀티 인스턴스 시뮬레이션)에서도 사용자는 하나만 생기고 체험 시간은 없음.
    //      이어서 같은 계정으로 동시에 로그인해도 체험 시간은 한 번만 지급
    const coldUser = `usr_cold_${Date.now()}`;
    const coldReqs = await Promise.all([
      api("/api/commerce/me", { userId: coldUser }),
      api("/api/commerce/me", { userId: coldUser }),
      api("/api/commerce/me", { userId: coldUser }),
    ]);
    for (const r of coldReqs) assert.equal(r.status, 200);
    assert.equal(coldReqs[0].json.balance.availableSeconds, 0);
    await Promise.all(
      [1, 2, 3].map(() =>
        api("/api/auth/test-login", {
          method: "POST",
          userId: coldUser,
          body: { authUserId: `auth_${coldUser}` },
        })
      )
    );
    assert.equal(
      (await api("/api/commerce/me", { userId: coldUser })).json.balance.availableSeconds,
      TRIAL
    );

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

  // 6. 환불 신청 접수 → 관리자 승인 및 미사용 이용권 회수 (즉시 자동 환불 차단 검증)
  await check("6. 환불 신청 접수 → 관리자 승인·회수 및 중복 접수 차단", async () => {
    const preview = await api(`/api/payments/refund?orderId=${paidOrderId}`);
    assert.equal(preview.status, 200);
    assert.equal(preview.json.unusedRatio, 1);
    assert.equal(preview.json.refundAmount, preview.json.orderAmount);

    // 6-1. 보호자 요청은 즉시 자동 환불되지 않고 'requested' 상태로 접수된다
    const req = await api("/api/payments/refund", {
      method: "POST",
      body: { orderId: paidOrderId, reason: "테스트 환불" },
    });
    assert.equal(req.status, 200);
    assert.equal(req.json.ok, true);
    assert.equal(req.json.status, "requested");
    assert.equal(req.json.duplicate, false);
    assert.ok(req.json.refundId);

    // 접수 단계에서는 이용권 시간이 아직 회수되지 않아야 한다
    const beforeApprove = (await api("/api/commerce/me")).json.balance;
    assert.equal(beforeApprove.availableSeconds, balanceAfterTopup);

    // 같은 주문 재신청은 중복 접수로 처리된다
    const reqAgain = await api("/api/payments/refund", {
      method: "POST",
      body: { orderId: paidOrderId, reason: "테스트 환불 재요청" },
    });
    assert.equal(reqAgain.status, 200);
    assert.equal(reqAgain.json.status, "requested");
    assert.equal(reqAgain.json.duplicate, true);

    // 비관리자는 /api/admin/refunds 호출 불가 (401)
    const unauth = await api("/api/admin/refunds", {
      method: "POST",
      body: { refundId: req.json.refundId, action: "approve" },
    });
    assert.equal(unauth.status, 401);

    // 6-2. 관리자가 /api/admin/refunds로 반려하면 결제와 이용권이 그대로 유지된다
    const rejected = await api("/api/admin/refunds", {
      method: "POST",
      headers: { "x-admin-key": ADMIN_KEY },
      body: { refundId: req.json.refundId, action: "reject", adminNote: "테스트 반려" },
    });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.json.ok, true);
    assert.equal(rejected.json.refund.status, "rejected");
    const afterReject = (await api("/api/commerce/me")).json.balance;
    assert.equal(afterReject.availableSeconds, balanceAfterTopup);

    // 6-3. 반려 후 다시 환불 신청 → 관리자가 승인하면 비로소 환불 및 이용권 회수가 실행된다
    const req2 = await api("/api/payments/refund", {
      method: "POST",
      body: { orderId: paidOrderId, reason: "재신청 테스트" },
    });
    assert.equal(req2.status, 200);
    assert.equal(req2.json.status, "requested");
    assert.equal(req2.json.duplicate, false);

    const approved = await api("/api/admin/refunds", {
      method: "POST",
      headers: { "x-admin-key": ADMIN_KEY },
      body: { refundId: req2.json.refundId, action: "approve" },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.json.ok, true);
    assert.equal(approved.json.revokedSeconds, 300);
    assert.equal(approved.json.refundAmount, preview.json.orderAmount);
    assert.equal(approved.json.balance.availableSeconds, balanceAfterTopup - 300);

    // 이미 완료된 환불 건을 관리자가 재승인하면 중복으로 안전하게 무시된다
    const approvedAgain = await api("/api/admin/refunds", {
      method: "POST",
      headers: { "x-admin-key": ADMIN_KEY },
      body: { refundId: req2.json.refundId, action: "approve" },
    });
    assert.equal(approvedAgain.status, 200);
    assert.equal(approvedAgain.json.duplicate, true);
  });

  // 6-b. PG(상점관리자)에서 직접 취소된 결제를 웹훅으로 맞춘다: 부분 취소 → 비율만큼 회수, 전액 취소 → 환불 처리
  await check("6-b. PG 직접 취소 동기화 (부분 취소 비율 회수 · 전액 취소 · 중복 웹훅 무시)", async () => {
    const syncUser = `usr_cancel_${Date.now()}`;
    await loginAsMember(syncUser);
    const ord = await api("/api/payments/orders", {
      method: "POST",
      userId: syncUser,
      body: { productId: "prod_time_5m", provider: "mock", guardianVerified: true },
    });
    const conf = await api("/api/payments/confirm", {
      method: "POST",
      userId: syncUser,
      body: { orderId: ord.json.order.id, mockOutcome: "success", reportedAmount: ord.json.order.amount },
    });
    assert.equal(conf.json.ok, true);
    const amount = ord.json.order.amount;
    const paidBal = conf.json.balance.availableSeconds;

    const half = Math.floor(amount / 2);
    const partial = await api("/api/payments/webhook/mock", {
      method: "POST",
      userId: syncUser,
      body: { eventId: `evt_pc_${Date.now()}`, eventType: "payment.cancelled", orderId: ord.json.order.id, cancelledAmount: half },
    });
    assert.equal(partial.status, 200);
    const afterPartial = (await api("/api/commerce/me", { userId: syncUser })).json;
    assert.equal(afterPartial.balance.availableSeconds, paidBal - Math.ceil(300 * (half / amount)));
    const ordAfterPartial = afterPartial.orders.find((o) => o.id === ord.json.order.id);
    assert.equal(ordAfterPartial.status, "paid");

    // 남은 금액 기준 예상 환불액은 이미 돌려준 금액을 넘지 않는다
    const preview = await api(`/api/payments/refund?orderId=${ord.json.order.id}`, { userId: syncUser });
    assert.ok(preview.json.refundAmount <= amount - half);

    const fullEvt = `evt_fc_${Date.now()}`;
    const full = await api("/api/payments/webhook/mock", {
      method: "POST",
      userId: syncUser,
      body: { eventId: fullEvt, eventType: "payment.cancelled", orderId: ord.json.order.id, cancelledAmount: amount },
    });
    assert.equal(full.status, 200);
    const afterFull = (await api("/api/commerce/me", { userId: syncUser })).json;
    assert.equal(afterFull.balance.availableSeconds, paidBal - 300);
    assert.equal(afterFull.orders.find((o) => o.id === ord.json.order.id).status, "refunded");

    const dup = await api("/api/payments/webhook/mock", {
      method: "POST",
      userId: syncUser,
      body: { eventId: `evt_fc2_${Date.now()}`, eventType: "payment.cancelled", orderId: ord.json.order.id, cancelledAmount: amount },
    });
    assert.equal(dup.status, 200);
    assert.equal((await api("/api/commerce/me", { userId: syncUser })).json.balance.availableSeconds, paidBal - 300);
  });

  // 6-c. 10분 이상 이용권의 프리미엄 특전: 구매하면 열리고, 환불하면 통화 시간과 함께 회수
  await check("6-c. 10분권 프리미엄 특전 지급 · 5분권 미지급 · 환불 시 특전 회수", async () => {
    const u = `usr_prem_${Date.now()}`;
    await loginAsMember(u);
    const buy = async (productId) => {
      const ord = await api("/api/payments/orders", {
        method: "POST",
        userId: u,
        body: { productId, provider: "mock", guardianVerified: true },
      });
      assert.equal(ord.status, 201);
      const paid = await api("/api/payments/confirm", {
        method: "POST",
        userId: u,
        body: { orderId: ord.json.order.id, mockOutcome: "success" },
      });
      assert.equal(paid.status, 200);
      return ord.json.order.id;
    };
    await buy("prod_time_5m");
    let me = (await api("/api/commerce/me", { userId: u })).json.balance;
    assert.equal(me.hasPremiumContent, false);

    const orderId = await buy("prod_time_10m");
    me = (await api("/api/commerce/me", { userId: u })).json.balance;
    assert.equal(me.hasPremiumContent, true);
    assert.equal(me.availableSeconds, TRIAL + 300 + 600);

    const refReq = await api("/api/payments/refund", {
      method: "POST",
      userId: u,
      body: { orderId, reason: "특전 회수 테스트" },
    });
    assert.equal(refReq.status, 200);
    assert.equal(refReq.json.status, "requested");
    const ref = await api("/api/admin/refunds", {
      method: "POST",
      headers: { "x-admin-key": ADMIN_KEY },
      body: { refundId: refReq.json.refundId, action: "approve" },
    });
    assert.equal(ref.status, 200);
    assert.equal(ref.json.refundAmount, 9900);
    me = (await api("/api/commerce/me", { userId: u })).json.balance;
    assert.equal(me.hasPremiumContent, false);
    assert.equal(me.availableSeconds, TRIAL + 300);
  });

  // 6-d. 산타 편지는 이용권에 든 횟수만큼 쓰고, 편지지는 등급이 맞아야 하며, 환불하면 남은 편지도 회수된다
  await check("6-d. 산타 편지 유료화 (횟수 차감 · 0통 거절 · 편지지 등급 · 환불 회수 · 비회원 거절)", async () => {
    const guest = `usr_letter_guest_${Date.now()}`;
    const guestPost = await api("/api/letters", {
      method: "POST",
      userId: guest,
      body: { childName: "서준", childAge: "6", childMessage: "산타할아버지 안녕하세요" },
    });
    assert.equal(guestPost.status, 401);
    const guestGet = await api("/api/letters", { userId: guest });
    assert.equal(guestGet.status, 200);
    assert.equal(guestGet.json.availableLetters, 0);

    const u = `usr_letter_${Date.now()}`;
    await loginAsMember(u);
    const write = (theme, childMessage = "산타할아버지, 루돌프는 잘 지내요?") =>
      api("/api/letters", {
        method: "POST",
        userId: u,
        body: { childProfileId: "default", childName: "서준", childAge: "6", childMessage, theme },
      });
    const letterState = async () => (await api("/api/letters", { userId: u })).json;
    const buy = async (productId) => {
      const ord = await api("/api/payments/orders", {
        method: "POST",
        userId: u,
        body: { productId, provider: "mock", guardianVerified: true },
      });
      assert.equal(ord.status, 201);
      const paid = await api("/api/payments/confirm", {
        method: "POST",
        userId: u,
        body: { orderId: ord.json.order.id, mockOutcome: "success" },
      });
      assert.equal(paid.status, 200);
      return ord.json.order.id;
    };

    // 이용권이 없으면 편지를 쓸 수 없다
    let r = await write("classic");
    assert.equal(r.status, 402);
    assert.equal(r.json.code, "LETTER_CREDITS_REQUIRED");

    // 5분권: 편지 1통, 클래식만
    await buy("prod_time_5m");
    let st = await letterState();
    assert.equal(st.availableLetters, 1);
    assert.equal(st.letterThemeRank, 0);
    r = await write("aurora_gold");
    assert.equal(r.status, 403);
    assert.equal(r.json.code, "LETTER_THEME_LOCKED");
    r = await write("classic");
    assert.equal(r.status, 201);
    assert.ok(r.json.letter.santaReply.length > 0);
    assert.equal(r.json.availableLetters, 0);
    r = await write("classic");
    assert.equal(r.status, 402);

    // 10분권: 편지 2통, 황금 왁스실까지, 오로라 특급은 잠김
    const order10 = await buy("prod_time_10m");
    st = await letterState();
    assert.equal(st.availableLetters, 2);
    assert.equal(st.letterThemeRank, 1);
    r = await write("winter_royal");
    assert.equal(r.status, 403);
    r = await write("aurora_gold");
    assert.equal(r.status, 201);
    assert.equal(r.json.availableLetters, 1);

    // 10분권 환불: 남은 편지 1통과 황금 왁스실 등급이 함께 회수.
    // 환불액은 통화 시간과 편지 중 더 많이 쓴 쪽 기준 (통화 0분, 편지 2통 중 1통 → 남은 비율 1/2 → 4,950원)
    const preview10 = await api(`/api/payments/refund?orderId=${encodeURIComponent(order10)}`, { userId: u });
    assert.equal(preview10.status, 200);
    assert.equal(preview10.json.unusedRatio, 0.5);
    assert.equal(preview10.json.lateFeeApplied, false);
    assert.equal(preview10.json.refundAmount, 4950);
    const refReq10 = await api("/api/payments/refund", {
      method: "POST",
      userId: u,
      body: { orderId: order10, reason: "편지 회수 테스트" },
    });
    assert.equal(refReq10.status, 200);
    assert.equal(refReq10.json.status, "requested");
    const ref = await api("/api/admin/refunds", {
      method: "POST",
      headers: { "x-admin-key": ADMIN_KEY },
      body: { refundId: refReq10.json.refundId, action: "approve" },
    });
    assert.equal(ref.status, 200);
    assert.equal(ref.json.refundAmount, 4950);
    st = await letterState();
    assert.equal(st.availableLetters, 0);
    assert.equal(st.letterThemeRank, 0);

    // 30분권: 편지 3통, 오로라 특급까지
    await buy("prod_time_30m");
    st = await letterState();
    assert.equal(st.availableLetters, 3);
    assert.equal(st.letterThemeRank, 2);
    r = await write("winter_royal", "크리스마스에 받고 싶은 선물이 있어요");
    assert.equal(r.status, 201);
    assert.equal(r.json.availableLetters, 2);
    st = await letterState();
    assert.equal(st.letters.length, 3);
  });

  // 7. 정기 구독은 빌링 계약 전까지 서버에서 주문 자체를 막는다 (lib/features.ts SHOW_SUBSCRIPTIONS=false)
  //    구독 라이프사이클 테스트는 스위치를 다시 켤 때 git 기록(이 커밋 이전)에서 되살린다.
  await check("7. 정기 구독 상품 주문 서버 차단 (빌링 계약 전)", async () => {
    for (const productId of ["prod_sub_monthly", "prod_sub_yearly"]) {
      const ord = await api("/api/payments/orders", {
        method: "POST",
        body: { productId, provider: "mock", guardianVerified: true },
      });
      assert.equal(ord.status, 404);
      assert.equal(ord.json.error, "PRODUCT_NOT_AVAILABLE");
    }
  });

  // 7-b. 충전형 서비스 1인 1일 결제 한도 (5만원 미만)
  await check("7-b. 1인 1일 결제 합계 5만원 미만 한도", async () => {
    const limitUser = `usr_limit_${Date.now()}`;
    await loginAsMember(limitUser);
    // 30분권(23,900원) 2건 = 47,800원까지 허용, 3건째는 5만원을 넘어 거절
    for (let i = 0; i < 2; i += 1) {
      const ord = await api("/api/payments/orders", {
        method: "POST",
        userId: limitUser,
        body: { productId: "prod_time_30m", provider: "mock", guardianVerified: true },
      });
      assert.equal(ord.status, 201);
    }
    const fourth = await api("/api/payments/orders", {
      method: "POST",
      userId: limitUser,
      body: { productId: "prod_time_30m", provider: "mock", guardianVerified: true },
    });
    assert.equal(fourth.status, 400);
    assert.equal(fourth.json.code, "PRODUCT_DAILY_LIMIT_EXCEEDED");
  });

  // 8. 영상통화: 미차감 · 동시 통화 차단 · 동시 충전/차감 정합성 · 소진(402) · 타인 세션 차단
  await check("8. 영상통화 미차감 · 동시통화 방지 · 동시 충전/차감 정합성 · 소진(402)", async () => {
    const callUser = `usr_call_${Date.now()}`;
    await loginAsMember(callUser);
    // 무료 체험이 없으므로 통화 전에 5분 이용권을 먼저 산다 (체험을 켠 설정에서도 같은 흐름)
    const firstOrd = await api("/api/payments/orders", {
      method: "POST",
      userId: callUser,
      body: { productId: "prod_time_5m", provider: "mock", guardianVerified: true },
    });
    const firstPaid = await api("/api/payments/confirm", {
      method: "POST",
      userId: callUser,
      body: { orderId: firstOrd.json.order.id, mockOutcome: "success" },
    });
    assert.equal(firstPaid.status, 200);
    // 첫 로그인 체험 시간(설정 시)과 첫 구매가 반영된 뒤의 잔액을 기준으로 삼음
    const initBal = (await api("/api/commerce/me", { userId: callUser })).json.balance
      .availableSeconds;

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

    // 8-a2. 산타 미응답(통화 서버 미접속)도 0초 차감이고 종료 이유가 남아야 함
    const noAnswer = await api("/api/connection-details", {
      method: "POST",
      userId: callUser,
      body: { childName: "서윤", avatarProvider: "loop" },
    });
    const noAnswerRes = await api(`/api/call-sessions/${noAnswer.json.callSessionId}/event`, {
      method: "POST",
      userId: callUser,
      body: { event: "failed", reason: "santa_no_answer" },
    });
    assert.equal(noAnswerRes.status, 200);
    assert.equal(noAnswerRes.json.balance.availableSeconds, initBal);
    assert.equal(noAnswerRes.json.session.endReason, "santa_no_answer");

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

    // 토스 키가 없으면 PG 주문을 막고, 테스트 키가 설정돼 있으면 결제창 호출 값(client_sdk)만 돌려준다
    const providers = (await api("/api/commerce/products")).json.availableProviders || [];
    const pgConfigured = providers.some((p) => p.id === "pg" && p.configured);
    const pgOrd = await api("/api/payments/orders", {
      method: "POST",
      body: { productId: "prod_time_5m", provider: "pg", guardianVerified: true },
    });
    if (pgConfigured) {
      assert.equal(pgOrd.status, 201);
      assert.equal(pgOrd.json.paymentRequest.checkoutAction, "client_sdk");
      assert.ok(!JSON.stringify(pgOrd.json).includes("_gsk_"), "시크릿 키가 응답에 섞이면 안 된다");
      // 결제창에서 돌아온 적 없는 주문은 승인 없이 '대기'로 남고 이용권도 없다
      const fake = await api("/api/payments/confirm", {
        method: "POST",
        body: { orderId: pgOrd.json.order.id, pgPaymentKey: "fake_payment_key_0000", reportedAmount: pgOrd.json.order.amount + 1 },
      });
      assert.equal(fake.json.ok, false);
    } else {
      assert.equal(pgOrd.status, 400);
    }
  });

  // 9-b. 가입·결제 흐름 측정: 정해진 단계만 받고, 사용자를 만들지 않으며, 관리자 현황에 집계된다
  await check("9-b. 이탈 측정 (단계 검증 · 사용자 미생성 · 관리자 집계 · 동시 통화 수 표시)", async () => {
    const before = await api("/api/admin/overview", { headers: { "x-admin-key": ADMIN_KEY } });
    assert.equal(before.status, 200);
    const storeBefore = before.json.funnel.find((f) => f.key === "store_view").today;
    assert.ok(typeof before.json.liveCalls.active === "number");

    const bad = await api("/api/funnel", { method: "POST", body: { step: "drop_table" } });
    assert.equal(bad.status, 400);

    const res = await fetch(`${BASE}/api/funnel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ step: "store_view" }),
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("set-cookie"), null);

    const after = await api("/api/admin/overview", { headers: { "x-admin-key": ADMIN_KEY } });
    const storeAfter = after.json.funnel.find((f) => f.key === "store_view").today;
    assert.equal(storeAfter, storeBefore + 1);
    // 결제 완료 단계는 실제 결제 데이터에서 센다 (앞선 테스트들의 결제가 있으므로 1 이상)
    assert.ok(after.json.funnel.find((f) => f.key === "paid").today >= 1);
  });

  // 9-c. 통화 품질 집계 (8번에서 만든 산타 미응답 1건 포함)
  await check("9-c. 통화 품질 집계 (미응답 · 첫 목소리 · 1분 안에 끝난 대화 · 시간 소진 제외 · 종료 이유)", async () => {
    const quality = async (filter = "all") => {
      const r = await api(`/api/admin/overview?filter=${filter}`, { headers: { "x-admin-key": ADMIN_KEY } });
      assert.equal(r.status, 200);
      return r.json.callQuality;
    };
    const reasonCount = (q, reason) => q.endReasons.find((r) => r.reason === reason)?.count || 0;

    const before = await quality();
    assert.ok(before.today.noAnswer >= 1);
    assert.ok(reasonCount(before, "santa_no_answer") >= 1);

    const user = `usr_quality_${Date.now()}`;
    await loginAsMember(user);
    const ord = await api("/api/payments/orders", {
      method: "POST",
      userId: user,
      body: { productId: "prod_time_5m", provider: "mock", guardianVerified: true },
    });
    const paid = await api("/api/payments/confirm", {
      method: "POST",
      userId: user,
      body: { orderId: ord.json.order.id, mockOutcome: "success" },
    });
    assert.equal(paid.status, 200);

    const call = async (reason, elapsed) => {
      const conn = await api("/api/connection-details", {
        method: "POST",
        userId: user,
        body: { childName: "서윤", avatarProvider: "loop" },
      });
      assert.equal(conn.status, 200);
      const send = (body) =>
        api(`/api/call-sessions/${conn.json.callSessionId}/event`, { method: "POST", userId: user, body });
      await send({ event: "connected" });
      await send({ event: "conversation_started" });
      const end = await send({ event: "end", reason, testElapsedOverrideSeconds: elapsed });
      assert.equal(end.json.session.endReason, reason);
    };
    await call("user_hangup", 20); // 짧은 통화
    await call("santa_farewell", 90); // 짧지 않은 통화
    await call("balance_exhausted", 10); // 시간 소진은 짧은 통화에서 제외

    const after = await quality();
    for (const period of ["today", "last7", "last14"]) {
      assert.equal(after[period].attempts, before[period].attempts + 3);
      assert.equal(after[period].started, before[period].started + 3);
      assert.equal(after[period].finished, before[period].finished + 3);
      assert.equal(after[period].shortCalls, before[period].shortCalls + 1);
      assert.equal(after[period].noAnswer, before[period].noAnswer);
      assert.ok(after[period].firstVoiceMedianSec >= 0);
      assert.ok(after[period].shortCallPercent >= 0 && after[period].shortCallPercent <= 100);
    }
    assert.ok(after.endReasons.length <= 8);

    // 실제 데이터만 보면 테스트 통화가 빠지고, 기록이 없을 때 비율은 null이어야 한다
    const live = await quality("live");
    if (live.last14.finished === 0) assert.equal(live.last14.shortCallPercent, null);
  });

  // 10. 아이 프로필별 편지/어드벤트 격리 & 구매 복원
  await check("10. 아이 프로필별 데이터 격리 (산타 편지·어드벤트) · 구매 복원", async () => {
    // 편지는 이용권의 편지 횟수가 있어야 쓸 수 있으므로 5분권(편지 1통)을 산 회원으로 확인한다
    const u = `usr_profile_${Date.now()}`;
    await loginAsMember(u);
    const ord = await api("/api/payments/orders", {
      method: "POST",
      userId: u,
      body: { productId: "prod_time_5m", provider: "mock", guardianVerified: true },
    });
    assert.equal(ord.status, 201);
    const paid = await api("/api/payments/confirm", {
      method: "POST",
      userId: u,
      body: { orderId: ord.json.order.id, mockOutcome: "success" },
    });
    assert.equal(paid.status, 200);

    const ltrA = await api("/api/letters", {
      method: "POST",
      userId: u,
      body: {
        childProfileId: "child-A",
        childName: "서윤",
        childAge: "6",
        childMessage: "레고 선물 받고 싶어요!",
        theme: "classic",
      },
    });
    assert.equal(ltrA.status, 201);

    const listA = await api("/api/letters?childProfileId=child-A", { userId: u });
    const listB = await api("/api/letters?childProfileId=child-B", { userId: u });
    assert.equal(listA.json.letters.length, 1);
    assert.equal(listB.json.letters.length, 0);

    await api("/api/advent", { method: "POST", userId: u, body: { day: 8, childProfileId: "child-A" } });
    const advA = await api("/api/advent?childProfileId=child-A", { userId: u });
    const advB = await api("/api/advent?childProfileId=child-B", { userId: u });
    assert.ok(advA.json.claimedDays.includes(8));
    assert.equal(advB.json.claimedDays.includes(8), false);

    const restore = await api("/api/payments/restore", { method: "POST", userId: u });
    assert.equal(restore.status, 200);
    assert.equal(restore.json.ok, true);
  });

  // 11. 관리자 수동 이용권 지급 (/api/admin/grants) & 회원 아이 프로필·수첩·도장·리포트 DB 동기화 (/api/profiles)
  await check("11. 관리자 체험단·CS 원클릭 수동 지급 · 회원 프로필/수첩/리포트 DB 동기화", async () => {
    const u = `usr_grant_sync_${Date.now()}`;
    await loginAsMember(u);
    const email = `${u}@example.test`;

    // 비관리자 수동 지급 차단 (401)
    const unauthGrant = await api("/api/admin/grants", {
      method: "POST",
      userId: u,
      body: { userLookup: email, preset: "10m", reason: "권한 없음 테스트" },
    });
    assert.equal(unauthGrant.status, 401);

    // 관리자가 이메일로 10분권 프리셋 수동 지급
    const granted = await api("/api/admin/grants", {
      method: "POST",
      headers: { "x-admin-key": ADMIN_KEY },
      body: { userLookup: email, preset: "10m", reason: "체험단 테스트 지급" },
    });
    assert.equal(granted.status, 200);
    assert.equal(granted.json.ok, true);
    assert.equal(granted.json.balance.availableSeconds, TRIAL + 600);
    assert.equal(granted.json.balance.availableLetters, 2);
    assert.equal(granted.json.balance.hasPremiumContent, true);
    assert.equal(granted.json.balance.letterThemeRank, 1);

    // 비회원은 /api/profiles PUT 차단(401), GET은 synced=false
    const guestId = `usr_sync_guest_${Date.now()}`;
    const guestGet = await api("/api/profiles", { userId: guestId });
    assert.equal(guestGet.status, 200);
    assert.equal(guestGet.json.synced, false);
    const guestPut = await api("/api/profiles", {
      method: "PUT",
      userId: guestId,
      body: { profiles: [{ id: "child-1", note: { childName: "게스트" }, habitStamps: [], reports: [] }] },
    });
    assert.equal(guestPut.status, 401);

    // 회원은 수첩·도장·리포트를 저장하고 다른 기기에서 그대로 복원한다
    const sampleProfiles = [
      {
        id: "child-1",
        note: {
          childName: "서연",
          childAge: "6",
          praise: "양치질을 스스로 잘함",
          mission: "밤 9시 전에 잠들기",
          giftHint: "레고 공주 성",
          avatarProvider: "loop",
        },
        habitStamps: ["slot-1", "slot-2"],
        reports: [
          {
            id: "rep-sync-1",
            createdAt: "2026-12-14T01:00:00.000Z",
            childName: "서연",
            callDurationSec: 120,
            detectedGifts: ["레고 공주 성"],
            conversationSummary: "산타와 즐겁게 대화했습니다.",
            missionPromise: "밤 9시 전에 잠들기",
            santaComment: "호호호 정말 기특하구나!",
            transcript: [{ id: "t-1", speaker: "santa", text: "안녕 서연아!", timestamp: "00:02" }],
          },
        ],
      },
    ];
    const saved = await api("/api/profiles", {
      method: "PUT",
      userId: u,
      body: { profiles: sampleProfiles, activeProfileId: "child-1" },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.synced, true);

    const loaded = await api("/api/profiles", { userId: u });
    assert.equal(loaded.status, 200);
    assert.equal(loaded.json.synced, true);
    assert.equal(loaded.json.activeProfileId, "child-1");
    assert.equal(loaded.json.profiles.length, 1);
    assert.equal(loaded.json.profiles[0].note.childName, "서연");
    assert.equal(loaded.json.profiles[0].habitStamps.length, 2);
    assert.equal(loaded.json.profiles[0].reports[0].detectedGifts[0], "레고 공주 성");
  });

  console.log(`\nALL ${results.length} POSTGRESQL REGRESSION & CONCURRENCY CHECKS PASSED!\n`);
}

run().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
