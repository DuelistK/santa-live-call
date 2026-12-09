# Santa Live Call — PG 및 인앱결제(Apple IAP / Google Play) 연동 가이드

이 문서는 PG사 계약 및 앱스토어 심사가 완료된 뒤, 현재 구현된 **Supabase PostgreSQL + 결제 추상화 계층(`PaymentProvider`)**에 실제 결제 어댑터를 연결하기 위한 공식 연동 지점, 환경변수, 보안 규칙 및 승인 체크리스트를 정리합니다.

---

## 1. 아키텍처 개요

```text
[Client UI: /store, /store/checkout, /store/account]
      │ (1) POST /api/payments/orders       — 서버 DB 기준 상품·가격·보호자 검증
      │ (2) 결제 수단별 승인/영수증 전달
      │ (3) POST /api/payments/confirm      — 서버 진위·금액 검증 + FOR UPDATE 멱등 지급
      ▼
[Commerce Service: frontend/src/lib/payments/service.ts]
      ├── Policy Guard (policy.ts)          — 플랫폼/국가별 결제 수단 필터 + Prod Mock 차단
      ├── PaymentProvider Interface (types.ts)
      │     ├── MockPaymentProvider         (providers/mockProvider.ts — 개발/테스트 전용)
      │     ├── PGPaymentProvider           (providers/pgProvider.ts — 웹 PG 연동 지점)
      │     ├── AppleIAPPaymentProvider     (providers/appleIapProvider.ts — iOS)
      │     └── GooglePlayPaymentProvider   (providers/googlePlayProvider.ts — Android)
      └── Supabase PostgreSQL ACID DB       (frontend/src/lib/db/index.ts + postgres.js)
            ▲                               (001 스키마 · 002 RLS · 003 상품 시드)
            │
            │ POST /api/payments/webhook/[provider]  — 웹훅 서명 검증 + event_id 멱등 처리
```

---

## 2. 실제 PG 연동 시 변경할 파일 목록

**운영 DB(Supabase PostgreSQL + RLS + 행 잠금 트랜잭션)는 이미 전환 완료**되어 있으므로, 계약된 PG사(예: 토스페이먼츠, 포트원, 나이스페이, Stripe 등)의 공식 API 문서를 전달받으면 아래 **2개 파일만 구현**하면 나머지 주문·원장·구독·통화 차감·관리자 콘솔은 그대로 동작합니다.

| 파일 경로 | 작업 내용 |
|---|---|
| `frontend/src/lib/payments/providers/pgProvider.ts` | `requestPayment`, `verifyAndApprovePayment`, `fetchPaymentStatus`, `cancelOrRefundPayment`, `syncSubscription`, `cancelSubscription`, `verifyAndParseWebhook` 메서드에 계약된 PG사 REST API 호출 및 서명 검증 로직 구현 |
| `frontend/src/app/store/checkout/page.tsx` | `selectedProvider === "pg"`일 때 PG사 클라이언트 결제 위젯/SDK 호출 후 반환된 `paymentKey`/`imp_uid` 등을 `POST /api/payments/confirm`으로 전달하도록 분기 연결 |

### 인앱결제(iOS / Android 네이티브 래퍼 출시 시) 변경 파일
- **iOS (`frontend/src/lib/payments/providers/appleIapProvider.ts`)**: `@apple/app-store-server-library`의 `SignedDataVerifier`로 StoreKit 2 `signedTransactionInfo`(JWS) 검증 및 App Store Server Notifications v2(`DID_RENEW`, `EXPIRED`, `REFUND`, `DID_FAIL_TO_RENEW`) 매핑 구현.
- **Android (`frontend/src/lib/payments/providers/googlePlayProvider.ts`)**: `googleapis` Android Publisher API(`purchases.products.get`, `purchases.subscriptionsv2.get`, `acknowledge`) 및 Cloud Pub/Sub RTDN JWT 검증·파싱 구현.

---

## 3. 필수 환경변수 (서버 전용 — 클라이언트에 절대 노출 금지)

`frontend/.env.local` 또는 배포 플랫폼(Vercel/AWS 등)의 서버 환경변수에 설정합니다.

### Supabase PostgreSQL 및 보안
- `DATABASE_URL`: Supabase Supavisor Transaction Pooler URL (Port `6543`, 런타임 전용)
- `DIRECT_URL`: Supabase Direct Connection URL (Port `5432`, 마이그레이션/백업 전용)
- `SANTA_SESSION_SECRET`: 32바이트 이상 랜덤 시크릿 (`HttpOnly` 세션 쿠키 HMAC-SHA256 서명)
- `ADMIN_ACCESS_KEY`: 관리자 콘솔(`/admin`) 인증 키 (**프로덕션 미설정 시 관리자 접근 자동 차단**)
- `WELCOME_TRIAL_SECONDS`: 첫 로그인 때 계정당 한 번 주는 무료 체험 시간(초, 기본 `0` = 체험 없음)
- `DISABLE_MOCK_PAYMENT`: 개발/스테이징에서도 Mock을 끄고 싶을 때 `true` *(참고: `NODE_ENV=production`에서는 무조건 Mock 차단)*

