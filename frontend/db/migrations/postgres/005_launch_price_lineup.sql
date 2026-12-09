-- 005_launch_price_lineup.sql
-- 크리스마스 출시 가격표로 일회성 상품을 5분 5,900원 · 10분 9,900원 · 30분 23,900원 3종으로 교체합니다.
-- 10분·30분권에는 프리미엄 특전(오로라 편지지 · 이브 스페셜 산타 추적)을 붙이고, 같은 혜택을 팔던 시즌 패스는 없앱니다.
-- 기존 3회 이용권·15분 패밀리 타임권·시즌 패스는 판매만 중지합니다 (is_active = FALSE). 이미 산 주문·이용권은 그대로 둡니다.
-- 여러 번 실행해도 결과가 같습니다.

UPDATE products
SET name = '산타 통화 5분 이용권',
    subtitle = '가볍게 첫 만남',
    description = '산타할아버지와의 실시간 영상통화 5분(300초)을 충전합니다. 실제로 대화한 시간만 초 단위로 차감돼요.',
    product_type = 'one_time_time',
    price_amount = 5900,
    price_status = 'confirmed',
    grant_seconds = 300,
    grant_call_count = 0,
    validity_days = 90,
    features_json = '["산타 영상통화 5분(300초) 제공","실제 대화한 시간만 초 단위로 차감","연결 실패·대화 시작 전 종료는 차감 없음"]'::jsonb,
    terms_summary = '일회성 결제(자동 갱신 없음) · 구매일로부터 90일 유효 · 미사용 시 7일 내 전액, 이후 남은 시간 비례 환불',
    is_active = TRUE,
    sort_order = 10,
    updated_at = NOW()
WHERE id = 'prod_time_5m';

UPDATE products
SET is_active = FALSE, updated_at = NOW()
WHERE id IN ('prod_count_3', 'prod_split_15m', 'prod_season_xmas') AND is_active = TRUE;

INSERT INTO products (
  id, code, name, subtitle, description, product_type,
  price_amount, currency, price_status, grant_seconds, grant_call_count,
  validity_days, billing_cycle, season_end_at, premium_content,
  features_json, terms_summary, is_active, sort_order
) VALUES
(
  'prod_time_10m',
  'TIME_PACK_10M',
  '산타 통화 10분 이용권',
  '추천 이용권',
  '산타할아버지와의 실시간 영상통화 10분(600초)을 충전합니다. 여러 번 나눠서 통화할 수 있고, 오로라 편지지와 크리스마스 이브 스페셜 산타 추적을 특전으로 드려요.',
  'one_time_time',
  9900,
  'KRW',
  'confirmed',
  600,
  0,
  180,
  'none',
  NULL,
  TRUE,
  '["산타 영상통화 10분(600초) 제공","특전: 오로라 편지지 · 이브 스페셜 산타 추적","여러 번 나눠 통화 · 연결 실패 시 차감 없음"]'::jsonb,
  '일회성 결제(자동 갱신 없음) · 구매일로부터 180일 유효 · 미사용 시 7일 내 전액, 이후 남은 시간 비례 환불',
  TRUE,
  20
),
(
  'prod_time_30m',
  'TIME_PACK_30M',
  '산타 통화 30분 이용권',
  '온 가족과 함께',
  '산타할아버지와의 실시간 영상통화 30분(1,800초)을 충전합니다. 형제·자매 프로필과 나눠서 쓸 수 있고, 오로라 편지지와 크리스마스 이브 스페셜 산타 추적을 특전으로 드려요.',
  'one_time_time',
  23900,
  'KRW',
  'confirmed',
  1800,
  0,
  180,
  'none',
  NULL,
  TRUE,
  '["산타 영상통화 30분(1,800초) 제공","특전: 오로라 편지지 · 이브 스페셜 산타 추적","형제·자매 프로필과 나눠서 사용"]'::jsonb,
  '일회성 결제(자동 갱신 없음) · 구매일로부터 180일 유효 · 미사용 시 7일 내 전액, 이후 남은 시간 비례 환불',
  TRUE,
  30
)
ON CONFLICT (id) DO NOTHING;
