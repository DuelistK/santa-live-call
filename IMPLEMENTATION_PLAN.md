# IMPLEMENTATION_PLAN.md — Santa Live Call Supabase PostgreSQL 전환 계획 및 구현 기록

- **기준 커밋:** `db341ad`
- **작업 브랜치:** `feat/supabase-postgresql-migration` (운영 `main` 미푸시)
- **목표:** 기존 `node:sqlite` 단일 파일 DB를 상용 운영·서버리스(Vercel) 멀티 인스턴스 환경에 적합한 **Supabase PostgreSQL (`postgres.js` + Supavisor Transaction Pooler)** 기반으로 전환하고, 결제 무결성·행 잠금·RLS 보안·데이터 이전 검증을 완료합니다.

---

## 1. 기존 구조 분석 및 전환 설계 요약

| 영역 | 기존 (`db341ad`, SQLite) | 전환 후 (Supabase PostgreSQL) |
|---|---|---|
| **DB 드라이버** | `node:sqlite` (`DatabaseSync`, 동기식) | `postgres` (`postgres.js`, 비동기식, `prepare: false`) + 개발/테스트 전용 임베디드 `@electric-sql/pglite` |
| **연결 풀링** | 단일 프로세스 로컬 파일 | Supavisor Transaction Pooler (`:6543`, Vercel `max: 1`, 로컬 `max: 10`) + 마이그레이션용 Direct URL (`:5432`) |
| **스키마/타입** | SQLite `TEXT`/`INTEGER(0/1)` 14개 테이블 | PostgreSQL `TIMESTAMPTZ`, `BOOLEAN`, `JSONB`, `CHECK (>= 0)` 음수 방지 제약, `schema_migrations` 포함 15개 테이블 |
| **트랜잭션 & 동시성** | `BEGIN IMMEDIATE` (단일 파일 잠금) | `sql.begin()` ACID 트랜잭션 + 사용자·주문·권한·세션 단위 `SELECT ... FOR UPDATE` 행 잠금 (멀티 인스턴스 안전) |
| **아이 프로필 격리** | 브라우저 `localStorage` 중심 | `call_sessions`, `santa_letters`, `advent_claims`에 `child_profile_id` 컬럼 및 복합 인덱스 추가 |
| **보안 & Data API** | 로컬 파일 접근만 존재 | 15개 전 테이블 `ROW LEVEL SECURITY` 활성화 + Supabase `anon`/`authenticated` 역할 권한 전면 회수(Default-Deny) |
| **운영 Fail-Closed** | `/tmp` 자동 폴백 가능 | `NODE_ENV=production`에서 `DATABASE_URL` 미설정 시 즉시 `503 DATABASE_URL_REQUIRED_IN_PRODUCTION` 차단 |

---

## 2. 인증 구조 검토 결론 (Supabase Auth 미도입 사유)

> **2026-12-08 변경:** 쿠키만으로는 기기를 바꾸면 구매한 통화 시간이 사라지므로, **결제는 로그인 회원만** 하도록 Supabase Auth(이메일·구글·카카오) 로그인을 도입했습니다. 아래 결론 중 "Supabase Auth 미도입"은 더 이상 유효하지 않습니다. HMAC 세션 쿠키는 그대로 세션의 기준으로 쓰고, Supabase Auth는 로그인 순간의 신원 확인에만 씁니다 (`context-notes.md`, `docs/AUTH_SETUP_GUIDE.md` 참고).

- 기존 앱은 보호자 가입 장벽 없이 즉시 체험할 수 있는 **HMAC-SHA256 서명 `HttpOnly` 세션 쿠키(`santa_uid_session`) + 보호자 잠금 게이트(`ParentGateModal`) + 별도 관리자 인증(`ADMIN_ACCESS_KEY`)**으로 동작합니다.
- Supabase PostgreSQL로 전환한다고 해서 기존 세션을 Supabase Auth로 강제 교체하면 기존 사용자 식별자(`usr_*`)와 체험 흐름이 깨지고, 불필요한 이메일/비밀번호 온보딩 마찰이 발생합니다.
- 따라서 **기존 HMAC 세션 인증을 유지**하되:
  1. 모든 DB 접근은 반드시 Next.js 서버 API 라우트에서만 수행하고, 각 API가 `user.id` 소유권 및 `child_profile_id` 범위를 검증합니다.
  2. PostgreSQL 레벨에서 전 테이블 RLS 활성화 + `anon`/`authenticated` 권한을 회수하여 브라우저가 Supabase Data API로 직접 DB를 조회·변조하는 경로를 원천 차단합니다.
  3. 추후 다기기 동기화(계정 로그인)가 필요할 때 기존 `users.email` 컬럼과 연동하는 점진적 업그레이드 경로를 열어둡니다.

