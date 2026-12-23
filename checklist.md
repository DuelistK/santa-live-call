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
- [x] 토스 테스트 키로 실제 결제창 → 승인까지 확인 (2026-12-08, 현대카드 앱카드)

---

# checklist — 토스 PG 최초 계약·카드사 심사 대비 (2026-12-08)

목표: 토스 전자결제 계약과 카드사 심사에 필요한 표시·정책·결제 안전장치를 갖춘다. 회원만 결제하고, 단건 카드 결제만 연다.

## 서버 결제
- [x] 정기 구독 주문을 서버에서도 거절 (`SHOW_SUBSCRIPTIONS=false` → `PRODUCT_NOT_AVAILABLE`)
- [x] 라이브 키는 `PG_LIVE_ENABLED=true`일 때만 활성화
- [x] 하루 결제 합계 5만원 미만 (`PRODUCT_DAILY_LIMIT_EXCEEDED`)
- [x] 남은 이용분 비례 환불, 예상 환불액 조회(GET), 통화 중 환불 거절, 관리자 전액 환불
- [x] 토스 상점관리자 직접 취소(전액·부분) 웹훅 동기화
- [x] 승인 전 paymentKey 기록 + 구매 복원 때 토스 재조회로 누락 주문 맞춤
- [ ] 웹훅 서명 검증 (지금은 결제 조회 API로 재확인만 함)

## 화면
- [x] 사업자 정보 하단 표시 (환경변수, 모바일 화면 맨 아래 · PC 프레임 바깥 · 인트로 링크 · 통화 화면 제외)
- [x] 스토어: 상품 이미지, 최종 결제금액, AI 가상 캐릭터 고지
- [x] 결제 화면: 이용 기간, 지급 시점, 환불 조건, 연결 실패 미차감 안내
- [x] 구매 내역: 환불 전 예상 금액 확인, 주문 상태 한글 표시
- [x] 이용약관·개인정보처리방침·환불정책 보강

## 검증
- [x] `tsc --noEmit`, `next build`(임시 작업 폴더)
- [x] `test-commerce.mjs` 15개, `test-postgres-advanced.mjs` 3개 통과
- [x] 브라우저: PC·모바일 하단 정보, 정책 세 탭, 스토어·결제 화면 문구

## 사용자 확인·결정 필요
- [ ] 판매 가격 확정 (시드 3,900 / 6,900 / 9,900 / 시즌 14,900원, 모두 tentative)
- [ ] '3회 이용권'은 횟수를 실제로 막지 않음 (초만 차감) → 상품 문구 결정
- [ ] 시즌 패스 종료 시각 `2026-12-31T23:59:59Z` = 한국 시간 1월 1일 08:59 → 의도 확인
- [ ] 14세 미만 법정대리인 동의 확인 절차 (미구현, 방식 결정 필요)
- [ ] 운영 AI 언어 모델 업체 확정 → 처리방침 `PROCESSORS` 채우기
- [x] Supabase 리전 확인 → 처리방침 채우기 (서울 ap-northeast-2, IMPLEMENTATION_PLAN.md 8번 기록)
- [ ] 통신판매업 신고 면제 근거 확인 (간이과세자 여부)
- [ ] 공정위 사업자정보 공개페이지 주소 → `BUSINESS_INFO_CHECK_URL`
- [ ] Deepgram `mip_opt_out`, ElevenLabs 학습 제외 설정 여부 결정
- [ ] `.env.local.example`에 `BUSINESS_*`, `PG_LIVE_ENABLED` 추가 (에이전트가 열 수 없어 사용자가 직접)
- [ ] Vercel 환경변수 입력·재배포, 토스 계약 신청 (`docs/PG_LAUNCH_GUIDE.md` 3장)

---

# checklist — 시즌 패스 '이브 스페셜 산타 추적' (2026-12-08)

목표: 시즌 패스 혜택 문구("이브 스페셜 산타 추적 해금")가 실제로 동작하게 한다. 프리미엄 회원에게 12월 24~25일에만 특별 추적 화면을 연다.

- [x] `EveSpecialTracker` 컴포넌트: 출발 준비(24일 18시 전) · 비행(18시~25일 6시) · 배달 완료(25일 6시 이후)
- [x] 비행 단계: 시간에 맞춰 움직이는 썰매, 경유지 일정, 관제탑 무전, 배달한 선물 수, 아이 이름, 21시 이후 잠자리 안내
- [x] 추적 화면 연결: 이브 기간·프리미엄이면 특별 화면, 아니면 예고 또는 잠금 안내 (구매 링크 없음)
- [x] 개발 환경 전용 `?eveAt=` 미리보기
- [x] 타입 검사·빌드, 브라우저로 세 단계와 비회원 화면 확인

---

# 산타 편지 유료화 (2026-12-09)

