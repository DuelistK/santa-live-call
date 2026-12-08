-- 004_user_auth_identity.sql
-- 회원 로그인(Supabase Auth) 연결: users 행과 Supabase auth.users.id를 1:1로 묶는 컬럼과 유니크 인덱스
-- auth 스키마가 없는 PGlite에서도 돌도록 외래키 없이 TEXT로 저장합니다.

ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_user_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS linked_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_auth_user_id
  ON users (auth_user_id)
  WHERE auth_user_id IS NOT NULL;
