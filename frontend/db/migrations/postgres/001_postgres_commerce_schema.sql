-- 001_postgres_commerce_schema.sql
-- Santa Live Call — Supabase PostgreSQL Production Commerce, Entitlement, Metering & Audit Schema
-- Converted from SQLite 001_commerce_schema.sql with strict PostgreSQL types, non-negative CHECK constraints,
-- partial/unique indexes for idempotency & concurrency safety, and child profile isolation.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT '보호자',
  email TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  platform TEXT NOT NULL DEFAULT 'web' CHECK (platform IN ('web', 'ios', 'android')),
  country TEXT NOT NULL DEFAULT 'KR',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  product_type TEXT NOT NULL CHECK (
    product_type IN (
      'one_time_time',
      'one_time_count',
      'one_time_split',
      'subscription',
      'season_pass'
    )
  ),
  price_amount INTEGER NOT NULL DEFAULT 0 CHECK (price_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'KRW',
  price_status TEXT NOT NULL DEFAULT 'tentative' CHECK (price_status IN ('tentative', 'confirmed')),
  grant_seconds INTEGER NOT NULL DEFAULT 0 CHECK (grant_seconds >= 0),
  grant_call_count INTEGER NOT NULL DEFAULT 0 CHECK (grant_call_count >= 0),
  validity_days INTEGER CHECK (validity_days IS NULL OR validity_days > 0),
  billing_cycle TEXT NOT NULL DEFAULT 'none' CHECK (billing_cycle IN ('none', 'monthly', 'yearly')),
  season_end_at TIMESTAMPTZ,
  premium_content BOOLEAN NOT NULL DEFAULT FALSE,
  features_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  terms_summary TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_active_sort ON products (is_active, sort_order, created_at);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_no TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_snapshot_json JSONB NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'KRW',
  provider TEXT NOT NULL CHECK (provider IN ('mock', 'pg', 'apple_iap', 'google_play')),
  status TEXT NOT NULL CHECK (
    status IN ('created', 'pending', 'paid', 'failed', 'cancelled', 'refunded')
  ),
  is_test BOOLEAN NOT NULL DEFAULT TRUE,
  guardian_verified_at TIMESTAMPTZ,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_is_test_created ON orders (is_test, created_at DESC);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL CHECK (provider IN ('mock', 'pg', 'apple_iap', 'google_play')),
  provider_tx_id TEXT UNIQUE,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'KRW',
  status TEXT NOT NULL CHECK (
    status IN ('pending', 'approved', 'failed', 'cancelled', 'refunded')
  ),
  method TEXT NOT NULL DEFAULT 'unknown',
  safe_metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_test BOOLEAN NOT NULL DEFAULT TRUE,
  approved_at TIMESTAMPTZ,
  failed_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payments (order_id);
CREATE INDEX IF NOT EXISTS idx_payments_user_id ON payments (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL CHECK (provider IN ('mock', 'pg', 'apple_iap', 'google_play')),
  provider_sub_id TEXT UNIQUE,
  billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('monthly', 'yearly')),
  status TEXT NOT NULL CHECK (
    status IN ('active', 'past_due', 'cancel_at_period_end', 'cancelled', 'expired')
  ),
  auto_renew BOOLEAN NOT NULL DEFAULT TRUE,
  current_period_start TIMESTAMPTZ NOT NULL,
  current_period_end TIMESTAMPTZ NOT NULL,
  next_billing_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  is_test BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON subscriptions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscriptions_active_period ON subscriptions (user_id, status, current_period_end);

CREATE TABLE IF NOT EXISTS entitlements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  source_type TEXT NOT NULL CHECK (
    source_type IN ('order', 'subscription', 'season_pass', 'welcome_trial', 'admin_grant')
  ),
  source_id TEXT NOT NULL,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  entitlement_type TEXT NOT NULL CHECK (
    entitlement_type IN ('call_time', 'call_count', 'premium_content', 'season_pass')
  ),
  status TEXT NOT NULL CHECK (status IN ('active', 'revoked', 'expired')),
  granted_seconds INTEGER NOT NULL DEFAULT 0 CHECK (granted_seconds >= 0),
  remaining_seconds INTEGER NOT NULL DEFAULT 0 CHECK (remaining_seconds >= 0),
  granted_calls INTEGER NOT NULL DEFAULT 0 CHECK (granted_calls >= 0),
  remaining_calls INTEGER NOT NULL DEFAULT 0 CHECK (remaining_calls >= 0),
  starts_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ,
  is_test BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_entitlements_user_status ON entitlements (user_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_entitlements_source ON entitlements (user_id, source_id);

CREATE TABLE IF NOT EXISTS usage_balances (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  available_seconds INTEGER NOT NULL DEFAULT 0 CHECK (available_seconds >= 0),
  available_calls INTEGER NOT NULL DEFAULT 0 CHECK (available_calls >= 0),
  has_premium_content BOOLEAN NOT NULL DEFAULT FALSE,
  active_season_pass_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS usage_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  delta_seconds INTEGER NOT NULL DEFAULT 0,
  delta_calls INTEGER NOT NULL DEFAULT 0,
  balance_after_seconds INTEGER NOT NULL DEFAULT 0 CHECK (balance_after_seconds >= 0),
  balance_after_calls INTEGER NOT NULL DEFAULT 0 CHECK (balance_after_calls >= 0),
  reason TEXT NOT NULL CHECK (
    reason IN (
      'welcome_grant',
      'purchase_grant',
      'subscription_renewal',
      'call_deduction',
      'refund_revoke',
      'expiry_revoke',
      'admin_adjust'
    )
  ),
  reference_type TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  note TEXT NOT NULL DEFAULT '',
  is_test BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_usage_ledger_user_id ON usage_ledger (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS call_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  child_profile_id TEXT NOT NULL DEFAULT 'default',
  room_name TEXT NOT NULL UNIQUE,
  avatar_provider TEXT NOT NULL DEFAULT 'anam',
  status TEXT NOT NULL CHECK (
    status IN ('issued', 'connected', 'conversation_started', 'ended', 'failed', 'abandoned')
  ),
  allowed_seconds_at_start INTEGER NOT NULL DEFAULT 0 CHECK (allowed_seconds_at_start >= 0),
  started_at TIMESTAMPTZ,
  conversation_started_at TIMESTAMPTZ,
  last_heartbeat_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  server_measured_seconds INTEGER NOT NULL DEFAULT 0 CHECK (server_measured_seconds >= 0),
  billed_seconds INTEGER NOT NULL DEFAULT 0 CHECK (billed_seconds >= 0),
  billed_calls INTEGER NOT NULL DEFAULT 0 CHECK (billed_calls >= 0),
  estimated_api_cost_krw INTEGER NOT NULL DEFAULT 0 CHECK (estimated_api_cost_krw >= 0),
  deducted_at TIMESTAMPTZ,
  end_reason TEXT,
  is_test BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_call_sessions_user_id ON call_sessions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_call_sessions_active ON call_sessions (user_id, status) WHERE deducted_at IS NULL;

CREATE TABLE IF NOT EXISTS refunds (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  payment_id TEXT REFERENCES payments(id) ON DELETE SET NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'KRW',
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('requested', 'completed', 'rejected')),
  revoked_seconds INTEGER NOT NULL DEFAULT 0 CHECK (revoked_seconds >= 0),
  revoked_calls INTEGER NOT NULL DEFAULT 0 CHECK (revoked_calls >= 0),
  provider_refund_id TEXT,
  is_test BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refunds_user_id ON refunds (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_refunds_order_id ON refunds (order_id);

CREATE TABLE IF NOT EXISTS payment_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('mock', 'pg', 'apple_iap', 'google_play')),
  event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  order_id TEXT,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL CHECK (status IN ('processed', 'ignored_duplicate', 'failed')),
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  before_json JSONB,
  after_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS santa_letters (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  child_profile_id TEXT NOT NULL DEFAULT 'default',
  child_name TEXT NOT NULL,
  child_age TEXT NOT NULL DEFAULT '6',
  child_message TEXT NOT NULL,
  santa_reply TEXT NOT NULL,
  theme TEXT NOT NULL DEFAULT 'classic',
  is_premium_theme BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_santa_letters_user_child ON santa_letters (user_id, child_profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS advent_claims (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  child_profile_id TEXT NOT NULL DEFAULT 'default',
  day_number INTEGER NOT NULL CHECK (day_number >= 1 AND day_number <= 25),
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, child_profile_id, day_number)
);
