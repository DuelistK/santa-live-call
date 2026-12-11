-- 회원(보호자)의 서비스 이용약관 동의 기록 (계정·약관 버전마다 한 줄, 만 19세 이상 보호자 확인 포함)
-- 개인정보 처리는 이용계약 이행 등 법적 근거로 하므로 여기에는 약관 동의와 나이 확인만 남깁니다.
-- 광고성 정보 수신 동의는 마케팅을 하지 않아 두지 않습니다.

CREATE TABLE IF NOT EXISTS terms_agreements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  terms_version TEXT NOT NULL,
  -- 만 19세 이상 보호자임을 스스로 확인했는지 (확인 없이는 기록하지 않음)
  adult_guardian_confirmed BOOLEAN NOT NULL CHECK (adult_guardian_confirmed),
  -- 어디서 동의했는지: signup_form(이메일 가입 화면) | terms_page(로그인 후 약관 확인 화면)
  agreed_via TEXT NOT NULL,
  agreed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, terms_version)
);

-- 002와 같이 Supabase Data API(anon/authenticated) 경로를 막는다
ALTER TABLE terms_agreements ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON terms_agreements FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON terms_agreements FROM authenticated;
  END IF;
END $$;
