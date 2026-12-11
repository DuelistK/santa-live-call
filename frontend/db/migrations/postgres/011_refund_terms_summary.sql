-- 011_refund_terms_summary.sql
-- 환불 정책 변경(7일 후 남은 이용분의 90% 환불, 편지 사용분 반영)에 맞춰 일회성 이용권의 약관 요약 문구만 바꿉니다.
-- 가격·시간·유효기간·편지 수는 바꾸지 않습니다. 여러 번 실행해도 결과가 같습니다.

UPDATE products
SET terms_summary = replace(
      terms_summary,
      '미사용 시 7일 내 전액, 이후 남은 시간 비례 환불',
      '7일 이내 남은 이용분 환불 · 7일 후 남은 이용분의 90% 환불'
    ),
    updated_at = NOW()
WHERE terms_summary LIKE '%미사용 시 7일 내 전액, 이후 남은 시간 비례 환불%';
