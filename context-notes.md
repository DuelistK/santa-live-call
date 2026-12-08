# context-notes.md — 회원 로그인 도입 결정 기록

## 2026-12-08 사용자 결정
- 유료 통화권은 회원 계정에 묶는다. 쿠키만으로는 기기를 바꾸면 산 시간이 사라져 불만이 생긴다. 토스 PG 퀵오픈도 '회원 전용 쇼핑몰'로 신청한다.
- 로그인 방식은 이메일·구글·카카오를 먼저 붙인다. 네이버는 Supabase 기본 공급자가 아니고 검수도 있어 다음 단계로 미룬다.
- 로그인은 **결제할 때만** 요구한다. 체험 통화는 지금처럼 가입 없이 쿠키로 한다.
- 이미 가입한 계정으로 로그인하면 그 기기의 비로그인 체험 시간은 **버리고 계정으로 전환**한다 (체험 시간 반복 적립 방지).
- Supabase 키와 구글·카카오 앱 설정은 아직 없다. 코드와 설정 가이드를 먼저 만들고, 실제 로그인 확인은 키를 넣은 뒤 한다.

## 설계 결정
- **세션의 기준은 기존 HMAC 쿠키(`santa_uid_session`)를 유지한다.** Supabase Auth는 로그인하는 순간에 "이 사람이 누구인지" 확인하는 데만 쓴다. 확인되면 우리 users 행과 연결하고 HMAC 쿠키를 그 사용자로 설정한다. 이유는 기존 결제·통화 API 11개가 모두 `getOrCreateSessionUser()`에 의존하고, 매 요청마다 Supabase에 토큰을 확인하는 비용을 피하기 위해서다.
  - 한계: Supabase에서 비밀번호를 바꾸거나 세션을 끊어도 우리 쿠키는 남는다. 로그아웃은 우리 쿠키를 지워서 처리한다.
- **Supabase 호출은 전부 서버에서 한다** (`@supabase/ssr` 서버 클라이언트). 브라우저 번들에 Supabase 키가 들어가지 않고, "DB·외부 인증은 서버 API에서만"이라는 기존 가드레일과 맞는다. 환경변수도 `NEXT_PUBLIC_` 없이 `SUPABASE_URL`, `SUPABASE_ANON_KEY`만 쓴다.
  - 주의: Supabase Auth의 IP 기준 rate limit이 우리 서버 IP로 몰린다. 운영 전에 Supabase Auth Rate Limits 값을 확인한다.
- **계정 연결 규칙** (`users.auth_user_id` = Supabase `auth.users.id`)
  1. 그 auth 사용자와 연결된 users 행이 있으면 그 행으로 전환한다.
  2. 없고 현재 쿠키 사용자가 아직 미연결이면, 현재 사용자에 연결한다 (가입 전 체험 잔여 시간 유지).
  3. 현재 사용자가 이미 다른 계정과 연결돼 있으면 새 users 행을 만든다 (신규 가입 체험 시간 지급).
  - 같은 이메일의 구글·카카오·이메일 계정은 Supabase가 같은 auth 사용자로 자동 연결한다 (Supabase 기본 동작, 이메일 인증된 경우).
- **가입 인증 메일은 `token_hash` + `verifyOtp` 방식**(`/auth/confirm`)으로 처리한다. PKCE 코드 방식은 가입한 브라우저와 메일을 연 브라우저가 다르면 실패하기 때문이다. Supabase 인증 메일 템플릿을 바꿔야 한다 (가이드에 기록).
- **회원만 허용하는 API**: 주문 생성, 결제 승인, 환불, 구매 복원, 구독 해지. 웹훅은 PG사가 호출하므로 제외. 조회(`commerce/me`)와 통화는 비회원도 허용.
- **테스트**: Supabase 없이 계정 연결 로직을 검증하려고 비운영 전용 `POST /api/auth/test-login`을 둔다. 운영(`NODE_ENV=production`)에서는 404를 돌려준다. 기존 `x-santa-test-user-id` 헤더와 같은 방식의 테스트 장치다.
- 알려진 한계: 로그아웃하면 새 비로그인 사용자가 생겨 체험 180초를 다시 받는다. 쿠키를 지워도 같은 일이 생기던 기존 동작과 같으며, 이번 범위에서는 막지 않는다.