목표: 편지 쓰기를 통화 이용권에 묶는다. 5분권 1통 · 10분권 2통 · 30분권 3통, 황금 왁스실 편지지는 10분권 이상, 오로라 특급 편지지는 30분권. 답장은 AI(Gemini)가 편지마다 쓰고 실패하면 고정 문장으로 대신한다. 편지 단독 상품은 만들지 않는다. 환불액은 통화 시간 기준, 남은 편지는 함께 회수한다.

## DB (009)
- [x] products.grant_letter_count, products.letter_theme_rank (0 클래식 · 1 황금 왁스실 · 2 오로라 특급)
- [x] entitlements.granted_letters / remaining_letters / letter_theme_rank
- [x] usage_balances.available_letters / letter_theme_rank
- [x] santa_letters.entitlement_id (어느 이용권에서 쓴 편지인지)
- [x] 5분 1통·0, 10분 2통·1, 30분 3통·2 + 상품 설명·혜택 문구

## 서버
- [x] 주문 지급 때 편지 횟수·편지지 등급을 통화 이용권 행에 함께 기록
- [x] 잔액 재계산에 남은 편지·편지지 등급 포함, 만료·전체 환불·부분 취소 때 편지도 회수
- [x] 편지 API: 조회는 사용자를 만들지 않음, 쓰기는 남은 편지 1통 차감(만료 빠른 것부터)·편지지 등급 확인, AI 답장(시간 제한·실패 시 고정 문장, 조사 오류 수정)
- [x] /api/commerce/me 응답에 남은 편지·편지지 등급

## 화면
- [x] 편지 탭: 남은 편지 수, 0통이면 잠금 + 이용권 구매 안내, 편지지별 잠금 문구
- [x] 상점 비교표: 산타 편지 / 프리미엄 편지지 / 이브 산타 추적 줄
- [x] 홈 특전 카드 문구, 개인정보 처리위탁 표(AI 편지 답장), 환불 정책 문구

## 검증
- [x] test-commerce: 편지 지급·차감·0통 거절·편지지 등급·환불 회수·비회원 거절
- [x] 로컬 화면, next build

# 크리스마스 이브 대비 (2026-12-09)
- [x] 동시 통화 상한: `MAX_CONCURRENT_CALLS`, 전역 잠금, 503 `SANTA_BUSY`
- [x] 통화 화면 대기 안내와 20초 자동 다시 걸기 (중복 요청 차단)
- [x] 관리자 '통화·API원가' 탭에 지금 통화 수·상한
- [x] 하이라이트 영상 맨 아래 산타링 표시(어두운 바탕), 공유 문구에 사이트 주소
- [x] 공유 함수 공용화, 추억 탭에 공유 버튼
- [x] 010 `funnel_daily` + `/api/funnel` + `FunnelTracker` + 관리자 '가입·결제 흐름' 탭
- [x] 회귀 테스트 9-b, 심화 테스트 RLS 검사를 '모든 테이블'로 변경
- [x] 상한 1 서버에서 두 사용자 점검(503 → 끝나면 연결), 대기 화면 → 자동 연결, 워터마크·공유 버튼·관리자 탭 화면 확인
- [x] 운영 DB에 009·010 적용 (2026-12-09, schema_migrations로 확인)
- [ ] Vercel에 `MAX_CONCURRENT_CALLS` 설정 (업체 요금제 한도 확인 후 보호자가 결정)

# 편지 답장 DeepSeek 전환 (2026-12-09)
- [x] `api/letters` AI 답장을 Gemini → DeepSeek(`/chat/completions`, `thinking: disabled`, 8초 제한)
- [x] 약관 처리위탁 표에서 'AI 언어 모델 제공사(확정 후 기재)'·'Google LLC(Gemini API)' 줄 삭제 (사용자 결정)
- [x] 백엔드 키로 같은 요청 형식 점검: 약 1.4초, 추론 토큰 0, 편지 내용을 짚는 답장
- [x] 회귀 테스트 18개 통과 (로컬 프론트에는 키가 없어 고정 문장 경로로 확인)
- [ ] Vercel 운영 환경변수에 `DEEPSEEK_API_KEY` 추가 (보호자)
- [ ] 출시 전 처리위탁·국외 이전 표에 실제 AI 모델 제공사 기재
- [x] 통화 백엔드(`agent.py`) DeepSeek 생각 모드 끔: 첫 글자까지 약 2.3초 → 약 0.7초 (LiveKit 플러그인으로 직접 측정, 실제 통화는 미확인)

