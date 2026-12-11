-- 012_guardian_consents.sql
-- 만 14세 미만 아동 개인정보 처리에 대한 법정대리인(보호자) 동의 기록 (보호자 계정·정책 버전마다 한 줄)
-- 확인 방법: 보호자 확인 팝업에서 항목별 동의 표시 → 회원 이메일로 동의 내용과 확인 코드 발송 → 코드 입력
-- 전화번호는 받지 않습니다. 이메일 원문 대신 확인 당시 주소의 SHA-256 값만 남깁니다.

CREATE TABLE IF NOT EXISTS guardian_consents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  policy_version TEXT NOT NULL,
  -- 항목별 동의 (국외 이전은 별도 항목으로 구분)
  child_data_consent BOOLEAN NOT NULL,
  overseas_transfer_consent BOOLEAN NOT NULL,
  verification_method TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'withdrawn')),
  -- 동의 표시 시각과 확인 메일 발송 결과
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  email_sent_at TIMESTAMPTZ,
  email_send_result TEXT,
  -- 확인 완료 시각과 확인한 이메일 주소의 해시
  confirmed_at TIMESTAMPTZ,
  confirmed_email_sha256 TEXT,
  withdrawn_at TIMESTAMPTZ,
  UNIQUE (user_id, policy_version)
);

-- 002와 같이 Supabase Data API(anon/authenticated) 경로를 막는다
ALTER TABLE guardian_consents ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON guardian_consents FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON guardian_consents FROM authenticated;
  END IF;
END $$;