## 2026-12-08 실제 로그인 확인 중 발견
- **사내망 인증서:** 로컬 개발 서버(Next/Node)가 Supabase Auth에 요청할 때 `SELF_SIGNED_CERT_IN_CHAIN`으로 실패했다 (사내 보안 장비가 TLS 중간에 회사 인증서를 끼움). Node 24의 `--use-system-ca`(Windows 인증서 저장소 신뢰)로 해결됐다. 백엔드 `agent.py`가 Windows 루트 인증서를 모으는 것과 같은 문제다. 셸에서 직접 실행한 Node는 같은 주소에 정상 연결돼서, 차단 여부가 프로세스마다 다른 것으로 보인다. 배포 환경(Vercel)과는 무관하다.
- **example.com 주소는 Supabase가 `email_address_invalid`로 거절한다.** 테스트 가입은 실제로 받을 수 있는 주소로 해야 한다.
- 가입 인증 메일 링크를 눌러도 로컬 서버로 요청이 오지 않았다. Supabase Site URL/Redirect URLs 또는 메일 템플릿 설정 문제로 추정한다. Supabase 쪽 인증은 끝나서 이메일 로그인은 됐다.

## 2026-12-08 Supabase Auth 요청 제한을 사용자 IP별로 (IP 전달)
- 문제: 가입·로그인을 모두 서버가 Supabase에 보내서, "IP당 5분 30회" 제한이 사실상 서비스 전체 한도가 된다. 한도 숫자만 올리면 비밀번호 무차별 대입을 Supabase가 막지 못한다.
- 결정: Supabase의 IP Address Forwarding을 쓴다. 서버가 요청에 `sb-forwarded-for: <사용자 IP>`를 붙이면 Supabase가 그 IP 기준으로 제한한다 (docs: supabase.com/docs/guides/auth/rate-limits/ip-forwarding).
  - Supabase는 이 헤더를 **secret 키(`sb_secret_`)로 보낸 요청에서만** 받는다. anon·publishable·예전 service_role 키는 지원하지 않는다. 그래서 `SUPABASE_SECRET_KEY`를 새로 두고, 있으면 anon 키 대신 쓴다. secret 키는 서버에서만 쓰므로 노출 위험이 없고, 이 클라이언트는 Auth 호출에만 쓴다 (DB는 postgres.js 직결).
  - secret 키가 없으면 지금처럼 anon 키로 동작한다. 로컬 개발은 바꿀 것이 없다.
  - 사용자 IP는 `x-forwarded-for` 첫 값(없으면 `x-real-ip`)을 `node:net isIP`로 검사해 쓴다. Vercel은 이 헤더를 직접 덮어써서 믿을 수 있다. Vercel이 아닌 곳에 배포하면 사용자가 헤더를 꾸며 제한을 피할 수 있으니 다시 확인해야 한다.
- 켜는 순서: secret 키를 환경변수에 넣고 배포 → 그 뒤 대시보드에서 IP 전달 켜기 (가이드 2-6).
- 확인 못 한 것: Supabase 문서에 헤더 값 형식(IPv6 허용 여부)과, 토글이 꺼진 상태에서 헤더를 보내면 어떻게 되는지가 나오지 않는다. 운영 배포 후 실제 로그인으로 확인한다.

## 2026-12-08 PG 심사용 예외 로그인
- 사용자 요청: 토스 심사용으로 `test@example.com`처럼 메일을 받을 수 없는 주소로 바로 로그인되는 계정.
- 결정: 코드에 계정을 하드코딩하지 않고 `REVIEW_LOGIN_EMAIL`·`REVIEW_LOGIN_PASSWORD` 환경변수가 둘 다 있을 때만 켠다. 하드코딩하면 git 기록에 남고, 추측하기 쉬운 조합이 운영 사이트에 계속 열려 있게 되기 때문이다. 심사가 끝나면 변수를 지우면 꺼진다.
- 그 이메일은 Supabase로 보내지 않는다 (가입·틀린 비밀번호도 서버에서 바로 거절). 비밀번호 비교는 sha256 후 `timingSafeEqual`.

## 2026-12-08 정기 구독 화면에서 숨김
- 사용자 요청: 구독 패스는 나중에 쓸 것이니 코드는 지우지 말고 화면에서만 숨기고, 구독·정기결제 관련 안내도 숨긴다.
- 결정: `frontend/src/lib/features.ts`의 `SHOW_SUBSCRIPTIONS = false` 한 곳으로 켜고 끈다. 환경변수가 아니라 상수로 둔 이유는 클라이언트 화면에서 바로 쓰고, 다시 켤 때 문구 검토와 함께 코드 변경으로 하는 편이 안전해서다.
- 숨긴 범위: `subscription` 유형 상품(월간·연간 구독)만. 시즌 패스는 일회성 기간제라 그대로 판다. 일회성 상품의 "자동 갱신 없음" 안내는 오히려 정기결제가 아님을 알려 주므로 남겼다.
- 그대로 둔 것: 서버 API(구독 해지 등), DB 시드 상품, 관리자 콘솔. 구독 상품 ID로 결제 화면에 직접 들어오면 "상품을 찾을 수 없음"으로 막는다 (다른 상품으로 대체하지 않음). 서버에서 주문 자체를 막지는 않았다.
