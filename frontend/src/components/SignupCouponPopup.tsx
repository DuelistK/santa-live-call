"use client";
// 크리스마스 기념 신규 가입 할인 쿠폰 이벤트 팝업 (풀스크린 모달)
// - 관리자 콘솔(/admin)에서 설정한 신규 가입 쿠폰 정책(쿠폰명·할인율·유효기간)이 켜져 있을 때 자동 연동됩니다.
// - 스플래시 재생 중 정책을 미리 불러와 스플래시 종료 직후 지연 없이 팝업을 띄웁니다.
// - '다시 보지 않기'(localStorage 영구 저장)와 '닫기'(sessionStorage 현재 세션 닫기)를 제공합니다.

import React, { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, Clock, Ticket, X } from "lucide-react";
import { isSantaSplashCompleted } from "@/components/SantaRingSplash";
import type { UserCouponRecord } from "@/types/commerce";

const STORAGE_NEVER_KEY = "santa_signup_coupon_popup_never_v1";
const SESSION_CLOSED_KEY = "santa_signup_coupon_popup_closed_v1";

interface SignupOfferPayload {
  enabled: boolean;
  couponName: string;
  discountPercent: number;
  validDays: number;
  updatedAt: string;
}

interface CouponsApiResponse {
  coupons?: UserCouponRecord[];
  isMember?: boolean;
  signupOffer?: SignupOfferPayload | null;
  hasUsedSignupCoupon?: boolean;
}

