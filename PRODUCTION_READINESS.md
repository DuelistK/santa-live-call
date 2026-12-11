# PRODUCTION_READINESS.md — 상용 출시 준비 점검표

기준 브랜치: `feat/supabase-postgresql-migration`

---

## 1. 완료된 상용 기반 항목 (검증 통과)

### 데이터베이스 · 동시성 · 무결성 (원격 Supabase Seoul 실연결 검증 완료)
- [x] 원격 Supabase Seoul(`ap-northeast-2`, PostgreSQL 17.12) 실연결 및 TLSv1.3(`TLS_AES_256_GCM_SHA384`) 암호화 검증
- [x] Direct Connection IPv6 전용(`ENOTFOUND`) 환경 대응: `migrate-postgres.mjs` 자동 Session Pooler(`:5432`) 폴백 및 가이드 반영
- [x] 원격 Supabase에 PostgreSQL 마이그레이션 3종 적용 및 재실행 멱등성 확인 (15개 테이블 · 51개 CHECK/UNIQUE 제약 · 초기 상품 6종 시드)
- [x] 원격 Supabase 15개 전 테이블 RLS 활성화(`relrowsecurity=true`), `anon`/`authenticated` 권한 0건, Data API Disabled 확인
- [x] 원격 Supabase 대상 결제 승인·이용권 지급·영상통화 차감·환불 회수·구독 전체 라이프사이클·동시 통화 차단(`409`)·동시 중복 결제/웹훅 멱등성(11/11) 및 트랜잭션 롤백·음수 CHECK 검증 통과
- [x] 원격 Supabase 대상 서버 완전 재시작 후 데이터 보존 검증 통과 (`480s` 잔액·결제·편지 보존)
- [x] 검증 종료 후 `cleanup-test-data.mjs`로 합성 테스트 데이터 전량 정리 완료 (초기 상품 6종만 보존, 사용자/주문 테이블 0건)
- [x] Vercel Function Region Seoul(`icn1`) 리전 충돌 여부 점검 완료 (`vercel.json`·`preferredRegion`·`edge` 충돌 없음, `VERCEL` 서버리스 풀링 `max: 1` 자동 적용)
- [x] DB 연결 실패 시 비밀번호·접속 문자열 마스킹, 운영 `DATABASE_URL` 미설정 Fail-Closed(`503`), 기존 SQLite → PostgreSQL 무손실 이전 검증 완료

### 보안 · 인증 · 접근 제어
- [x] 기존 HMAC-SHA256 서명 `HttpOnly` 사용자 세션 유지 + 모든 서버 API에서 `user.id` 소유권 검증
- [x] 타 사용자 주문 승인·환불·통화 세션 접근 차단(`404`) 자동 테스트 통과
- [x] 아이 프로필(`child_profile_id`)별 편지·어드벤트·통화 세션 격리 검증 통과
- [x] 관리자 콘솔(`/admin`) 무인증 차단(`401`), 운영 환경 `ADMIN_ACCESS_KEY` 미설정 시 차단(`503`), 감사 로그 기록
- [x] 운영 환경 Mock 결제 및 테스트 웹훅 원천 차단(`403`)
- [x] 카드번호·CVC·비밀키·DB URL 저장 및 로그 마스킹 적용

### 기존 기능 및 빌드
- [x] Next.js 15 프로덕션 빌드 (`npm run build`, 30/30 라우트, TypeScript/ESLint 0 오류)
- [x] 기존 실시간 양방향 산타 영상통화 회귀 검증 완료 (`backend/agent.py` 구문 검증, LiveKit 실토큰 JWT 발급 `demoMode=false`, 통화 연결 전 종료 시 0초 미차감 확인)
- [x] 하단 4개 탭(홈·산타 편지·산타 추적·추억), 영상통화(`/call`), 결제/구독(`/store`), 관리자 콘솔(`/admin`) 원격 Supabase 연결 상태 HTTP 200 검증

---

## 2. 출시 전 남은 작업 (실제 운영 배포 및 외부 계약 필요)