# 이브 예약 전화·편지 음성·작은 정리 (2026-12-10)
- [x] 인트로 인사 미리보기: 이름이 없으면 '우리 우리 아이' 대신 '친구'로 부름 (브라우저 확인)
- [x] 백엔드 설치 목록에 `psutil`·`certifi`, pyproject에 `livekit-plugins-simli` 추가
- [x] 12/24 홈 맨 위 '오늘 밤 산타가 먼저 거는 전화' 카드: 오후 7·8·9시 예약, 지난 시각 막기, 시간 없으면 충전 버튼, 다 지나면 바로 걸려오기 (`?eveAt=`로 브라우저 확인)
- [x] 통화 화면 `?incomingAt=시각`: 울릴 시각·남은 시간 표시, 1초마다 시계 확인, 화면 꺼짐 방지, 12시간 넘거나 잘못된 링크는 홈으로 (브라우저 확인)
- [x] 편지 답장 '산타 목소리로 듣기' (`/api/letters/[id]/voice`): 키 있는 로컬 서버에서 재생·멈춤·다시 듣기, 다른 사용자 404, 비로그인 401, 키 없으면 안내 문구
- [x] 회귀 테스트 18개, 운영 빌드, `agent.py` 컴파일
- [ ] 실제 휴대폰에서 이브 예약: 화면 꺼짐 방지와, 오래 기다린 뒤 벨소리가 울리는지 (특히 iPhone)
- [ ] Vercel에 `ELEVENLABS_API_KEY` 추가 (보호자)

# 수첩 봉인 도장 개선 (2026-12-11)
- [x] 'S' 원 도장을 밀랍 도장 SVG로 교체 (`WaxSealStamp.tsx`): 녹아 퍼진 가장자리, 눌린 안쪽 면, 광택
- [x] 도장에 아이 이름 첫 글자 금박 각인, 이름이 없으면 북극성
- [x] 둘레에 '북극 산타 우체국 · 연도 크리스마스 · 접수 완료' 소인 링
- [x] 찍히는 순간 '쿵' 소리 → 차임, 진동 35ms(지원 기기), 금빛 가루. 동작 줄이기 설정에서는 움직임 없음
- [x] 브라우저에서 '서준' 입력 후 봉인 화면 확인, 콘솔 오류 없음, 운영 빌드 통과
- [ ] 실제 휴대폰에서 소리·진동 느낌 확인 (iPhone 사파리는 진동 미지원)

# 약관·개인정보처리방침·환불정책 최소 공개 재작성 (2026-12-11)
- [x] 데이터 흐름 분석: 서버 보관 / 기기에만 저장 / 통화 중 일시 처리 / 개인정보 없는 데이터, 업체별 실제 전달 항목
- [x] 개인정보처리방침: 처리위탁(Supabase·토스페이먼츠), 국외 이전(Vercel·LiveKit·Deepgram·DeepSeek)만 남김. ElevenLabs·Anam·Simli·카카오·구글 제외 (사용자 결정)
- [x] 통화 백엔드 로그에서 아이의 말·채팅·선물 내용 제거 (글자 수만)
- [x] 환불: 편지 사용분 반영(시간·횟수·편지 중 가장 많이 쓴 쪽), 결제 7일 후 10% 위약금 공제, 환불 확인 창 문구 (사용자 승인)
- [x] 이용약관: 책임 제한, 서비스 변경·중단, 권리 귀속, 탈퇴 시 이용권 소멸, 이용 제한
- [x] 011 마이그레이션(약관 요약 문구), 결제 화면 환불 조건 문구
- [x] 회귀 테스트 17개 통과 (편지 환불 기대값 9,900 → 4,950으로 수정), 위약금 계산 직접 확인, 운영 빌드, agent.py 컴파일, 브라우저로 세 탭 확인
- [ ] 운영 DB에 011 적용
- [ ] 만 14세 미만 보호자 동의 절차

# 개인정보처리방침 법정 최소 공개·영업비밀 보호 (2026-12-11)
- [x] 본문은 처리 목적·항목 중심, 업체명·기술명 제거. 법정 공개 업체는 '업체 상세보기'(접힘)로 분리
- [x] 산타 대사·음성 검증: 아이 이름과 칭찬·약속·선물 힌트, 아이가 한 말이 산타 대사로 되풀이됨 → ElevenLabs·Anam도 아동 개인정보를 받으므로 공개 대상에 다시 넣음
- [x] DeepSeek·ElevenLabs·Anam 약관 확인 (계약 상대, 학습 사용, 보관, 아동 조항)
- [x] 통화 에이전트 `record=False`: LiveKit Cloud 녹화 업로드를 코드로 항상 끔
- [x] 디스크에 통화 원문 로그 파일 없음 확인 (agent.py는 콘솔에만 출력)
- [x] 운영 빌드, agent.py 컴파일, 브라우저로 본문·상세보기 확인
- [x] LiveKit Cloud 대시보드에서 이전 통화 녹화·대화 기록 확인·삭제 (보호자)
- [x] ElevenLabs 학습 사용 끄기, Anam 무보관(ZDR) 문의 (보호자)
- [ ] 외부 AI로 가는 아이 정보 최소화 (이름 가명 처리 등)