export function SignupCouponPopup() {
  const pathname = usePathname() || "/";
  const router = useRouter();

  const [offer, setOffer] = useState<SignupOfferPayload | null>(null);
  const [isMember, setIsMember] = useState(false);
  const [hasAvailableCoupon, setHasAvailableCoupon] = useState(false);
  const [dataReady, setDataReady] = useState(false);
  const [splashReady, setSplashReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const isEligibleRoute = pathname === "/" || pathname === "/store";

  // 1. 스플래시 종료 감지 (홈 진입 시 눈썰매 스플래시와 겹치지 않도록 완료 후 즉시 오픈)
  useEffect(() => {
    if (typeof window === "undefined" || !isEligibleRoute) return;

    if (pathname !== "/" || isSantaSplashCompleted()) {
      setSplashReady(true);
      return;
    }

    const onSplashDone = () => setSplashReady(true);
    window.addEventListener("santaring:splash-done", onSplashDone, { once: true });
    const fallbackTimer = window.setTimeout(() => setSplashReady(true), 3900);
    return () => {
      window.removeEventListener("santaring:splash-done", onSplashDone);
      window.clearTimeout(fallbackTimer);
    };
  }, [pathname, isEligibleRoute]);

  // 2. 마운트 즉시 활성 신규 가입 쿠폰 정책을 프리페치 (스플래시 종료 시 대기 지연 0ms)
  useEffect(() => {
    if (typeof window === "undefined" || !isEligibleRoute) return;

    const params = new URLSearchParams(window.location.search);
    const forcePromo = params.get("promo") === "1";

    if (!forcePromo) {
      try {
        if (window.localStorage.getItem(STORAGE_NEVER_KEY) === "1") return;
        if (window.sessionStorage.getItem(SESSION_CLOSED_KEY) === "1") return;
      } catch {
        // storage unavailable
      }
    } else {
      params.delete("promo");
      const nextSearch = params.toString();
      window.history.replaceState(
        null,
        "",
        nextSearch ? `${pathname}?${nextSearch}` : pathname
      );
    }

    let cancelled = false;
    fetch("/api/commerce/coupons", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: CouponsApiResponse | null) => {
        if (cancelled || !data?.signupOffer?.enabled) return;
        // 이미 신규 가입 쿠폰을 사용 완료한 회원에게는 반복 노출하지 않음 (?promo=1 강제 확인 제외)
        if (!forcePromo && data.hasUsedSignupCoupon) return;

        const coupons = Array.isArray(data.coupons) ? data.coupons : [];
        const available = coupons.some((c) => c.status === "available");

        setOffer(data.signupOffer);
        setIsMember(Boolean(data.isMember));
        setHasAvailableCoupon(available);
        setDataReady(true);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isEligibleRoute, pathname]);

  const open = isEligibleRoute && splashReady && dataReady && Boolean(offer) && !dismissed;

  const handleClose = useCallback(() => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(SESSION_CLOSED_KEY, "1");
    } catch {
      // ignore
    }
  }, []);

  const handleNeverShow = useCallback(() => {
    setDismissed(true);
    try {
      window.localStorage.setItem(STORAGE_NEVER_KEY, "1");
      window.sessionStorage.setItem(SESSION_CLOSED_KEY, "1");
    } catch {
      // ignore
    }
  }, []);

  // ESC 키 닫기 지원
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, handleClose]);

  const handlePrimaryAction = () => {
    handleClose();
    if (!isMember) {
      router.push("/login?next=%2Fstore");
    } else {
      router.push("/store");
    }
  };

  if (!open || !offer) return null;

  const validHours = offer.validDays * 24;
  const validityCopy =
    offer.validDays <= 7
      ? `수령 후 ${offer.validDays}일(${validHours}시간)간 유효`
      : `수령 후 ${offer.validDays}일간 유효`;

  const ctaLabel = !isMember
    ? `가입하고 ${offer.discountPercent}% 쿠폰 받기`
    : hasAvailableCoupon
    ? `내 ${offer.discountPercent}% 쿠폰으로 이용권 보기`
    : "이용권 보러 가기";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="signup-coupon-popup-title"
      className="fixed inset-0 z-[80] flex items-center justify-center px-5 py-6 bg-[#030712]/80 backdrop-blur-[8px]"
      onClick={handleClose}
    >
      <div
        className="animate-coupon-card-enter relative w-full max-w-[356px] rounded-[26px] overflow-hidden bg-[#0D1628] border border-[#DFBC68]/45 shadow-[0_36px_80px_-12px_rgba(0,0,0,0.94)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 상단 벨벳 크림슨 중심 야간 광채 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[340px] h-[230px] rounded-full opacity-85"
          style={{
            background:
              "radial-gradient(ellipse at center, rgba(168, 28, 38, 0.52) 0%, rgba(13, 22, 40, 0) 72%)",
          }}
        />

        {/* 안쪽 앤틱 브라스 헤어라인 프레임 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[9px] rounded-[18px] border border-[#DFBC68]/[0.18]"
        />

        {/* 네 모서리 금박 기하학 코너 라인 */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-[14px] w-[calc(100%-28px)] h-[calc(100%-28px)] text-[#DFBC68]/45"
          preserveAspectRatio="none"
          viewBox="0 0 100 100"
          fill="none"
        >
          <path d="M0 5 V0 H5" stroke="currentColor" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
          <path d="M95 0 H100 V5" stroke="currentColor" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
          <path d="M0 95 V100 H5" stroke="currentColor" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
          <path d="M95 100 H100 V95" stroke="currentColor" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
        </svg>

        {/* 우측 상단 닫기 버튼 */}
        <button
          type="button"
          onClick={handleClose}
          aria-label="이벤트 팝업 닫기"
          className="absolute top-4 right-4 z-20 w-8 h-8 rounded-full bg-[#0A1120]/75 hover:bg-[#16233D] border border-[#F6E8C6]/15 flex items-center justify-center text-[#C9C1B0] hover:text-[#F7F2E7] transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* 팝업 본문 */}
        <div className="relative z-10 px-6 pt-7 pb-5 text-center space-y-5">
          {/* 산타 메달리온 + 타이틀 */}
          <div className="space-y-3">
            <div className="mx-auto w-[62px] h-[62px] rounded-full p-[2px] bg-gradient-to-b from-[#F5E0A6] via-[#C9A045] to-[#6E4E16] shadow-[0_10px_24px_-6px_rgba(0,0,0,0.75)]">
              <img
                src="/images/santa-portal-portrait.webp?v=2"
                alt="산타할아버지"
                className="w-full h-full rounded-full object-cover"
              />
            </div>

            <div className="space-y-1.5">
              <h2
                id="signup-coupon-popup-title"
                className="font-story text-[22px] font-bold tracking-[-0.025em] leading-[1.3] text-[#F7F2E7]"
              >
                산타가 보내는 첫 만남 선물
              </h2>
              <p className="text-[13px] leading-[1.6] text-[#D8CEBC]">
                지금 가입하시면 산타와의 첫 영상통화를
                <br />
                특별 할인으로 바로 시작할 수 있어요.
              </p>
            </div>
          </div>

          {/* 북극 우체국 금박 절취선 쿠폰 티켓 */}
          <div className="relative overflow-hidden rounded-[16px] bg-[#131F36] border border-[#DFBC68]/45 px-5 py-4 text-left shadow-[0_14px_30px_-10px_rgba(0,0,0,0.65)]">
            {/* 1회 금박 빛 스윕 */}
            <div
              aria-hidden="true"
              className="animate-coupon-foil-sheen pointer-events-none absolute inset-y-0 left-0 w-24"
              style={{
                background:
                  "linear-gradient(90deg, rgba(242,218,154,0) 0%, rgba(242,218,154,0.24) 50%, rgba(242,218,154,0) 100%)",
              }}
            />

            {/* 티켓 상단: 할인율 + 쿠폰명 */}
            <div className="relative z-10 text-center pb-3.5">
              <div className="flex items-baseline justify-center gap-1.5">
                <span className="font-story text-[46px] font-bold leading-none tracking-[-0.03em] tabular-nums text-[#F2DA9A]">
                  {offer.discountPercent}%
                </span>
                <span className="font-story text-[19px] font-bold text-[#F7F2E7]">
                  할인 쿠폰
                </span>
              </div>
              <p className="mt-2 text-[12.5px] font-semibold text-[#EADBB8] truncate">
                {offer.couponName}
              </p>
            </div>

            {/* 점선 절취선 + 좌/우 반원 펀칭 노치 */}
            <div className="relative z-10 my-0.5 flex items-center">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -left-[29px] top-1/2 -translate-y-1/2 w-[18px] h-[18px] rounded-full bg-[#0D1628] border-r border-[#DFBC68]/45"
              />
              <div className="w-full border-t border-dashed border-[#DFBC68]/35" />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -right-[29px] top-1/2 -translate-y-1/2 w-[18px] h-[18px] rounded-full bg-[#0D1628] border-l border-[#DFBC68]/45"
              />
            </div>

            {/* 티켓 하단: 유효기간 & 적용 안내 */}
            <div className="relative z-10 pt-3 space-y-1.5 text-[12px] text-[#D8CEBC]">
              <div className="flex items-center justify-center gap-1.5 font-medium text-[#F2DA9A]">
                <Clock className="w-3.5 h-3.5 shrink-0 text-[#DFBC68]" />
                <span>{validityCopy}</span>
              </div>
              <div className="flex items-center justify-center gap-1.5 text-[11.5px] text-[#C9C1B0]">
                <Ticket className="w-3.5 h-3.5 shrink-0 text-[#DFBC68]/80" />
                <span>
                  {!isMember
                    ? "신규 가입 즉시 자동 발급 · 1주문 1매 적용"
                    : "결제 화면에서 자동 적용 · 1주문 1매 적용"}
                </span>
              </div>
            </div>
          </div>

          {/* 메인 CTA */}
          <button
            type="button"
            onClick={handlePrimaryAction}
            className="w-full h-12 rounded-full btn-velvet-crimson active:scale-[0.98] text-[#F7F2E7] font-semibold text-[14.5px] tracking-[-0.01em] flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <span>{ctaLabel}</span>
            <ArrowRight className="w-4 h-4 text-[#F2DA9A]" />
          </button>
        </div>

        {/* 팝업 하단 제어 바: 다시 보지 않기 | 닫기 */}
        <div className="relative z-10 grid grid-cols-[1fr_auto_1fr] items-center border-t border-[#F6E8C6]/10 bg-[#09101E]/85">
          <button
            type="button"
            onClick={handleNeverShow}
            className="h-11 text-[12.5px] font-medium text-[#C9C1B0] hover:text-[#F7F2E7] hover:bg-white/[0.03] transition cursor-pointer"
          >
            다시 보지 않기
          </button>
          <span aria-hidden="true" className="w-px h-4 bg-[#F6E8C6]/15" />
          <button
            type="button"
            onClick={handleClose}
            className="h-11 text-[12.5px] font-semibold text-[#EADBB8] hover:text-[#F7F2E7] hover:bg-white/[0.03] transition cursor-pointer"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
