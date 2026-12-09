-- 009_paid_letters.sql
-- 산타 편지를 통화 이용권에 묶습니다: 5분권 1통 · 10분권 2통 · 30분권 3통, 편지지 등급 0 클래식 · 1 황금 왁스실(10분권 이상) · 2 오로라 특급(30분권).
-- 편지 횟수는 통화 이용권 행에 함께 기록해 유효기간·환불 회수를 같이 따릅니다. 기존 데이터는 지우지 않으며 여러 번 실행해도 결과가 같습니다.

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS grant_letter_count INTEGER NOT NULL DEFAULT 0 CHECK (grant_letter_count >= 0),
  ADD COLUMN IF NOT EXISTS letter_theme_rank INTEGER NOT NULL DEFAULT 0 CHECK (letter_theme_rank BETWEEN 0 AND 2);

ALTER TABLE entitlements
  ADD COLUMN IF NOT EXISTS granted_letters INTEGER NOT NULL DEFAULT 0 CHECK (granted_letters >= 0),
  ADD COLUMN IF NOT EXISTS remaining_letters INTEGER NOT NULL DEFAULT 0 CHECK (remaining_letters >= 0),
  ADD COLUMN IF NOT EXISTS letter_theme_rank INTEGER NOT NULL DEFAULT 0 CHECK (letter_theme_rank BETWEEN 0 AND 2);

ALTER TABLE usage_balances
  ADD COLUMN IF NOT EXISTS available_letters INTEGER NOT NULL DEFAULT 0 CHECK (available_letters >= 0),
  ADD COLUMN IF NOT EXISTS letter_theme_rank INTEGER NOT NULL DEFAULT 0 CHECK (letter_theme_rank BETWEEN 0 AND 2);

ALTER TABLE santa_letters
  ADD COLUMN IF NOT EXISTS entitlement_id TEXT;

UPDATE products
SET grant_letter_count = 1,
    letter_theme_rank = 0,
    description = '산타할아버지와의 실시간 영상통화 5분(300초)과 산타에게 보내는 편지 1통(산타 답장 포함)을 드려요.',
    features_json = '["산타 영상통화 5분(300초) 제공","산타 편지 1통 (산타 답장 포함)","여러 번 나눠서 통화 가능"]'::jsonb,
    updated_at = NOW()
WHERE id = 'prod_time_5m';

UPDATE products
SET grant_letter_count = 2,
    letter_theme_rank = 1,
    description = '산타할아버지와의 실시간 영상통화 10분(600초)과 산타 편지 2통을 드려요. 황금 왁스실 편지지와 크리스마스 이브 스페셜 산타 추적을 특전으로 드려요.',
    features_json = '["산타 영상통화 10분(600초) 제공","산타 편지 2통 · 황금 왁스실 편지지","특전: 이브 스페셜 산타 추적","여러 번 나눠서 통화 가능"]'::jsonb,
    updated_at = NOW()
WHERE id = 'prod_time_10m';

UPDATE products
SET grant_letter_count = 3,
    letter_theme_rank = 2,
    description = '산타할아버지와의 실시간 영상통화 30분(1,800초)과 산타 편지 3통을 드려요. 크리스마스까지 하루 2분씩 매일 통화하거나 형제·자매 프로필과 나눠 쓸 수 있고, 황금 왁스실·오로라 특급 편지지와 크리스마스 이브 스페셜 산타 추적을 특전으로 드려요.',
    features_json = '["예: 크리스마스까지 하루 2분씩 매일 통화","산타 편지 3통 · 황금 왁스실·오로라 특급 편지지","특전: 이브 스페셜 산타 추적","형제·자매 프로필과 나눠서 사용"]'::jsonb,
    updated_at = NOW()
WHERE id = 'prod_time_30m';