# 보호자(법정대리인) 동의 (2026-12-11)
- [x] 시행령 제17조의2·법 제22조의2·제28조의8 원문 확인 (국가법령정보센터)
- [x] 국내 유사 서비스 5곳 처리방침 비교
- [x] 012 마이그레이션: guardian_consents (항목별 동의, 버전, 확인 방법, 메일 발송 결과, 확인 시각, 이메일 해시, RLS)
- [x] `/api/guardian-consent`: 상태 조회 · 항목별 동의 후 회원 이메일로 확인 코드 · 코드 확인
- [x] 통화 발급(실제 통화만)·편지 작성·답장 음성에서 동의 확인 (403 GUARDIAN_CONSENT_REQUIRED)
- [x] 보호자 팝업(ParentGateModal)에 동의 단계 통합, 통화·편지 화면 연결 (별도 동의 화면 없음)
- [x] 수첩·첫 진입 이름 입력에 '이 기기에만 저장' 안내
- [x] 외부 AI로 보낼 수 있던 미사용 API 2개 삭제
- [x] 커머스 회귀 테스트 18개 통과 (동의 테스트 6-c2 추가), 운영 빌드, 브라우저로 동의 흐름 확인
- [x] 처리방침에 동의 확인 방법·기록 항목 반영 (사용자 승인)
- [x] (취소) Supabase Magic Link 템플릿 교체 — 보호자 동의 절차를 없애 필요 없음
- [ ] 개인정보보호위원회에 보호자 계약(제4호)으로 아이 정보 처리 가능한지 문의 (보호자, 권장)
- [x] 국외 이전 동의 체크 제거 (처리방침 공개로 진행, 사용자 결정), 약관에 만 14세 이상 보호자 회원
- [ ] DeepSeek → OpenAI 코드 교체 (agent.py LLM_PROVIDER=openai, 편지 답장 API). 처리방침 표기는 먼저 바꿈

# 보호자 동의 절차 제거 (2026-12-11, 사용자 결정)
- [x] 보호자 팝업 동의 단계·동의 API·서버 확인 제거, 통화·편지 화면 원복 (실제 통화 회원 전용은 유지)
- [x] 처리방침: 아이 정보를 보호자 이용계약 이행(제15조 제1항 제4호) 근거로 정리, 동의 기록·확인 메일 문구 삭제
- [x] Supabase Magic Link 템플릿 안내 삭제 (더 이상 필요 없음)
- [x] 회귀 테스트 17개 통과, 운영 빌드

# 회원 가입 약관 동의 (2026-12-11)
- [x] 013 마이그레이션 `terms_agreements` (로컬 적용)
- [x] 운영 DB에 013 적용 (2026-12-11)
- [x] 이메일 가입 탭: 만 19세 이상 보호자 확인·이용약관 동의 필수, 처리방침은 링크
- [x] 카카오·구글 가입·동의 이력 없는 기존 회원: 로그인 직후 / 결제 화면에서 `/login/terms` 한 번
- [x] 주문 API 동의 확인(403 TERMS_AGREEMENT_REQUIRED), 세션 API termsAgreed
- [x] 결제 화면 체크 문구 정리 (상품 정보·환불 정책 확인, 결제 동의)
- [x] 약관 제3조·처리방침 3장 만 19세, 처리방침 1장 약관 동의 기록 추가
- [x] 회귀 테스트 18개 통과, 운영 빌드, 브라우저 확인 (결제 화면 → 약관 화면 → 결제 화면, 가입 탭 체크 전 버튼 잠김)
- [ ] 실제 Supabase로 카카오·구글·이메일 인증 경로 확인 (배포 후)

# 이브 전 통화 품질 수정 (2026-12-23)
- [x] 통화 종료 판단을 통화 서버 한 곳으로 모으고, 분명한 작별일 때만 끊기
- [x] 산타 말이 끝난 뒤의 아이 대답은 메아리로 버리지 않기
- [x] 통화 프롬프트에 안전 규칙(선물 확약 금지, 힘든 이야기는 어른에게, 개인정보 묻지 않기) 추가
- [x] 통화 프롬프트에 오늘 날짜·시기(이브, 당일, 크리스마스 이후) 추가
- [x] 산타가 20초(실시간 아바타 30초) 안에 말하지 않으면 '다시 걸기' 화면, 시간 미차감, 관리자 메일
- [ ] 통화 서버와 화면을 함께 배포한 뒤 실제 휴대폰으로 통화 확인 (스피커폰 최대 음량 포함)
- [ ] 운영에 `RESEND_API_KEY`가 있는지 확인 (없으면 미응답 메일이 가지 않고 로그만 남음)