| 우선순위 | 항목 | 상태 | 담당 / 선행 조건 |
|---|---|---|---|
| **P0** | **운영 DB에 013 마이그레이션 적용 (회원 약관 동의 기록)** | 미실시 | 이 변경을 배포하기 전에 적용해야 함. 적용 전에 배포하면 로그인·결제 화면의 약관 동의 확인에서 오류가 남 |
| **P0** | **Supabase SSL 서버 측 강제 활성화 및 `DIRECT_URL` 전환** | 권장 | Supabase Dashboard `Settings → Database → Enforce SSL on incoming connections` 활성화; IPv4 환경 CI/로컬은 `DIRECT_URL`을 Session Pooler(`:5432`)로 설정 |
| **P0** | **Vercel 운영 환경변수 등록 및 Root Directory(`frontend`) 확인** | 미실시 | `DATABASE_URL`(:6543), `SANTA_SESSION_SECRET`(32B+), `ADMIN_ACCESS_KEY`(강력 난수), `SANTA_AUTO_MIGRATE=false`, `NEXT_PUBLIC_ALLOW_MOCK_PAYMENT=false`, LiveKit/Gemini 키 등록 |
| **P0** | **실제 PG사 계약 및 어댑터 구현** | 대기 | PG 계약 및 공식 API 문서 수령 후 `pgProvider.ts` + `store/checkout/page.tsx` 구현 |
| **P0** | **12/24 전 동시 통화 상한(`MAX_CONCURRENT_CALLS`) 설정** | 미실시 | Anam·ElevenLabs·LiveKit·LLM 요금제의 동시 접속 한도를 확인해 가장 작은 값보다 조금 낮게 Vercel 환경변수로 등록. 비우면 제한 없음 |
| **P1** | **Vercel에 편지 AI 키 추가 (`DEEPSEEK_API_KEY`, `ELEVENLABS_API_KEY`)** | 미실시 | 없으면 편지 답장은 고정 문장, '산타 목소리로 듣기'는 '지금은 들려줄 수 없어요'로 나옴. 목소리·모델을 통화와 다르게 쓰려면 `ELEVENLABS_VOICE_ID`·`ELEVENLABS_MODEL`도 넣음 |
| **P1** | **운영/개발 Supabase 프로젝트 분리 및 PITR 백업 활성화** | 권장 | 유료 결제 오픈 시 개발 검증용 DB와 별도의 Production Supabase 프로젝트 분리 및 Pro + PITR 활성화 |
| **P1** | **상품 최종 가격 확정** | 미확정 | 관리자 콘솔(`/admin`)에서 가격 확정 및 `price_status='confirmed'` 전환 |
| **P1** | **법무·사업자 정보 기재** | 대기 | `/legal` 페이지에 실제 상호·사업자번호·통신판매업번호·고객센터 정보 반영 |
| **P1** | **개인정보 처리위탁·국외 이전 표에 AI 언어 모델 제공사 기재** | 완료 (2026-12-11) | `OVERSEAS_TRANSFERS`에 DeepSeek(중국) 기재. 통화 LLM을 바꾸거나 더하면(`LLM_PROVIDER`) 이 표도 함께 고침 |
| **P1** | **운영 DB에 011 마이그레이션 적용** | 완료 (2026-12-11, 012도 함께 적용) | 상점·결제 화면의 약관 요약 문구를 새 환불 정책에 맞춤 (`node --env-file=.env.local scripts/migrate-postgres.mjs`) |
| **P0** | **AI 업체 학습·보관 설정 정리 (아동 정보)** | 일부 완료 (2026-12-11 보호자 확인: ElevenLabs 학습 끔, Anam ZDR 처리). DeepSeek 남음 | DeepSeek는 API 입력을 학습에 쓸 수 있고 끄는 방법이 공개돼 있지 않으며 중국 서버에 보관(기간 미공개). ElevenLabs는 기본적으로 학습에 쓰고 만 18세 미만 이용을 금지, Anam은 무보관(ZDR) 아니면 녹화 30일 보관·만 16세 미만 대상 아님. 학습에 쓰면 위탁이 아니라 제3자 제공으로 볼 수 있음. ElevenLabs 'Improve the models' 끄기, Anam ZDR 문의, 아이 이름 가명 처리 또는 학습하지 않는 LLM으로 교체 검토 |
| **P1** | **LiveKit Cloud 세션 녹화 기록 확인·삭제** | 완료 (2026-12-11 보호자 확인) | `record=False`를 넣기 전에는 프로젝트 설정을 따랐음. 대시보드에서 저장된 통화 녹음·대화 기록이 있으면 삭제하고 프로젝트 녹화 설정도 끔 |
| **P1** | **아동 정보 처리 근거 확인 (보호자 동의 없이 계약 이행)** | 사용자 결정으로 동의 절차 없음 | 아이 정보를 보호자 계약(제15조 제1항 제4호)으로 처리하고 국외 이전도 처리방침 공개로 진행. 정보주체인 아이가 계약 당사자가 아니라 이 근거가 인정되는지 확인되지 않음. 개인정보보호위원회(아동·청소년 담당 02-2100-3057) 확인 권장. 학습에 쓰는 AI 업체(현재 DeepSeek)는 런칭 전 교체 필수 |
| **P1** | **백엔드 LiveKit Agent 클라우드 배포 및 실통화 오디오/비디오 종단 테스트** | 대기 | 현재 로컬 실행 중인 `backend/agent.py`를 LiveKit Cloud Agents / Docker 서버에 상시 배포 후 실제 브라우저 마이크·아바타 종단 통화 검수 |
| **P2** | **모바일 앱 출시 시 인앱결제 심사** | 대기 | iOS Apple IAP (`appleIapProvider.ts`) · Android Google Play (`googlePlayProvider.ts`) 연결 및 스토어 심사 |
| **P2** | **2차 정밀 검수 · 부하 테스트 · 모니터링** | 예정 | Vercel 스테이징 배포 후 다중 동시 접속 부하 테스트 및 에러 알림(Sentry 등) 연동 |
