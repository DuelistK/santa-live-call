# Supabase PostgreSQL 연동 · 마이그레이션 · 보안 · 백업 운영 가이드

본 문서는 Santa Live Call의 운영 데이터베이스를 **Supabase PostgreSQL**에 연결하고 안전하게 운영하기 위한 절차서입니다.

---

## 1. Supabase Dashboard에서 확인·설정할 항목

### Step 1. 프로젝트 생성
1. [Supabase Dashboard](https://supabase.com/dashboard) 접속 → **New Project**
2. Region은 한국 사용자 지연 최소화를 위해 **`Northeast Asia (Seoul) — ap-northeast-2`** 권장
3. 강력한 Database Password 생성 후 별도 암호 관리자에 보관 (**소스코드·Git·문서에 절대 기록 금지**)

### Step 2. 연결 문자열 2개 확인 (매우 중요)
**Supabase Dashboard → 상단 `Connect` 버튼(또는 `Project Settings` → `Database`)**에서 2가지 URL을 모두 복사합니다.

| 환경변수명 | Dashboard 위치 | 포트 | 용도 |
|---|---|---|---|
| `DATABASE_URL` | **Connection String → Transaction pooler (Supavisor)** | `6543` | Next.js / Vercel 서버리스 런타임 쿼리 (`prepare: false`, IPv4 지원) |
| `DIRECT_URL` | **Connection String → Session pooler (IPv4 환경 권장)** 또는 **Direct connection (IPv6 환경)** | `5432` | 스키마 마이그레이션(`migrate-postgres.mjs`), 데이터 이전, `pg_dump` 백업 |

> **주의 (IPv6 & 서버리스 풀링):**
> - **Vercel / Windows / GitHub Actions 등 IPv4 전용 네트워크**에서는 Supabase `Direct connection`(`db.<ref>.supabase.co:5432`)이 IPv6(`AAAA`) 레코드만 제공하여 `ENOTFOUND` 오류가 발생합니다. 이 경우 **Connect → Session pooler (Port `5432`, `aws-1-ap-northeast-2.pooler.supabase.com`)** URI를 `DIRECT_URL`로 사용하세요. (`migrate-postgres.mjs`도 `DIRECT_URL`의 IPv6 `ENOTFOUND` 감지 시 자동으로 Session Pooler `:5432` 경로로 폴백합니다.)
> - Vercel 런타임 `DATABASE_URL`은 반드시 **`6543` Transaction Pooler**를 사용해야 `max_connections` 고갈을 방지할 수 있습니다.
> - **Vercel 리전 정합성:** Supabase `Northeast Asia (Seoul, ap-northeast-2)`와 Vercel Function Region `Seoul (icn1)`을 일치시키며, 코드 내에 `vercel.json` 리전 오버라이드나 `preferredRegion` / `runtime = "edge"` 충돌이 없음을 확인했습니다.

### Step 3. SSL 및 Data API 보안 설정 확인
1. **Project Settings → Data API**: **Disabled** 유지 권장 (본 앱은 Next.js 서버 API만 DB에 직접 접근하며 브라우저에서 PostgREST Data API를 사용하지 않습니다).
2. 마이그레이션 `002_supabase_rls_security.sql`이 **모든 15개 테이블에 RLS 활성화 + `anon`/`authenticated` 권한 전면 회수**를 자동 적용합니다.
3. **Project Settings → Database → SSL Configuration**: 클라이언트는 기본 `ssl: "require"`(TLSv1.3)로 연결하지만, 운영 전환 전 Dashboard에서 **"Enforce SSL on incoming connections"**를 활성화하면 비암호화 연결을 서버 측에서도 원천 차단할 수 있습니다.
4. Dashboard **Advisors → Security Advisor**에서 `RLS Disabled in Public` 경고가 **0건**인지 확인하세요.

---

## 2. 환경 분리 (개발 · 테스트 · 운영)

| 환경 | 권장 DB 구성 | `NODE_ENV` | Mock 결제 | 비고 |
|---|---|---|---|---|
| **로컬 개발** | `DATABASE_URL` 미설정 시 임베디드 PostgreSQL(`@electric-sql/pglite`, `frontend/data/pglite-dev`) 또는 개발용 Supabase 프로젝트 | `development` | 허용 | 동일 PostgreSQL SQL·트랜잭션 검증 |
| **스테이징 / QA** | 별도 Supabase Staging 프로젝트 (또는 Supabase Branching) | `test` / `staging` | 테스트용 제한 허용 | 실제 PG 샌드박스 및 부하 테스트 |
| **운영 (Production)** | 전용 Supabase Production 프로젝트 (`DATABASE_URL` 필수) | `production` | **서버에서 원천 차단(403)** | `DATABASE_URL` 미설정 시 `503` Fail-Closed |

---

## 3. 스키마 마이그레이션 및 시드 실행 절차

### 방법 A. CLI로 원격 적용 (권장)
```bash
# 1. frontend/.env.local에 DATABASE_URL(:6543) 및 DIRECT_URL(Session pooler :5432 권장) 설정 (비밀번호 커밋 금지)
# 2. PostgreSQL 마이그레이션 3종(스키마 · RLS 보안 · 초기 상품 시드) 멱등 실행
cd frontend
node --env-file=.env.local scripts/migrate-postgres.mjs
```

### 원격 개발 DB 회귀 테스트 후 테스트 데이터 정리
개발/검증용 Supabase DB에서 회귀 테스트(`scripts/test-commerce.mjs`)를 실행한 뒤에는 반드시 전용 정리 스크립트로 합성 테스트 데이터(`usr_pg_*`, `usr_persist_*`, `TEST_SMOKE_*` 등)만 제거하여 초기 시드 상품 6종 외의 테스트 레코드가 남지 않도록 관리합니다.
```bash
cd frontend
# 사전 대상 건수 확인
node --env-file=.env.local scripts/cleanup-test-data.mjs --dry-run
# 합성 테스트 데이터만 안전 삭제 (초기 시드 상품 6종 및 실제 사용자 데이터 보존)
node --env-file=.env.local scripts/cleanup-test-data.mjs
```

### 방법 B. Supabase Dashboard SQL Editor 수동 실행
순서대로 실행합니다:
1. `frontend/db/migrations/postgres/001_postgres_commerce_schema.sql`
2. `frontend/db/migrations/postgres/002_supabase_rls_security.sql`
3. `frontend/db/migrations/postgres/003_seed_default_products.sql`
4. `frontend/db/migrations/postgres/004_user_auth_identity.sql`
5. `frontend/db/migrations/postgres/005_launch_price_lineup.sql` (출시 가격표. 실행 후 `schema_migrations`에 기록하려면 방법 A를 쓰세요)
6. `frontend/db/migrations/postgres/006_upsell_30m_validity.sql` (10분권 유효기간 90일, 30분권 문구)
7. `frontend/db/migrations/postgres/007_trim_10m_features.sql` (10분권 혜택 문구 정리)
8. `frontend/db/migrations/postgres/008_trim_5m_features.sql` (5분권 혜택 문구 정리)
9. `frontend/db/migrations/postgres/009_paid_letters.sql` (산타 편지 유료화: 편지 횟수·편지지 등급 컬럼과 상품 문구)
10. `frontend/db/migrations/postgres/010_funnel_daily.sql` (가입·결제 흐름 이탈 측정 집계 테이블, RLS 적용)

### 연결 정상 확인
앱 실행 후 `GET /api/health/db` 호출 시 다음 응답이 반환되면 성공입니다:
```json
{ "ok": true, "driver": "supabase_postgres" }
```

---

## 4. 기존 SQLite 데이터 이전 및 정합성 검증

기존 로컬 SQLite 파일(`frontend/data/santa-commerce.db`)에 보존해야 할 데이터가 있는 경우 아래 순서로 무손실 이전합니다.

```bash
# 1. 기존 SQLite 파일 사전 백업
cp frontend/data/santa-commerce.db frontend/data/santa-commerce.db.bak

# 2. SQLite -> Supabase PostgreSQL 멱등 이전 및 행 수·잔액 체크섬 자동 검증
DIRECT_URL="postgresql://postgres:[YOUR-PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres" \
  node frontend/scripts/migrate-sqlite-to-postgres.mjs \
  --sqlite frontend/data/santa-commerce.db
```

- 스크립트는 FK 의존성 순서대로 14개 테이블을 이전한 뒤, **모든 테이블의 행 수와 `usage_balances.available_seconds` 총합 체크섬**을 자동 대조합니다.
- 불일치가 발생하면 즉시 비정상 종료(`exit 1`)하며, `ON CONFLICT DO NOTHING` 기반이므로 안전하게 재실행할 수 있습니다.

---

## 5. 결제 데이터 무결성 및 동시성 아키텍처

- **행 잠금 (`SELECT ... FOR UPDATE`)**: 모든 결제 승인·환불·구독 갱신·영상통화 시작/종료 트랜잭션 시작 시 `lockUserForUpdate(tx, userId)`로 사용자 행을 잠근 뒤 `orders`/`entitlements`/`call_sessions`를 `FOR UPDATE`로 조회합니다.
- **이중 멱등성**:
  - `payment_events.event_id UNIQUE` (`ON CONFLICT DO NOTHING`)
  - `usage_ledger.idempotency_key UNIQUE` (`order_grant:{orderId}`, `call_deduct:{sessionId}`, `refund_revoke:{orderId}`, `sub_renew:{subId}:{key}`)
- **DB 레벨 음수 원천 차단**: `usage_balances.available_seconds >= 0`, `entitlements.remaining_seconds >= 0`, `usage_ledger.balance_after_seconds >= 0` 등 `CHECK` 제약조건 적용.

---

## 6. 백업 및 복구 절차 (Disaster Recovery)

### Supabase 자동 백업
- **Free / Pro 플랜**: Supabase Daily Automated Backups 제공 (Dashboard → `Database` → `Backups`).
- **유료 결제 오픈 시 권장**: **Supabase Pro + Point-in-Time Recovery (PITR)** 활성화(초 단위 시점 복구 가능, 결제/원장 사고 대응 필수).

### 수동 논리 백업 (`pg_dump`) 및 복구 (`pg_restore`)
```bash
# 백업 (반드시 DIRECT_URL 포트 5432 사용)
pg_dump "$DIRECT_URL" --format=custom --no-owner --no-privileges -f santa_backup_$(date +%Y%m%d).dump

# 복구 (신규/복구 대상 DB로 검증 후 전환)
pg_restore --dbname="$RESTORE_DIRECT_URL" --clean --if-exists --no-owner --no-privileges santa_backup_YYYYMMDD.dump
```

---

## 7. Supabase Storage 사용 시 보안 가이드 (추후 클라우드 추억 보관 도입 시)

현재 아동 인증서와 하이라이트 녹화 영상은 기기 로컬에서 생성·저장되므로 Storage가 필수적이지 않습니다. 추후 보호자 동의 기반 클라우드 보관을 추가할 때는 반드시 다음 규칙을 적용합니다.

1. 버킷 생성 시 **`Public bucket = OFF` (Private)** 필수.
2. 객체 경로는 `{user_id}/{child_profile_id}/{asset_id}.{ext}` 형식으로 격리.
3. 업·다운로드는 브라우저 직접 키 노출 없이 Next.js 서버 API가 권한 검증 후 **단기 Signed URL (예: 300초 만료)**만 발급.
4. 보관 만료 정책(예: 90일 경과 시 자동 삭제) 및 보호자 즉시 삭제 API 제공.
