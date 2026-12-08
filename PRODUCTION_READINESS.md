# PRODUCTION_READINESS.md — 상용 출시 준비 점검표

기준 브랜치: `feat/supabase-postgresql-migration`

---

## 1. 완료된 상용 기반 항목 (검증 통과)

### 데이터베이스 · 동시성 · 무결성
- [x] PostgreSQL 호환 마이그레이션 3종 (`001` 15개 테이블·CHECK 제약·인덱스, `002` 전 테이블 RLS + Data API 권한 회수, `003` 상품 초기 시드)
- [x] `postgres.js` 기반 비동기 DB 계층 + Supavisor Transaction Pooler(`prepare: false`, 서버리스 `max: 1`) 설정
- [x] 결제 승인·이용권 지급·영상통화 차감·환불 회수·구독 갱신·동시 통화 방지 전체에 `SELECT ... FOR UPDATE` 행 잠금 적용
- [x] DB `CHECK (>= 0)` 제약조건으로 음수 잔액 원천 차단 및 `UNIQUE` 제약으로 멱등성 보장
- [x] DB 연결 실패 시 비밀번호·접속 문자열 마스킹 및 안전한 `503` 응답 처리
- [x] 운영(`NODE_ENV=production`) 환경에서 `DATABASE_URL` 미설정 시 Fail-Closed(`503`) 차단
- [x] 기존 SQLite → PostgreSQL 무손실 이전 및 잔액 체크섬 검증 스크립트 (`migrate-sqlite-to-postgres.mjs`) 검증 완료

### 보안 · 인증 · 접근 제어
- [x] 기존 HMAC-SHA256 서명 `HttpOnly` 사용자 세션 유지 + 모든 서버 API에서 `user.id` 소유권 검증
- [x] 타 사용자 주문 승인·환불·통화 세션 접근 차단(`404`) 자동 테스트 통과
- [x] 아이 프로필(`child_profile_id`)별 편지·어드벤트·통화 세션 격리 검증 통과
- [x] 관리자 콘솔(`/admin`) 무인증 차단(`401`), 운영 환경 `ADMIN_ACCESS_KEY` 미설정 시 차단(`503`), 감사 로그 기록
- [x] 운영 환경 Mock 결제 및 테스트 웹훅 원천 차단(`403`)
- [x] 카드번호·CVC·비밀키·DB URL 저장 및 로그 마스킹 적용

### 기존 기능 및 빌드
- [x] Next.js 15 프로덕션 빌드 (`npm run build`, 30/30 라우트, TypeScript/ESLint 0 오류)
- [x] 기존 실시간 양방향 산타 영상통화(LiveKit, Anam, Deepgram, DeepSeek, ElevenLabs v4 Turbo) 코드 무변경 유지
- [x] 하단 4개 탭(홈·산타 편지·산타 추적·추억), 결제/구독 UI, 관리자 콘솔 전 라우트 HTTP 200 검증

---

## 2. 출시 전 남은 작업 (실제 운영 연결 및 외부 계약 필요)

| 우선순위 | 항목 | 상태 | 담당 / 선행 조건 |
|---|---|---|---|
| **P0** | **Supabase 운영/스테이징 프로젝트 생성 및 연결** | 미실시 | 사용자가 Supabase 프로젝트 생성 후 `DATABASE_URL`(6543), `DIRECT_URL`(5432) 설정 → `migrate-postgres.mjs` 실행 및 `/api/health/db` 원격 검증 |
| **P0** | **원격 Supabase 대상 E2E 회귀 테스트 실행** | 미실시 | 실제 원격 Supabase 연결 정보 확보 후 `test-commerce.mjs` + PITR 백업 점검 |
| **P0** | **운영 보안 시크릿 설정** | 미실시 | `SANTA_SESSION_SECRET`(32B+), `ADMIN_ACCESS_KEY` 강력한 난수로 배포 환경변수 등록 |
| **P0** | **실제 PG사 계약 및 어댑터 구현** | 대기 | PG 계약 및 공식 API 문서 수령 후 `pgProvider.ts` + `store/checkout/page.tsx` 구현 |
| **P1** | **상품 최종 가격 확정** | 미확정 | 관리자 콘솔(`/admin`)에서 가격 확정 및 `price_status='confirmed'` 전환 |
| **P1** | **법무·사업자 정보 기재** | 대기 | `/legal` 페이지에 실제 상호·사업자번호·통신판매업번호·고객센터 정보 반영 |
| **P1** | **백엔드 LiveKit Agent 클라우드 배포** | 대기 | 현재 로컬 실행 중인 `backend/agent.py`를 LiveKit Cloud Agents / Docker 서버에 상시 배포 |
| **P2** | **모바일 앱 출시 시 인앱결제 심사** | 대기 | iOS Apple IAP (`appleIapProvider.ts`) · Android Google Play (`googlePlayProvider.ts`) 연결 및 스토어 심사 |
| **P2** | **2차 정밀 검수 · 부하 테스트 · 모니터링** | 예정 | 실제 Supabase + PG 샌드박스 연결 후 동시 접속 부하 테스트 및 에러 알림(Sentry 등) 연동 |
