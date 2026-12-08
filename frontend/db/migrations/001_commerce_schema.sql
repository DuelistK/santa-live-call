-- 001_commerce_schema.sql
-- Santa Live Call Commerce, Subscription, Entitlement, Metering & Audit Schema
-- Compatible with SQLite (Node.js built-in node:sqlite) and designed for straightforward PostgreSQL portability.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT '보호자',
  email TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  platform TEXT NOT NULL DEFAULT 'web' CHECK (platform IN ('web', 'ios', 'android')),
  country TEXT NOT NULL DEFAULT 'KR',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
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
  price_amount INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'KRW',
  price_status TEXT NOT NULL DEFAULT 'tentative' CHECK (price_status IN ('tentative', 'confirmed')),
  grant_seconds INTEGER NOT NULL DEFAULT 0,
  grant_call_count INTEGER NOT NULL DEFAULT 0,
  validity_days INTEGER,
  billing_cycle TEXT NOT NULL DEFAULT 'none' CHECK (billing_cycle IN ('none', 'monthly', 'yearly')),
  season_end_at TEXT,
  premium_content INTEGER NOT NULL DEFAULT 0,
  features_json TEXT NOT NULL DEFAULT '[]',
  terms_summary TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_no TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  product_snapshot_json TEXT NOT NULL,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'KRW',
  provider TEXT NOT NULL CHECK (provider IN ('mock', 'pg', 'apple_iap', 'google_play')),
  status TEXT NOT NULL CHECK (
    status IN ('created', 'pending', 'paid', 'failed', 'cancelled', 'refunded')
  ),
  is_test INTEGER NOT NULL DEFAULT 1,
  guardian_verified_at TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  provider TEXT NOT NULL CHECK (provider IN ('mock', 'pg', 'apple_iap', 'google_play')),
  provider_tx_id TEXT UNIQUE,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'KRW',
  status TEXT NOT NULL CHECK (
    status IN ('pending', 'approved', 'failed', 'cancelled', 'refunded')
  ),
  method TEXT NOT NULL DEFAULT 'unknown',
  safe_metadata_json TEXT NOT NULL DEFAULT '{}',
  is_test INTEGER NOT NULL DEFAULT 1,
  approved_at TEXT,
  failed_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_user_id ON payments(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  provider TEXT NOT NULL CHECK (provider IN ('mock', 'pg', 'apple_iap', 'google_play')),
  provider_sub_id TEXT UNIQUE,
  billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('monthly', 'yearly')),
  status TEXT NOT NULL CHECK (
    status IN ('active', 'past_due', 'cancel_at_period_end', 'cancelled', 'expired')
  ),
  auto_renew INTEGER NOT NULL DEFAULT 1,
  current_period_start TEXT NOT NULL,
  current_period_end TEXT NOT NULL,
  next_billing_at TEXT,
  cancelled_at TEXT,
  cancel_reason TEXT,
  is_test INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON subscriptions(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS entitlements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  source_type TEXT NOT NULL CHECK (
    source_type IN ('order', 'subscription', 'season_pass', 'welcome_trial', 'admin_grant')
  ),
  source_id TEXT NOT NULL,
  product_id TEXT REFERENCES products(id),
  entitlement_type TEXT NOT NULL CHECK (
    entitlement_type IN ('call_time', 'call_count', 'premium_content', 'season_pass')
  ),
  status TEXT NOT NULL CHECK (status IN ('active', 'revoked', 'expired')),
  granted_seconds INTEGER NOT NULL DEFAULT 0,
  remaining_seconds INTEGER NOT NULL DEFAULT 0,
  granted_calls INTEGER NOT NULL DEFAULT 0,
  remaining_calls INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT NOT NULL,
  expires_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_entitlements_user_id ON entitlements(user_id, status);

CREATE TABLE IF NOT EXISTS usage_balances (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  available_seconds INTEGER NOT NULL DEFAULT 0,
  available_calls INTEGER NOT NULL DEFAULT 0,
  has_premium_content INTEGER NOT NULL DEFAULT 0,
  active_season_pass_until TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS usage_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  delta_seconds INTEGER NOT NULL DEFAULT 0,
  delta_calls INTEGER NOT NULL DEFAULT 0,
  balance_after_seconds INTEGER NOT NULL DEFAULT 0,
  balance_after_calls INTEGER NOT NULL DEFAULT 0,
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
  is_test INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_usage_ledger_user_id ON usage_ledger(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS call_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  room_name TEXT NOT NULL UNIQUE,
  avatar_provider TEXT NOT NULL DEFAULT 'anam',
  status TEXT NOT NULL CHECK (
    status IN ('issued', 'connected', 'conversation_started', 'ended', 'failed', 'abandoned')
  ),
  allowed_seconds_at_start INTEGER NOT NULL DEFAULT 0,
  started_at TEXT,
  conversation_started_at TEXT,
  last_heartbeat_at TEXT,
  ended_at TEXT,
  server_measured_seconds INTEGER NOT NULL DEFAULT 0,
  billed_seconds INTEGER NOT NULL DEFAULT 0,
  billed_calls INTEGER NOT NULL DEFAULT 0,
  estimated_api_cost_krw INTEGER NOT NULL DEFAULT 0,
  deducted_at TEXT,
  end_reason TEXT,
  is_test INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_call_sessions_user_id ON call_sessions(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS refunds (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  payment_id TEXT REFERENCES payments(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'KRW',
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('requested', 'completed', 'rejected')),
  revoked_seconds INTEGER NOT NULL DEFAULT 0,
  revoked_calls INTEGER NOT NULL DEFAULT 0,
  provider_refund_id TEXT,
  is_test INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_refunds_user_id ON refunds(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('mock', 'pg', 'apple_iap', 'google_play')),
  event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  order_id TEXT,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('processed', 'ignored_duplicate', 'failed')),
  processed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS santa_letters (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  child_name TEXT NOT NULL,
  child_age TEXT NOT NULL DEFAULT '6',
  child_message TEXT NOT NULL,
  santa_reply TEXT NOT NULL,
  theme TEXT NOT NULL DEFAULT 'classic',
  is_premium_theme INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_santa_letters_user_id ON santa_letters(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS advent_claims (
  user_id TEXT NOT NULL REFERENCES users(id),
  day_number INTEGER NOT NULL CHECK (day_number >= 1 AND day_number <= 25),
  claimed_at TEXT NOT NULL,
  PRIMARY KEY (user_id, day_number)
);
