-- 015_unify_30m_validity_90d.sql
-- 일회성 이용권 3종(5분·10분·30분)의 유효기간을 모두 구매일로부터 90일로 통일합니다.
-- 이미 구매한 이용권의 만료일은 구매 시점에 확정되므로 영향을 주지 않습니다. 여러 번 실행해도 결과가 같습니다.

UPDATE products
SET validity_days = 90,
    terms_summary = replace(terms_summary, '구매일로부터 180일', '구매일로부터 90일'),
    updated_at = NOW()
WHERE id = 'prod_time_30m';