### 웹 PG 연동 시 (토스페이먼츠 결제창형, 구현 완료)
- `PG_ENABLED=true`
- `PG_CLIENT_KEY`: 결제창형 클라이언트 키 (`test_gck_…` / `live_gck_…`). 주문 생성 응답으로 브라우저에 전달되므로 `NEXT_PUBLIC_`을 붙이지 않는다.
- `PG_SECRET_KEY`: 결제창형 시크릿 키 (`test_gsk_…` / `live_gsk_…`). 클라이언트 키와 같은 모드여야 활성화된다. `test_`면 주문이 테스트 주문(`is_test`)으로 기록된다.
- `PG_LIVE_ENABLED`: 라이브 키(`live_gck`/`live_gsk`)는 이 값이 `true`일 때만 활성화된다. 테스트 키에는 필요 없다. 오픈 절차는 [PG_LAUNCH_GUIDE.md](./PG_LAUNCH_GUIDE.md) 참고.
- `PG_API_BASE_URL`: 비우면 `https://api.tosspayments.com`
- `PG_MERCHANT_ID`, `PG_WEBHOOK_SECRET`: 토스 연동에서는 쓰지 않는다. 웹훅은 서명 대신 결제 조회 API로 다시 확인한다 (`context-notes.md` 참고).

토스 개발자센터 설정
1. API 키 메뉴에서 결제창형(결제위젯) 키를 확인한다. 라이브 키는 전자결제 계약 후 일반결제 MID를 선택하면 보인다. API 개별 연동 키(`test_ck`/`test_sk`)와 섞어 쓰면 `INVALID_API_KEY`가 난다.
2. 웹훅 메뉴(`https://developers.tosspayments.com/my/webhooks`)에서 `https://<도메인>/api/payments/webhook/pg`를 등록하고 `PAYMENT_STATUS_CHANGED`를 고른다. localhost는 등록할 수 없다 (로컬 확인은 ngrok 등).
3. 결제 흐름: 체크아웃 → 서버 주문 생성 → 토스 결제창 → `/store/checkout?…&pg=success&paymentKey=…&orderId=…&amount=…`로 복귀 → 서버가 `POST /v1/payments/confirm` 호출(10분 안) → 이용권 지급.
4. 정기 구독 상품은 토스 자동결제(빌링) 계약이 따로 필요해 `pg`로는 주문할 수 없다.
5. 앱 WebView로 감쌀 때는 카드·은행 앱스킴 등록이 필요하다 (토스 문서 `/guides/v2/webview`).

### Apple IAP 연동 시
- `APPLE_IAP_ENABLED=true`
- `APPLE_IAP_BUNDLE_ID`: iOS 번들 ID
- `APPLE_IAP_PRODUCT_PREFIX`: App Store Connect 상품 ID 접두사
- `APPLE_IAP_ISSUER_ID`, `APPLE_IAP_KEY_ID`, `APPLE_IAP_PRIVATE_KEY_P8`: App Store Server API 인증서

### Google Play Billing 연동 시
- `GOOGLE_PLAY_BILLING_ENABLED=true`
- `GOOGLE_PLAY_PACKAGE_NAME`: Android 패키지명
- `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`: Google Play Developer API 서비스 계정 JSON

---

## 4. 웹훅 등록 URL

- **PG 웹훅**: `POST https://<your-domain>/api/payments/webhook/pg`
- **Apple Server Notifications v2**: `POST https://<your-domain>/api/payments/webhook/apple_iap`
- **Google Play RTDN (Pub/Sub Push)**: `POST https://<your-domain>/api/payments/webhook/google_play`

모든 웹훅은 PostgreSQL `payment_events.event_id UNIQUE` (`ON CONFLICT DO NOTHING`) + `usage_ledger.idempotency_key UNIQUE` + `SELECT ... FOR UPDATE` 행 잠금으로 다중 인스턴스 동시 수신 시에도 영상통화 시간이 중복 지급되지 않습니다.

---

## 5. 출시 전 추가 승인 및 계약 필요 사항

1. **Supabase 운영 프로젝트 연결**: `DATABASE_URL`/`DIRECT_URL` 등록 및 원격 DB 마이그레이션(`docs/SUPABASE_INTEGRATION_GUIDE.md` 참고).
2. **사업자 및 통신판매업 신고** + 국내 PG사 가맹점 심사(신용카드·간편결제·정기과금 빌링키 심사 별도 필요).
3. **상품 최종 가격 확정**: 현재 DB 상품은 `price_status = 'tentative'`(미확정 테스트 기준가) 상태입니다. 출시 전 관리자 콘솔(`/admin`)에서 최종 가격·제공 시간·유효기간·시즌 종료일을 확정(`confirmed`)하세요.
4. **법무 검토**: `/legal` 화면에 실제 상호·대표자·사업자등록번호·통신판매업 신고번호·고객센터 연락처 기재.
5. **앱스토어 심사 (모바일 앱 출시 시)**: iOS App Store Kids Category / Apple IAP 및 Google Play Families Policy / Play Billing 심사 완료.
