-- 017_signup_coupons.sql
-- 신규 가입 할인 쿠폰 정책(관리자 설정) + 회원별 발급 쿠폰 + 주문 할인 연동 스키마

-- 1. 관리자 설정용 쿠폰 정책 테이블 (신규 가입 환영 쿠폰: id = 'signup_welcome')
CREATE TABLE IF NOT EXISTS coupon_policies (
  id TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  coupon_name TEXT NOT NULL DEFAULT '신규 가입 환영 할인 쿠폰',
  discount_percent INTEGER NOT NULL DEFAULT 10 CHECK (discount_percent >= 1 AND discount_percent <= 90),
  valid_days INTEGER NOT NULL DEFAULT 7 CHECK (valid_days >= 1 AND valid_days <= 365),
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO coupon_policies (id, enabled, coupon_name, discount_percent, valid_days)
VALUES ('signup_welcome', FALSE, '신규 가입 환영 할인 쿠폰', 10, 7)
ON CONFLICT (id) DO NOTHING;

-- 2. 회원별 보유 쿠폰 테이블
CREATE TABLE IF NOT EXISTS user_coupons (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  policy_id TEXT REFERENCES coupon_policies(id) ON DELETE SET NULL,
  source_type TEXT NOT NULL DEFAULT 'signup_welcome' CHECK (source_type IN ('signup_welcome', 'admin_grant')),
  idempotency_key TEXT UNIQUE,
  coupon_name TEXT NOT NULL,
  discount_percent INTEGER NOT NULL CHECK (discount_percent >= 1 AND discount_percent <= 90),
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'used', 'expired', 'revoked')),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_coupons_user_status_exp
  ON user_coupons (user_id, status, expires_at);

-- 3. 주문 테이블에 원가·할인액·적용 쿠폰 참조 컬럼 추가 (기존 행과 100% 하위 호환)
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS original_amount INTEGER,
  ADD COLUMN IF NOT EXISTS discount_amount INTEGER NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  ADD COLUMN IF NOT EXISTS coupon_id TEXT REFERENCES user_coupons(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS coupon_snapshot_json JSONB;

-- 4. 002/016과 동일하게 Supabase Data API(anon/authenticated) 경로 차단
ALTER TABLE coupon_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_coupons ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON coupon_policies FROM anon;
    REVOKE ALL ON user_coupons FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON coupon_policies FROM authenticated;
    REVOKE ALL ON user_coupons FROM authenticated;
  END IF;
END $$;
