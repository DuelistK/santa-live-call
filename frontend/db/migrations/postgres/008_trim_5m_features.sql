-- 008_trim_5m_features.sql
-- 5분권 혜택 문구에서 상점 상단·결제 화면과 겹치는 차감 안내 2줄을 빼고 10분권과 같은 "여러 번 나눠서 통화 가능"으로 맞춥니다.
-- 가격·시간·유효기간은 바꾸지 않습니다. 여러 번 실행해도 결과가 같습니다.

UPDATE products
SET features_json = '["산타 영상통화 5분(300초) 제공","여러 번 나눠서 통화 가능"]'::jsonb,
    updated_at = NOW()
WHERE id = 'prod_time_5m';
