-- 016_child_profiles_sync.sql
-- 회원(보호자) 계정별 아이 프로필 · 비밀 산타 수첩 · 칭찬 별 도장 · 통화 리포트 다기기 동기화 테이블
-- 엄마 폰에서 수첩을 작성하고 아빠 폰에서 로그인해 통화해도 프로필·도장·리포트가 그대로 이어집니다.

CREATE TABLE IF NOT EXISTS user_child_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  profiles_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  active_profile_id TEXT NOT NULL DEFAULT 'child-1',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 002와 같이 Supabase Data API(anon/authenticated) 경로를 차단한다
ALTER TABLE user_child_profiles ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON user_child_profiles FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON user_child_profiles FROM authenticated;
  END IF;
END $$;