---

## 3. Supabase Storage 적합성 검토 (파일·미디어 저장 전략)

아동 개인정보 보호(COPPA / 국내 아동 개인정보 보호 가이드라인)와 원가·보안 리스크를 기준으로 콘텐츠별 저장 방식을 검토한 결과입니다.

| 콘텐츠 | 현재 저장 방식 | Supabase Storage 도입 판단 | 권장 정책 |
|---|---|---|---|
| **산타 편지 텍스트/답장** | PostgreSQL `santa_letters` | 불필요 (DB 텍스트) | 현재 PostgreSQL 유지 |
| **산타 편지 이미지/배경** | 정적 에셋(`frontend/public/images/`) | 불필요 (CDN 정적 파일이 더 빠르고 무료) | 현재 정적 배포 유지 |
| **크리스마스 착한 어린이 인증서** | 브라우저 HTML5 Canvas 즉시 생성·다운로드 | **이전 불필요** (서버에 아동 이름/이미지 미보관으로 개인정보 리스크 0) | 현행 클라이언트 생성 유지 |
| **추억 콘텐츠 (통화 요약·도장)** | PostgreSQL + `localStorage` | 텍스트 데이터이므로 DB 적합 | DB 저장 유지 |
| **사용자/아이 프로필 이미지** | 현재 텍스트/아바타 기반(미업로드) | 추후 사진 업로드 기능 추가 시 **비공개 버킷(`private`)** 적합 | 비공개 버킷 + 서버 발급 단기 Signed URL(5~15분 만료) |
| **보호자 동의 하이라이트 영상·음성 기록** | 브라우저 `MediaRecorder` 로컬 Blob 생성·다운로드 | **기본값은 기기 로컬 유지(추천)**. "클라우드 영구 보관(유료 옵션)" 도입 시에만 Supabase Storage **비공개 버킷** 사용 | 명시적 보호자 동의 필수 · `public=false` · `user_id/{child_profile_id}/` 경로 격리 · 5분 만료 Signed URL · 보존기간 후 자동 삭제(예: 30~90일) |

**결론:** 현 단계에서 기존 클라이언트/정적 저장 구조가 정상 작동하고 아동 프라이버시 측면에서도 가장 안전하므로 **무조건 Storage로 이전하지 않습니다.** 추후 "클라우드 추억 보관" 기능을 열 때만 위 비공개 버킷 + Signed URL 정책으로 확장합니다.

---

## 4. 단계별 완료 현황

1. [x] 기존 SQLite 구조 및 배포 환경 분석, 작업 브랜치(`feat/supabase-postgresql-migration`) 생성
2. [x] PostgreSQL 호환 마이그레이션 3종(`001` 스키마·제약, `002` RLS·Data API 차단, `003` 상품 시드) 작성
3. [x] `postgres.js` (Supavisor `prepare: false`) + 개발/테스트 임베디드 `PGlite` 비동기 DB 계층 구현
4. [x] `auth.ts`, `payments/service.ts`, 16개 API 라우트(헬스체크 `/api/health/db` 포함) 비동기 PostgreSQL 전환
5. [x] 기존 SQLite → PostgreSQL 무손실 데이터 이전 및 정합성 체크섬 CLI (`migrate-sqlite-to-postgres.mjs`) 구현
6. [x] `next build`(30/30), PostgreSQL 심화 테스트(연결 실패·롤백·CHECK·RLS·SQLite 이전), 11개 커머스/동시성 회귀 테스트, 재시작 보존, 운영 보안 가드 검증 완료
7. [x] 운영·보안·결제 연동 문서 4종 작성/갱신 완료
8. [x] 원격 Supabase Seoul(`ap-northeast-2`, PostgreSQL 17.12) 실연결 · TLSv1.3 확인 · IPv6 Direct → Session Pooler(`:5432`) 폴백 적용 · 마이그레이션 3종(15개 테이블/RLS/6종 시드) 적용 · 11/11 회귀/동시성 테스트 · 서버 재시작 보존 · LiveKit 영상통화 회귀 · 합성 테스트 데이터 정리(`cleanup-test-data.mjs`) · Vercel `icn1` 리전 충돌 점검 완료
9. [ ] *(승인 후 진행)* `main` 브랜치 병합 · Vercel 운영 환경변수 등록 · PG사 어댑터 구현 · 프로덕션 배포
