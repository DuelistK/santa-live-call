-- 007_trim_10m_features.sql
-- 10분권 혜택 문구에서 상점 상단과 겹치는 "연결 실패 시 차감 없음"을 빼고 "여러 번 나눠서 통화 가능"만 남깁니다.
-- 가격·시간·유효기간은 바꾸지 않습니다. 여러 번 실행해도 결과가 같습니다.

UPDATE products
SET features_json = '["산타 영상통화 10분(600초) 제공","특전: 오로라 편지지 · 이브 스페셜 산타 추적","여러 번 나눠서 통화 가능"]'::jsonb,
    updated_at = NOW()
WHERE id = 'prod_time_10m';
