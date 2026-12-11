-- 무료 체험을 끄기 전(2026-12-08~09) 비회원에게 지급된 무료 체험 시간(180초)을 회수 (사용자 결정 2026-12-11)
-- 대상: 회원 계정과 연결되지 않은 사용자의 활성 무료 체험 이용권 중 남은 시간이 있는 것 (회원이 받은 체험은 건드리지 않음)
-- 진행 중인 통화가 있는 사용자는 건너뜁니다. 회수 내역은 사용자마다 원장에 한 줄 남깁니다 (멱등 키 welcome_revoke:<이용권 id>).

WITH targets AS (
  SELECT e.id AS ent_id, e.user_id, e.remaining_seconds AS secs, e.is_test
  FROM entitlements e
  JOIN users u ON u.id = e.user_id
  WHERE e.source_type = 'welcome_trial'
    AND e.status = 'active'
    AND e.remaining_seconds > 0
    AND u.auth_user_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM call_sessions s
      WHERE s.user_id = e.user_id AND s.status IN ('issued', 'connected', 'conversation_started')
    )
  FOR UPDATE OF e
),
revoked AS (
  UPDATE entitlements e
  SET status = 'revoked', remaining_seconds = 0, updated_at = NOW()
  FROM targets t
  WHERE e.id = t.ent_id
  RETURNING e.id
),
balances AS (
  UPDATE usage_balances b
  SET available_seconds = GREATEST(0, b.available_seconds - t.secs), updated_at = NOW()
  FROM targets t
  WHERE b.user_id = t.user_id
  RETURNING b.user_id, b.available_seconds, b.available_calls
)
INSERT INTO usage_ledger (
  id, user_id, delta_seconds, delta_calls, balance_after_seconds, balance_after_calls,
  reason, reference_type, reference_id, idempotency_key, note, is_test, created_at
)
SELECT
  'ldg_' || substr(md5('welcome_revoke:' || t.ent_id), 1, 16),
  t.user_id,
  -t.secs,
  0,
  b.available_seconds,
  b.available_calls,
  'admin_adjust',
  'entitlement',
  t.ent_id,
  'welcome_revoke:' || t.ent_id,
  '비회원 무료 체험 시간 회수 (무료 체험 종료 전 지급분)',
  t.is_test,
  NOW()
FROM targets t
JOIN balances b ON b.user_id = t.user_id
ON CONFLICT (idempotency_key) DO NOTHING;
