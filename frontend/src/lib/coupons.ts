// 쿠폰 할인 금액 계산 공용 헬퍼 (프론트 체크아웃 미리보기와 서버 주문 생성 금액이 항상 일치하도록 보장)

export const MIN_PG_PAYABLE_KRW = 100;

export interface CouponDiscountPreview {
  originalAmount: number;
  discountPercent: number;
  discountAmount: number;
  finalAmount: number;
}

/**
 * 원가(KRW)에 퍼센트 할인(1~90%)을 적용한 할인액과 최종 결제 금액을 계산합니다.
 * 토스페이먼츠 등 PG 최소 결제 금액(100원) 미만으로 내려가지 않도록 하한을 보장합니다.
 */
export function calculateCouponDiscount(
  originalAmount: number,
  discountPercent: number
): CouponDiscountPreview {
  const safeOriginal = Math.max(0, Math.floor(Number(originalAmount) || 0));
  const safePercent = Math.min(90, Math.max(0, Math.floor(Number(discountPercent) || 0)));
  if (safeOriginal <= 0 || safePercent <= 0) {
    return {
      originalAmount: safeOriginal,
      discountPercent: 0,
      discountAmount: 0,
      finalAmount: safeOriginal,
    };
  }
  const rawDiscount = Math.floor((safeOriginal * safePercent) / 100);
  const floorAmount = safeOriginal >= MIN_PG_PAYABLE_KRW ? MIN_PG_PAYABLE_KRW : safeOriginal;
  const finalAmount = Math.max(floorAmount, safeOriginal - rawDiscount);
  const discountAmount = Math.max(0, safeOriginal - finalAmount);
  return {
    originalAmount: safeOriginal,
    discountPercent: safePercent,
    discountAmount,
    finalAmount,
  };
}

/** 만료 시각까지 남은 일수(D-day)를 계산합니다. 이미 지났으면 0 이하. */
export function getCouponRemainingDays(expiresAtIso: string, nowMs = Date.now()): number {
  const expMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expMs)) return 0;
  return Math.ceil((expMs - nowMs) / 86_400_000);
}
