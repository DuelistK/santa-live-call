# checklist.md — 회원 로그인(이메일·구글·카카오) 도입

목표: 유료 통화권이 기기·쿠키가 아니라 회원 계정에 묶이도록 Supabase Auth 로그인을 붙이고, 결제는 로그인한 회원만 하게 한다.

## 준비
- [x] `@supabase/supabase-js`, `@supabase/ssr` 설치
- [x] 마이그레이션 `004_user_auth_identity.sql` (users.auth_user_id, auth_provider + 유니크 인덱스)

## 서버
- [x] `lib/supabaseAuth.ts`: 서버 전용 Supabase Auth 클라이언트 (SUPABASE_URL, SUPABASE_ANON_KEY)
- [x] `lib/auth.ts`: SessionUser에 isMember·email 추가, 세션 쿠키 강제 설정 함수, 계정 연결(linkAuthIdentity), requireMember
- [x] `POST /api/auth/email`: 이메일 로그인·회원가입
- [x] `GET /auth/oauth`: 구글·카카오 로그인 시작
- [x] `GET /auth/callback`: OAuth 코드 교환 → 계정 연결
- [x] `GET /auth/confirm`: 가입 인증 메일 링크(token_hash) 확인 → 계정 연결
- [x] `GET /api/auth/session`, `POST /api/auth/logout`
- [x] `POST /api/auth/test-login`: 비운영 전용 테스트 로그인
- [x] 결제 API 5종에 회원 확인(401 LOGIN_REQUIRED)

## 화면
- [x] `/login` 화면 (이메일 로그인/가입, 카카오, 구글)
- [x] 체크아웃: 비회원이면 로그인 안내
- [x] 보유 이용권 화면: 로그인 상태·로그아웃

## 검증
- [x] `npm run build`
- [x] `test-commerce.mjs` 갱신(테스트 로그인) + 로그인·계정 연결·결제 차단 테스트 추가 후 통과
- [x] 브라우저로 /login, 체크아웃 안내 화면 확인 (키 미설정 상태)

## 문서
- [x] `docs/AUTH_SETUP_GUIDE.md` (Supabase·구글·카카오 설정, 인증 메일 템플릿)
- [x] AGENTS.md, IMPLEMENTATION_PLAN.md(인증 결론) 갱신
- [ ] `.env.local.example`에 `SUPABASE_URL`, `SUPABASE_ANON_KEY` 추가 (권한 설정상 에이전트가 열 수 없어 사용자가 직접)
- [x] 이메일 가입·로그인 실제 확인 (2026-12-08, 로그인 후 주문·결제 승인 통과)
- [ ] Supabase 가입 인증 메일 링크가 앱으로 돌아오지 않음: Site URL·Redirect URLs·메일 템플릿 확인 (가이드 2번)
- [ ] 구글·카카오: Supabase Providers에서 켜고 실제 로그인 확인 (현재 `provider is not enabled`)
- [x] 사내망 로컬 개발: `npm run dev`에 `--use-system-ca` 적용 (Supabase 연결 확인)
- [x] Supabase Auth 요청 제한을 사용자 IP별로: `SUPABASE_SECRET_KEY`(sb_secret_) 있으면 `sb-forwarded-for` 헤더로 사용자 IP 전달
- [ ] 운영: secret 키를 Vercel 환경변수에 넣고 배포한 뒤 Supabase에서 IP Address Forwarding 켜기 (가이드 2-6)
- [ ] `.env.local.example`에 `SUPABASE_SECRET_KEY=` 추가 (권한 설정상 에이전트가 열 수 없어 사용자가 직접)

---

# checklist — 토스페이먼츠 결제창형 연동 (2026-12-08)

목표: 웹 결제 모듈(`pg`)을 토스페이먼츠 결제창형(gck/gsk 키)으로 실제 동작하게 한다. 서버가 승인 API를 불러야만 이용권을 지급한다.

## 서버
- [x] `pgProvider.ts`: 환경변수 확인(`PG_CLIENT_KEY`·`PG_SECRET_KEY` 같은 세트·같은 모드), 테스트 키면 테스트 주문으로 기록
- [x] `requestPayment`: SDK에 넘길 값(clientKey, customerKey, orderId, orderName, amount) 반환. 구독 상품은 거절
- [x] `verifyAndApprovePayment`: 금액 확인 → `POST /v1/payments/confirm` (멱등키) → 상태 매핑
- [x] `fetchPaymentStatus`, `cancelOrRefundPayment`(`POST /v1/payments/{paymentKey}/cancel`)
- [x] `verifyAndParseWebhook`: `PAYMENT_STATUS_CHANGED` 본문을 믿지 않고 `GET /v1/payments/{paymentKey}`로 다시 조회해 매핑
- [x] `service.ts` 웹훅 승인 처리: 결제 행(payments) 기록, 이미 끝난 주문은 건드리지 않음

## 화면
- [x] 체크아웃: `client_sdk` 응답이면 토스 SDK 로드 → setAmount → renderPaymentWindow → requestPayment
- [x] 성공 URL로 돌아오면 서버 승인 호출, 실패 URL이면 취소/실패 화면

## 문서·검증
- [x] `PAYMENT_INTEGRATION_GUIDE.md`, AGENTS.md 환경변수 갱신
- [ ] `.env.local.example`에 `PG_CLIENT_KEY` 추가 (권한 설정상 에이전트가 열 수 없어 사용자가 직접)
- [x] `npm run build`, `test-commerce.mjs` (12개 통과), 실패 URL 복귀 화면 브라우저 확인
- [ ] 토스 테스트 키로 실제 결제창 → 승인까지 확인 (키 필요)
