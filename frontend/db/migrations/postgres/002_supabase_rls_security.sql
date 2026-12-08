-- 002_supabase_rls_security.sql
-- Supabase Security Hardening: Enable RLS on ALL application tables and revoke direct Data API
-- (PostgREST) access from Supabase `anon` and `authenticated` roles.
--
-- Architecture Note:
-- Santa Live Call preserves its HMAC-SHA256 HttpOnly server session authentication and executes
-- ALL database queries exclusively from Next.js server API routes after explicit userId / admin
-- authorization checks. By enabling RLS with default-deny (no permissive policies for anon/authenticated)
-- AND revoking table grants from anon/authenticated, direct browser/client access via Supabase Data API
-- is completely blocked at the PostgreSQL layer (defense in depth).

ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE call_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE santa_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE advent_claims ENABLE ROW LEVEL SECURITY;

-- Supabase Data API 역할(anon, authenticated)이 존재하는 환경(Supabase Cloud/Local)에서만 안전하게 권한 회수
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated;
  END IF;
END
$$;
