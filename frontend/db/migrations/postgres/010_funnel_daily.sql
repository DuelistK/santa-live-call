-- 010_funnel_daily.sql
-- 가입·결제 흐름 이탈 측정: 화면 단계별 하루(KST) 방문 브라우저 수만 세는 집계 테이블
-- 사용자 ID·IP 같은 개인 식별 정보는 저장하지 않습니다. 같은 브라우저의 하루 중복은 브라우저에서 걸러 보냅니다.

CREATE TABLE IF NOT EXISTS funnel_daily (
  day DATE NOT NULL,
  step TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (day, step)
);

-- 002와 같이 Supabase Data API(anon/authenticated) 경로를 막는다
ALTER TABLE funnel_daily ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON funnel_daily FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON funnel_daily FROM authenticated;
  END IF;
END $$;
