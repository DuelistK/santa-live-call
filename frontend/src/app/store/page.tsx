"use client";
// 보호자용 이용권(5분·10분·30분, 10분 이상은 이브 특전 포함) · 정기 구독 스토어 및 상품 상세/혜택 비교 화면

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Clock,
  Crown,
  Sparkles,
  Check,
  ShieldCheck,
  Receipt,
  X,
  Info,
  Video,
  Users,
  Play,
  Ticket,
} from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { BusinessFooter } from "@/components/BusinessFooter";
import { ParentGateModal } from "@/components/ParentGateModal";
import { SantaDemoVideoModal } from "@/components/SantaDemoVideoModal";
import { useSantaSession } from "@/context/SantaSessionContext";
import { calculateCouponDiscount, getCouponRemainingDays } from "@/lib/coupons";
import { SHOW_SUBSCRIPTIONS } from "@/lib/features";
import { getPreviewableNow, isEvePerkUsable } from "@/lib/season";
import { Product, UsageBalance, UserCouponRecord } from "@/types/commerce";

interface StoreSignupOffer {
  enabled: boolean;
  couponName: string;
  discountPercent: number;
  validDays: number;
}

type StoreTab = "one_time" | "subscription" | "season_pass";


/** 상품(이용권 등급)별로 전용 일러스트를 보여 준다 (5분 첫 만남 · 10분 황금 왁스실 · 30분 오로라 특급) */
function productImageFor(p: Product): string {
  if (p.id === "prod_time_5m") return "/images/pass-5m.webp";
  if (p.id === "prod_time_10m") return "/images/pass-10m.webp";
  if (p.id === "prod_time_30m") return "/images/pass-30m.webp";
  switch (p.productType) {
    case "one_time_count":
      return "/images/santa-live-stage.webp";
    case "one_time_split":
      return "/images/story-north-pole.webp";
    case "season_pass":
      return "/images/story-magic-book.webp";
    default:
      return "/images/santa-portal-portrait.webp";
  }
}

function formatPrice(amount: number, currency: string) {
  if (currency === "KRW") return `${amount.toLocaleString("ko-KR")}원`;
  return `${currency} ${amount.toLocaleString()}`;
}

/** 일회성 이용권 중 처음에 골라 두는 추천 상품 */
const RECOMMENDED_PRODUCT_ID = "prod_time_10m";
/** 일회성 이용권 중 최대 혜택 상품 */
const BEST_VALUE_PRODUCT_ID = "prod_time_30m";

/**
 * 더 작은 이용권을 여러 장 사는 것보다 얼마나 싼지 (실제 판매가끼리 비교, 정가 할인 표시가 아님).
 * 이 상품 시간이 나누어떨어지는 가장 큰 작은 이용권과 비교한다. 예: 30분권 vs 10분권 3장
 */
function savingsVsSmaller(p: Product, list: Product[]) {
  if (p.grantCallCount > 0 || p.grantSeconds <= 0) return null;
  const base = list
    .filter(
      (q) =>
        q.id !== p.id &&
        q.grantCallCount === 0 &&
        q.grantSeconds > 0 &&
        q.grantSeconds < p.grantSeconds &&
        p.grantSeconds % q.grantSeconds === 0
    )
    .sort((a, b) => b.grantSeconds - a.grantSeconds)[0];
  if (!base) return null;
  const count = p.grantSeconds / base.grantSeconds;
  const saving = base.priceAmount * count - p.priceAmount;
  if (saving <= 0) return null;
  const amount = formatPrice(saving, p.currency);
  return {
    short: `${amount} 절약`,
    long: `${Math.floor(base.grantSeconds / 60)}분권 ${count}장보다 ${amount} 절약`,
  };
}

/** 이용권에 든 산타 목소리 답장 편지 수와 프리미엄 편지지 */
const LETTER_THEME_NAMES = ["", "황금 왁스실", "황금 왁스실·오로라 특급"];
function formatLetterThemes(p: Product) {
  return LETTER_THEME_NAMES[p.letterThemeRank] || "";
}

/** 30분(1800초) 이상 일회성 이용권인지 여부 (육아 치트키 산타 영상 6종 전용 특전 기준) */
function includesParentingClips(p: Product): boolean {
  return p.grantSeconds >= 1800;
}

/** 일회성 이용권(5분·10분·30분)별 실제 포함 혜택을 중복 없이 명확하게 정리 */
function buildOneTimeBenefitBullets(
  p: Product,
  evePerkUsable: boolean
): Array<{ text: string; highlight?: boolean }> {
  const mins = Math.floor(p.grantSeconds / 60);
  const items: Array<{ text: string; highlight?: boolean }> = [];

  if (p.grantSeconds >= 1800) {
    items.push({
      text: `산타 1:1 실시간 영상통화 ${mins}분 (매일 통화 · 형제·자매 추가금 없이 공유)`,
    });
    items.push({
      text: "육아 치트키 산타 영상 메시지 6종 무제한 (90일 내내 양치·취침·식사·정리·사이좋게·칭찬)",
      highlight: true,
    });
  } else {
    items.push({
      text: `산타 1:1 실시간 영상통화 ${mins}분 (여러 번 나눠 통화 · 형제·자매 공유)`,
    });
  }

  if (p.premiumContent && !includesParentingClips(p)) {
    items.push({
      text: `우리 집 거실 산타 인증샷 고화질 무제한${
        evePerkUsable ? " + 이브 실시간 썰매 추적 (12/24~25)" : ""
      }`,
      highlight: true,
    });
  }

  if (p.grantLetterCount > 0) {
    const theme = formatLetterThemes(p);
    items.push({
      text: includesParentingClips(p)
        ? `거실 산타 인증샷 무제한 + 목소리 답장 편지 ${p.grantLetterCount}통 (${theme})${evePerkUsable ? " + 이브 썰매 추적" : ""}`
        : theme
        ? `산타 목소리 답장 편지 ${p.grantLetterCount}통 (직접 읽어줘요 · ${theme})`
        : `산타 목소리 답장 편지 ${p.grantLetterCount}통 (산타가 직접 읽어줘요)`,
    });
  }

  items.push({
    text: "산타 3분 양치·5분 정리정돈 타이머 무제한 + 공식 착한 어린이 임명장 · 반응 영상 소장",
  });

  return items;
}

function formatGrantLabel(p: Product) {
  const mins = Math.floor(p.grantSeconds / 60);
  if (p.grantCallCount > 0) {
    return `${p.grantCallCount}회 (총 ${mins}분)`;
  }
  return `${mins}분 (${p.grantSeconds}초)`;
}

function StoreContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { note, commerceStatus, parentUnlocked, unlockParentGate } = useSantaSession();
  const hasCustomName = Boolean(
    note.childName && note.childName.trim() && note.childName !== "우리 아이"
  );
  const fromNoteReady = searchParams.get("ready") === "1";

  const initialTab = (searchParams.get("tab") as StoreTab) || "one_time";
  const authCode = searchParams.get("code");
  const [activeTab, setActiveTab] = useState<StoreTab>(
    ["one_time", ...(SHOW_SUBSCRIPTIONS ? ["subscription"] : [])].includes(initialTab)
      ? initialTab
      : "one_time"
  );

  // 이전 이메일 인증 링크가 /store?code=...로 바로 들어온 경우 /auth/confirm으로 넘겨 로그인 처리
  useEffect(() => {
    if (authCode) {
      window.location.replace(
        `/auth/confirm?next=${encodeURIComponent("/store")}&code=${encodeURIComponent(authCode)}`
      );
    }
  }, [authCode]);
  const [products, setProducts] = useState<Product[]>([]);
  const [balance, setBalance] = useState<UsageBalance | null>(null);
  const [mockAllowed, setMockAllowed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const initialPick = searchParams.get("pick") || RECOMMENDED_PRODUCT_ID;
  const [pickedOneTimeId, setPickedOneTimeId] = useState<string>(initialPick);
  const [showCompare, setShowCompare] = useState(false);
  const [showDemoVideo, setShowDemoVideo] = useState(false);
  const [showGate, setShowGate] = useState(false);
  const [pendingProductId, setPendingProductId] = useState<string | null>(null);
  const [bestCoupon, setBestCoupon] = useState<UserCouponRecord | null>(null);
  const [signupOffer, setSignupOffer] = useState<StoreSignupOffer | null>(null);
  const [isMember, setIsMember] = useState<boolean | null>(null);
  // 이브 특전 문구를 보여 줄지 정하는 현재 시각 (마운트 후 브라우저 시간, 그 전에는 이브 문구를 숨긴다)
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(getPreviewableNow()), []);
  const canUseEvePerk = (p: Product) =>
    Boolean(now && isEvePerkUsable(now, p.validityDays || undefined));
  // 출시 시즌 동안 일회성 이용권에 붙이는 안내 문구 (정가 대비 할인 표시는 쓰지 않음)
  const launchPromoLabel = now && isEvePerkUsable(now) ? "크리스마스 출시 특가" : "출시 특가";

  useEffect(() => {
    setLoadError(null);
    Promise.allSettled([
      fetch("/api/commerce/products", { cache: "no-store" }).then((r) =>
        r.ok ? r.json() : Promise.reject(new Error("products"))
      ),
      fetch("/api/commerce/me", { cache: "no-store" }).then((r) =>
        r.ok ? r.json() : Promise.reject(new Error("me"))
      ),
      fetch("/api/commerce/coupons?available=1", { cache: "no-store" }).then((r) =>
        r.ok ? r.json() : Promise.reject(new Error("coupons"))
      ),
    ])
      .then(([prodRes, meRes, cpnRes]) => {
        if (prodRes.status === "fulfilled" && Array.isArray(prodRes.value?.products)) {
          setProducts(prodRes.value.products);
          setMockAllowed(Boolean(prodRes.value?.mockPaymentAllowed));
        } else {
          setLoadError("상품 목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
        }
        if (meRes.status === "fulfilled" && meRes.value?.balance) {
          setBalance(meRes.value.balance);
        }
        if (cpnRes.status === "fulfilled" && cpnRes.value) {
          const member = Boolean(cpnRes.value.isMember);
          setIsMember(member);
          const coupons = Array.isArray(cpnRes.value.coupons)
            ? (cpnRes.value.coupons as UserCouponRecord[])
            : [];
          if (coupons.length > 0) {
            const top = [...coupons].sort(
              (a, b) =>
                b.discountPercent - a.discountPercent ||
                Date.parse(a.expiresAt) - Date.parse(b.expiresAt)
            )[0];
            setBestCoupon(top);
          } else {
            setBestCoupon(null);
          }
          setSignupOffer(cpnRes.value.signupOffer?.enabled ? cpnRes.value.signupOffer : null);
        }
      })
      .finally(() => setLoading(false));
  }, [reloadKey]);

  const filteredProducts = products.filter((p) => {
    if (!SHOW_SUBSCRIPTIONS && p.productType === "subscription") return false;
    if (activeTab === "one_time") {
      return (
        p.productType === "one_time_time" ||
        p.productType === "one_time_count" ||
        p.productType === "one_time_split"
      );
    }
    if (activeTab === "subscription") return p.productType === "subscription";
    return p.productType === "season_pass";
  });

  // 일회성 탭은 3칸 카드에서 고른 상품 하나만 아래에 자세히 보여 준다
  const pickedOneTime =
    activeTab === "one_time"
      ? filteredProducts.find((p) => p.id === pickedOneTimeId) || filteredProducts[0] || null
      : null;
  const detailProducts = activeTab === "one_time" ? (pickedOneTime ? [pickedOneTime] : []) : filteredProducts;
  // 비교표: 판매 중인 일회성 이용권
  const compareProducts = products.filter(
    (p) => p.productType === "one_time_time" || p.productType === "one_time_count" || p.productType === "one_time_split"
  );

  const handleStartCheckout = (productId: string) => {
    if (!parentUnlocked) {
      setPendingProductId(productId);
      setShowGate(true);
      return;
    }
    router.push(`/store/checkout?productId=${encodeURIComponent(productId)}`);
  };

  return (
    <div className="relative flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] overflow-hidden select-none">
      <NorthPoleBackdrop intensity="normal" />

      <div className="relative z-10 flex-1 overflow-y-auto px-5 pt-6 pb-8 space-y-5">
        {/* 상단 헤더 */}
        <header className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => router.push("/")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill text-xs font-medium text-[#F7F2E7]/90 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#DFBC68]" />
            <span>홈으로</span>
          </button>

          <Link
            href="/store/account"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill hover:border-[#DFBC68]/45 text-xs font-medium text-[#EDD18B]"
          >
            <Receipt className="w-3.5 h-3.5 text-[#DFBC68]" />
            <span>보유 이용권 · 내역</span>
          </Link>
        </header>

        {/* 타이틀 & 현재 잔액 */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#DFBC68]">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>보호자 전용 이용권 스토어</span>
            </span>
            {mockAllowed && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 font-semibold">
                테스트 결제 모드
              </span>
            )}
          </div>
          <h1 className="font-story text-2xl font-bold text-[#F7F2E7]">
            산타와 더 오래 이야기해요
          </h1>

          {/* 비밀 수첩 작성 완료 시 개인화 안내 (매몰 비용 → 자연스러운 전환) */}
          {hasCustomName && (
            <div
              className={`rounded-2xl px-3.5 py-2.5 border flex items-start gap-2.5 ${
                fromNoteReady
                  ? "bg-gradient-to-r from-[#2A1C16]/90 via-[#1A243D]/95 to-[#121C30]/95 border-[#DFBC68]/55 shadow-[0_8px_24px_rgba(223,188,104,0.16)]"
                  : "bg-[#121C30]/85 border-[#DFBC68]/30"
              }`}
            >
              <Sparkles className="w-4 h-4 text-[#DFBC68] shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-bold text-[#EDD18B] leading-snug">
                  {note.childName} 맞춤 비밀 수첩이 준비됐어요!
                </p>
                <p className="text-[11px] text-[#C9C1B0] leading-relaxed break-keep">
                  이용권을 고르시면 산타할아버지가 {note.childName}의 이름을 부르며 바로 영상통화를 시작해요.
                </p>
              </div>
            </div>
          )}

          {/* 모든 이용권 공통 핵심 가치 3가지: 아이 반응 영상 소장 · 형제자매 공유 · 미차감 보장 */}
          <div className="grid grid-cols-3 gap-1.5 pt-0.5">
            <div className="rounded-xl bg-[#121C30]/85 border border-[#F6E8C6]/10 px-2 py-2 text-center space-y-1">
              <Video className="w-3.5 h-3.5 text-[#DFBC68] mx-auto" />
              <p className="text-[10px] font-semibold text-[#F7F2E7] leading-tight break-keep">
                아이 반응 영상
                <br />
                녹화 · 소장
              </p>
            </div>
            <div className="rounded-xl bg-[#121C30]/85 border border-[#F6E8C6]/10 px-2 py-2 text-center space-y-1">
              <Users className="w-3.5 h-3.5 text-[#DFBC68] mx-auto" />
              <p className="text-[10px] font-semibold text-[#F7F2E7] leading-tight break-keep">
                형제 · 자매
                <br />
                추가금 없이 공유
              </p>
            </div>
            <div className="rounded-xl bg-[#121C30]/85 border border-[#F6E8C6]/10 px-2 py-2 text-center space-y-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#DFBC68] mx-auto" />
              <p className="text-[10px] font-semibold text-[#F7F2E7] leading-tight break-keep">
                연결 실패 시
                <br />
                0초 차감 보장
              </p>
            </div>
          </div>

          {/* 20초 실제 산타 영상통화 시연 미리보기 (결제 직전 확신 제공) */}
          <button
            type="button"
            onClick={() => setShowDemoVideo(true)}
            className="w-full rounded-2xl bg-[#121C30]/92 hover:bg-[#172440] border border-[#DFBC68]/35 p-2.5 flex items-center gap-3 text-left transition cursor-pointer active:scale-[0.99]"
          >
            <div className="relative w-12 h-16 rounded-xl overflow-hidden shrink-0 border border-[#DFBC68]/40">
              <img
                src="/images/santa-demo-seoyeon-poster.jpg"
                alt="서연이 실제 산타 영상통화 시연"
                className="w-full h-full object-cover"
              />
              <span className="absolute inset-0 bg-black/30 flex items-center justify-center">
                <span className="w-6 h-6 rounded-full bg-[#DFBC68] text-[#0A1120] flex items-center justify-center">
                  <Play className="w-3 h-3 fill-current ml-0.5" />
                </span>
              </span>
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-[10.5px] font-bold text-[#EDD18B]">
                실제 통화 미리보기 · 20초
              </p>
              <p className="text-xs font-bold text-[#F7F2E7] truncate">
                “우리 서연이, 올해 양치질도 잘했다고…”
              </p>
              <p className="text-[10.5px] text-[#C9C1B0] truncate">
                산타가 아이 이름과 수첩 내용을 직접 부르며 대화해요
              </p>
            </div>
          </button>

          {/* 5분·10분 구매자 대상: 누적 30분 육아 치트키 6종 업셀 게이지 */}
          {commerceStatus.loaded &&
            commerceStatus.totalPaidSeconds > 0 &&
            !commerceStatus.hasParentingClips && (() => {
              const paidMin = Math.floor(commerceStatus.totalPaidSeconds / 60);
              const remainMin = Math.max(1, 30 - paidMin);
              const pct = Math.min(95, Math.max(10, Math.round((commerceStatus.totalPaidSeconds / 1800) * 100)));
              return (
                <div className="rounded-2xl bg-[#121C30]/92 border border-[#DFBC68]/35 px-4 py-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-[#EDD18B]">
                      육아 치트키 영상 6종 해금까지 {remainMin}분 남았어요
                    </span>
                    <span className="text-[#C9C1B0] tabular-nums font-semibold">
                      {paidMin} / 30분
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#B88E34] to-[#F3D88B]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })()}

          {balance && (balance.availableSeconds > 0 || balance.availableCalls > 0) && (
            <div className="rounded-2xl bg-[#121C30]/90 border border-[#DFBC68]/25 px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-[#C9C1B0]">
                <Clock className="w-4 h-4 text-[#DFBC68]" />
                <span>현재 보유 통화 시간</span>
              </div>
              <span className="text-sm font-bold text-[#EDD18B] tabular-nums">
                {Math.floor(balance.availableSeconds / 60)}분{" "}
                {balance.availableSeconds % 60}초
                {balance.availableCalls > 0 ? ` · ${balance.availableCalls}회` : ""}
              </span>
            </div>
          )}
        </section>

        {/* 상품 유형 탭: 시즌 패스는 판매 중지(혜택은 10분·30분권 특전으로 이동), 정기 구독을 숨기면 탭 바 자체를 숨김 */}
        {SHOW_SUBSCRIPTIONS && (
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#121C30]/90 border border-[#F6E8C6]/10">
          {(
            [
              { id: "one_time", label: "일회성 이용권" },
              { id: "subscription", label: "정기 구독" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`h-9 rounded-xl text-xs font-semibold transition cursor-pointer ${
                activeTab === tab.id
                  ? "bg-[#DFBC68] text-[#0E1628]"
                  : "text-[#C9C1B0] hover:text-[#F7F2E7]"
              }`}
            >
              {tab.label}
            </button>
            ))}
        </div>
        )}

        {/* 상품 목록 */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-36 rounded-[20px] bg-[#121C30]/60 border border-white/5 animate-pulse"
              />
            ))}
          </div>
        ) : loadError ? (
          <section className="rounded-[22px] bg-[#121C30]/95 border border-red-400/30 p-5 text-center space-y-3">
            <p className="text-xs text-red-200">{loadError}</p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setReloadKey((k) => k + 1);
              }}
              className="px-4 py-2 rounded-full bg-[#DFBC68] text-[#0E1628] text-xs font-bold cursor-pointer"
            >
              다시 불러오기
            </button>
          </section>
        ) : (
          <div className="space-y-3">
            {/* 보유 할인 쿠폰 적용 예고 배너 또는 비회원 신규 가입 쿠폰 안내 */}
            {bestCoupon ? (() => {
              const daysLeft = getCouponRemainingDays(bestCoupon.expiresAt);
              return (
                <div className="rounded-2xl bg-emerald-500/12 border border-emerald-400/35 px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <Ticket className="w-4 h-4 text-emerald-300 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-emerald-200 truncate">
                        내 {bestCoupon.discountPercent}% 할인 쿠폰 적용 예정
                      </p>
                      <p className="text-[10.5px] text-emerald-100/80 truncate">
                        {bestCoupon.couponName}
                        {daysLeft > 0 ? ` · D-${daysLeft}` : ""}
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[10px] font-bold text-emerald-200 shrink-0 whitespace-nowrap">
                    결제 시 자동 적용
                  </span>
                </div>
              );
            })() : isMember === false && signupOffer ? (
              <div className="rounded-2xl bg-[#16223A] border border-[#DFBC68]/40 px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <Ticket className="w-4 h-4 text-[#DFBC68] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#F2DA9A] truncate">
                      신규 가입 시 {signupOffer.discountPercent}% 할인 쿠폰 즉시 발급
                    </p>
                    <p className="text-[10.5px] text-[#C9C1B0] truncate">
                      {signupOffer.validDays <= 7
                        ? `수령 후 ${signupOffer.validDays}일(${signupOffer.validDays * 24}시간) 유효`
                        : `수령 후 ${signupOffer.validDays}일 유효`}
                    </p>
                  </div>
                </div>
                <Link
                  href="/login?next=%2Fstore"
                  className="px-2.5 py-1 rounded-full bg-[#DFBC68] text-[#0E1628] text-[10.5px] font-bold shrink-0 whitespace-nowrap"
                >
                  쿠폰 받기
                </Link>
              </div>
            ) : null}

            {activeTab === "one_time" && filteredProducts.length > 0 && (
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="일회성 이용권 선택">
                {filteredProducts.map((p) => {
                  const picked = p.id === pickedOneTime?.id;
                  const isRecommended = p.id === RECOMMENDED_PRODUCT_ID;
                  const isBestValue = p.id === BEST_VALUE_PRODUCT_ID;
                  const saving = savingsVsSmaller(p, filteredProducts);
                  const couponCalc = bestCoupon
                    ? calculateCouponDiscount(p.priceAmount, bestCoupon.discountPercent)
                    : null;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={picked}
                      onClick={() => setPickedOneTimeId(p.id)}
                      className={`relative flex flex-col text-left rounded-2xl p-3 border transition cursor-pointer ${
                        picked
                          ? "bg-[#1A2640] border-[#DFBC68] shadow-[0_0_20px_rgba(223,188,104,0.22)]"
                          : isRecommended || isBestValue
                          ? "bg-[#141F36]/95 border-[#DFBC68]/25 hover:border-[#DFBC68]/50"
                          : "bg-[#121C30]/80 border-[#F6E8C6]/10 hover:border-[#F6E8C6]/25"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 min-h-[18px]">
                        {isRecommended ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[#DFBC68] text-[#0E1628] text-[9px] font-extrabold leading-none">
                            인기 추천
                          </span>
                        ) : isBestValue ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-emerald-400/20 border border-emerald-400/45 text-emerald-200 text-[9px] font-extrabold leading-none">
                            최대 혜택
                          </span>
                        ) : (
                          <span className="text-[10px] text-[#C9C1B0]/70 truncate">{p.subtitle}</span>
                        )}
                      </div>

                      <p className="mt-1.5 text-lg font-extrabold text-[#F7F2E7] leading-tight">
                        {Math.floor(p.grantSeconds / 60)}분
                      </p>

                      {couponCalc && couponCalc.discountAmount > 0 ? (
                        <div className="mt-1 space-y-0.5">
                          <p className="text-[10px] text-[#C9C1B0]/65 line-through tabular-nums leading-none">
                            {formatPrice(p.priceAmount, p.currency)}
                          </p>
                          <p className="text-sm font-extrabold text-emerald-300 tabular-nums leading-tight">
                            {formatPrice(couponCalc.finalAmount, p.currency)}
                          </p>
                        </div>
                      ) : (
                        <p className="mt-1 text-sm font-extrabold text-[#EDD18B] tabular-nums">
                          {formatPrice(p.priceAmount, p.currency)}
                        </p>
                      )}

                      <div className="mt-2 pt-2 border-t border-white/10 space-y-1 flex-1">
                        {saving && (
                          <span className="inline-block rounded-md bg-emerald-500/18 border border-emerald-400/35 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-300 tabular-nums leading-tight">
                            {saving.short}
                          </span>
                        )}
                        {includesParentingClips(p) && (
                          <p className="text-[10px] font-bold text-[#EDD18B] flex items-center gap-0.5">
                            <Sparkles className="w-2.5 h-2.5 text-[#DFBC68] shrink-0" />
                            <span>육아 영상 6종</span>
                          </p>
                        )}
                        {p.premiumContent && (
                          <p className="text-[10px] font-bold text-[#F2DA9A] flex items-center gap-0.5">
                            <Crown className="w-2.5 h-2.5 text-[#DFBC68] shrink-0" />
                            <span>{canUseEvePerk(p) ? "이브 특전" : "거실 인증샷"}</span>
                          </p>
                        )}
                        {p.grantLetterCount > 0 && (
                          <p className={`text-[10px] ${p.letterThemeRank > 0 ? "text-[#F7F2E7]/90 font-semibold" : "text-[#C9C1B0]/85"}`}>
                            목소리 편지 {p.grantLetterCount}통
                          </p>
                        )}
                        {!p.premiumContent && !includesParentingClips(p) && (
                          <p className="text-[10px] text-[#C9C1B0]/75">
                            임명장·리포트
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
            {detailProducts.map((product) => {
              const detailCouponCalc = bestCoupon
                ? calculateCouponDiscount(product.priceAmount, bestCoupon.discountPercent)
                : null;
              return (
              <article
                key={product.id}
                className="rounded-[22px] bg-[#121C30]/95 border border-[#F6E8C6]/12 p-4 space-y-3 shadow-lg"
              >
                {/* 상품 등급별 전용 일러스트 (5분·10분·30분 각각 다른 아트워크) */}
                <img
                  src={productImageFor(product)}
                  alt={`${product.name} 대표 이미지`}
                  className="w-full h-36 object-cover object-center rounded-[16px] bg-[#0A1120] border border-white/10"
                  loading="eager"
                  decoding="async"
                />
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {product.premiumContent && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#DFBC68]/18 border border-[#DFBC68]/45 text-[10px] font-bold text-[#EDD18B]">
                          <Crown className="w-3 h-3" />
                          <span>프리미엄 포함</span>
                        </span>
                      )}
                      {product.billingCycle !== "none" && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-semibold text-emerald-300">
                          {product.billingCycle === "yearly" ? "연간 자동갱신" : "월간 자동갱신"}
                        </span>
                      )}
                      {product.productType === "season_pass" && (
                        <span className="px-2 py-0.5 rounded-full bg-[#9E1B20]/30 border border-[#DFBC68]/40 text-[10px] font-semibold text-[#F2DA9A]">
                          시즌 기간제
                        </span>
                      )}
                      {activeTab === "one_time" && (
                        <span className="px-2 py-0.5 rounded-full bg-[#9E1B20]/30 border border-[#DFBC68]/40 text-[10px] font-semibold text-[#F2DA9A]">
                          {launchPromoLabel}
                        </span>
                      )}
                    </div>
                    <h2 className="font-story text-base font-bold text-[#F7F2E7]">
                      {product.name}
                    </h2>
                    <p className="text-xs text-[#C9C1B0]">{product.subtitle}</p>
                  </div>

                  <div className="text-right shrink-0">
                    {detailCouponCalc && detailCouponCalc.discountAmount > 0 ? (
                      <>
                        <div className="text-[11px] text-[#C9C1B0]/65 line-through tabular-nums">
                          {formatPrice(product.priceAmount, product.currency)}
                        </div>
                        <div className="text-base font-extrabold text-emerald-300 tabular-nums">
                          {formatPrice(detailCouponCalc.finalAmount, product.currency)}
                        </div>
                        <div className="text-[10px] font-semibold text-emerald-300/90 tabular-nums">
                          {bestCoupon?.discountPercent}% 쿠폰가 (-{detailCouponCalc.discountAmount.toLocaleString("ko-KR")}원)
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-base font-extrabold text-[#EDD18B] tabular-nums">
                          {formatPrice(product.priceAmount, product.currency)}
                        </div>
                        <div className="text-[10px] text-[#C9C1B0]/80">
                          최종 결제금액
                        </div>
                      </>
                    )}
                    {activeTab === "one_time" && savingsVsSmaller(product, filteredProducts) && (
                      <div className="mt-0.5 text-[10px] font-semibold text-emerald-300">
                        {savingsVsSmaller(product, filteredProducts)?.long}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 text-[11px] text-[#F2DA9A] bg-[#0A1120]/70 rounded-xl px-3 py-2 border border-white/5">
                  <Sparkles className="w-3.5 h-3.5 text-[#DFBC68] shrink-0" />
                  <span>제공 통화: {formatGrantLabel(product)}</span>
                  {product.validityDays && (
                    <span className="text-[#C9C1B0] ml-auto">
                      유효 {product.validityDays}일
                    </span>
                  )}
                  {product.seasonEndAt && (
                    <span className="text-[#C9C1B0] ml-auto">
                      ~{product.seasonEndAt.slice(0, 10)}
                    </span>
                  )}
                </div>

                <ul className="space-y-1.5">
                  {activeTab === "one_time"
                    ? buildOneTimeBenefitBullets(product, canUseEvePerk(product)).map((item) => (
                        <li
                          key={item.text}
                          className={`flex items-start gap-1.5 text-[11px] leading-snug break-keep ${
                            item.highlight
                              ? "text-[#EDD18B] font-semibold"
                              : "text-[#F7F2E7]/88"
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 text-[#DFBC68] shrink-0 mt-0.5" />
                          <span>{item.text}</span>
                        </li>
                      ))
                    : product.features.slice(0, 4).map((feat) => (
                        <li
                          key={feat}
                          className="flex items-start gap-1.5 text-[11px] text-[#F7F2E7]/85"
                        >
                          <Check className="w-3.5 h-3.5 text-[#DFBC68] shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                </ul>

                {product.billingCycle !== "none" && (
                  <p className="text-[10px] text-[#C9C1B0]/75 leading-relaxed border-t border-white/[0.06] pt-2">
                    {product.termsSummary}
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedProduct(product)}
                    className="h-10 rounded-full bg-[#0A1120] hover:bg-[#192640] border border-[#F6E8C6]/15 text-xs font-semibold text-[#C9C1B0] hover:text-[#F7F2E7] transition cursor-pointer"
                  >
                    상세 혜택 보기
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartCheckout(product.id)}
                    className="h-10 rounded-full btn-velvet-crimson text-xs font-bold text-[#F7F2E7] transition cursor-pointer active:scale-95"
                  >
                    {detailCouponCalc && detailCouponCalc.discountAmount > 0
                      ? `${formatPrice(detailCouponCalc.finalAmount, product.currency)} 결제하기`
                      : "선택하고 진행"}
                  </button>
                </div>
              </article>
              );
            })}
          </div>
        )}

        {/* 혜택 비교 열기 & 정책 안내 */}
        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={() => setShowCompare(true)}
            className="w-full h-11 rounded-2xl bg-[#121C30]/85 hover:bg-[#192640] border border-[#F6E8C6]/12 text-xs font-semibold text-[#EDD18B] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Info className="w-4 h-4 text-[#DFBC68]" />
            <span>
              이용권 한눈에 비교
            </span>
          </button>

        </div>
        <BusinessFooter />
      </div>

      {/* 상품 상세 모달 */}
      {selectedProduct && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-3"
          onClick={() => setSelectedProduct(null)}
        >
          <div
            className="w-full max-w-[392px] rounded-[24px] bg-[#121C30] border border-[#DFBC68]/40 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-story text-lg font-bold text-[#F7F2E7]">
                  {selectedProduct.name}
                </h3>
                <p className="text-xs text-[#C9C1B0] mt-0.5">
                  {selectedProduct.subtitle}
                </p>
              </div>
              <button
                type="button"
                aria-label="닫기"
                onClick={() => setSelectedProduct(null)}
                className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-[#C9C1B0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#F7F2E7]/85 leading-relaxed">
              {selectedProduct.description}
            </p>

            <ul className="space-y-1.5 rounded-xl bg-[#0A1120]/60 border border-white/5 p-3">
              {(selectedProduct.billingCycle === "none"
                ? buildOneTimeBenefitBullets(selectedProduct, canUseEvePerk(selectedProduct)).map((b) => b.text)
                : selectedProduct.features
              ).map((feat) => (
                <li key={feat} className="flex items-start gap-1.5 text-[11px] text-[#F7F2E7]/90 leading-snug break-keep">
                  <Check className="w-3.5 h-3.5 text-[#DFBC68] shrink-0 mt-0.5" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>

            <div className="rounded-xl bg-[#0A1120] border border-white/10 p-3.5 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#C9C1B0]">결제 금액</span>
                <span className="font-bold text-[#EDD18B]">
                  {formatPrice(selectedProduct.priceAmount, selectedProduct.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#C9C1B0]">제공 통화량</span>
                <span className="font-semibold text-[#F7F2E7]">
                  {formatGrantLabel(selectedProduct)}
                </span>
              </div>
              {SHOW_SUBSCRIPTIONS && selectedProduct.billingCycle !== "none" && (
                <div className="flex justify-between">
                  <span className="text-[#C9C1B0]">자동 갱신 여부</span>
                  <span className="font-semibold text-[#F7F2E7]">
                    {selectedProduct.billingCycle === "yearly" ? "매년 자동 갱신" : "매월 자동 갱신"}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[#C9C1B0]">목소리 답장 편지</span>
                <span className="font-semibold text-[#F7F2E7]">
                  {selectedProduct.grantLetterCount > 0
                    ? [`${selectedProduct.grantLetterCount}통`, formatLetterThemes(selectedProduct)]
                        .filter(Boolean)
                        .join(" · ")
                    : "-"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#C9C1B0]">육아 치트키 영상 6종</span>
                <span className={`font-semibold ${includesParentingClips(selectedProduct) ? "text-[#EDD18B]" : "text-[#C9C1B0]/60"}`}>
                  {includesParentingClips(selectedProduct) ? "무제한 포함" : "30분권 전용"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#C9C1B0]">우리 집 거실 산타 인증샷</span>
                <span className={`font-semibold ${selectedProduct.premiumContent ? "text-[#EDD18B]" : "text-[#C9C1B0]/60"}`}>
                  {selectedProduct.premiumContent ? "고화질 무제한" : "10분권~ 전용"}
                </span>
              </div>
              {canUseEvePerk(selectedProduct) && (
                <div className="flex justify-between">
                  <span className="text-[#C9C1B0]">이브 산타 추적</span>
                  <span className="font-semibold text-[#F7F2E7]">
                    {selectedProduct.premiumContent ? "포함" : "-"}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[#C9C1B0]">3분 양치 · 5분 정리 타이머</span>
                <span className="font-semibold text-[#F7F2E7]">무제한 포함</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#C9C1B0]">아이 반응 영상 녹화 · 리포트</span>
                <span className="font-semibold text-[#F7F2E7]">포함</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#C9C1B0]">형제 · 자매 프로필 공유</span>
                <span className="font-semibold text-[#F7F2E7]">추가금 없음</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#C9C1B0]">공식 착한 어린이 임명장</span>
                <span className="font-semibold text-[#F7F2E7]">포함</span>
              </div>
            </div>

            {SHOW_SUBSCRIPTIONS && selectedProduct.billingCycle !== "none" && (
              <div className="text-[11px] text-[#C9C1B0] bg-[#0A1120]/60 rounded-xl p-3 border border-white/5 leading-relaxed">
                <strong className="text-[#EDD18B] block mb-1">해지 안내</strong>
                {selectedProduct.termsSummary}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                const pid = selectedProduct.id;
                setSelectedProduct(null);
                handleStartCheckout(pid);
              }}
              className="w-full h-12 rounded-full btn-velvet-crimson text-sm font-bold text-[#F7F2E7] cursor-pointer"
            >
              주문 확인으로 이동
            </button>
          </div>
        </div>
      )}

      {/* 혜택 비교 모달 */}
      {showCompare && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-3"
          onClick={() => setShowCompare(false)}
        >
          <div
            className="w-full max-w-[392px] rounded-[24px] bg-[#121C30] border border-[#F6E8C6]/15 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-story text-lg font-bold text-[#F7F2E7]">
                이용권 유형별 혜택 비교
              </h3>
              <button
                type="button"
                aria-label="닫기"
                onClick={() => setShowCompare(false)}
                className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-[#C9C1B0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-[11px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-[#EDD18B]">
                    <th className="py-2 pr-2 font-semibold text-[#C9C1B0]">혜택</th>
                    {compareProducts.map((p) => {
                      const isRec = p.id === RECOMMENDED_PRODUCT_ID;
                      const isBest = p.id === BEST_VALUE_PRODUCT_ID;
                      return (
                        <th
                          key={p.id}
                          className={`py-2 px-2 text-center align-bottom ${
                            isRec || isBest ? "bg-[#DFBC68]/[0.07] rounded-t-lg" : ""
                          }`}
                        >
                          {isRec && (
                            <span className="block mx-auto mb-1 w-fit px-1.5 py-0.5 rounded-full bg-[#DFBC68] text-[#0E1628] text-[9px] font-extrabold leading-none">
                              인기
                            </span>
                          )}
                          {isBest && (
                            <span className="block mx-auto mb-1 w-fit px-1.5 py-0.5 rounded-full bg-emerald-400/20 border border-emerald-400/45 text-emerald-200 text-[9px] font-extrabold leading-none">
                              최대 혜택
                            </span>
                          )}
                          <span className={`text-xs font-extrabold ${isRec || isBest ? "text-[#F7F2E7]" : "text-[#C9C1B0]"}`}>
                            {Math.floor(p.grantSeconds / 60)}분
                          </span>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-[#F7F2E7]/85">
                  <tr>
                    <td className="py-2.5 pr-2 text-[#C9C1B0]">가격</td>
                    {compareProducts.map((p) => {
                      const highlight = p.id === RECOMMENDED_PRODUCT_ID || p.id === BEST_VALUE_PRODUCT_ID;
                      return (
                        <td
                          key={p.id}
                          className={`py-2.5 px-2 text-center tabular-nums whitespace-nowrap ${
                            highlight ? "bg-[#DFBC68]/[0.07] font-bold text-[#EDD18B]" : "text-[#C9C1B0]/85"
                          }`}
                        >
                          {formatPrice(p.priceAmount, p.currency)}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-2 text-[#C9C1B0]">절약 혜택</td>
                    {compareProducts.map((p) => {
                      const saving = savingsVsSmaller(p, compareProducts);
                      const highlight = p.id === RECOMMENDED_PRODUCT_ID || p.id === BEST_VALUE_PRODUCT_ID;
                      return (
                        <td
                          key={p.id}
                          className={`py-2.5 px-2 text-center whitespace-nowrap ${
                            highlight ? "bg-[#DFBC68]/[0.07]" : ""
                          }`}
                        >
                          {saving ? (
                            <span className="inline-block rounded-full bg-emerald-500/20 border border-emerald-400/40 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300 tabular-nums">
                              {saving.short}
                            </span>
                          ) : (
                            <span className="text-[#C9C1B0]/25">-</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-2 text-[#C9C1B0]">거실 산타 인증샷</td>
                    {compareProducts.map((p) => {
                      const highlight = p.id === RECOMMENDED_PRODUCT_ID || p.id === BEST_VALUE_PRODUCT_ID;
                      return (
                        <td
                          key={p.id}
                          className={`py-2.5 px-2 text-center ${highlight ? "bg-[#DFBC68]/[0.07]" : ""}`}
                        >
                          {p.premiumContent ? (
                            <span className="inline-flex items-center justify-center gap-0.5 font-bold text-[#EDD18B]">
                              <Check className="w-3 h-3 text-[#DFBC68]" />
                              고화질
                            </span>
                          ) : (
                            <span className="text-[#C9C1B0]/45">미리보기</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  {compareProducts.some(canUseEvePerk) && (
                    <tr>
                      <td className="py-2.5 pr-2 text-[#C9C1B0]">이브 산타 추적</td>
                      {compareProducts.map((p) => {
                        const highlight = p.id === RECOMMENDED_PRODUCT_ID || p.id === BEST_VALUE_PRODUCT_ID;
                        return (
                          <td
                            key={p.id}
                            className={`py-2.5 px-2 text-center ${highlight ? "bg-[#DFBC68]/[0.07]" : ""}`}
                          >
                            {p.premiumContent ? (
                              <span className="inline-flex items-center justify-center gap-0.5 font-bold text-[#EDD18B]">
                                <Check className="w-3 h-3 text-[#DFBC68]" />
                                포함
                              </span>
                            ) : (
                              <span className="text-[#C9C1B0]/25">-</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  )}
                  <tr>
                    <td className="py-2.5 pr-2 text-[#C9C1B0]">3분 양치·5분 정리 타이머</td>
                    {compareProducts.map((p) => {
                      const highlight = p.id === RECOMMENDED_PRODUCT_ID || p.id === BEST_VALUE_PRODUCT_ID;
                      return (
                        <td
                          key={p.id}
                          className={`py-2.5 px-2 text-center ${highlight ? "bg-[#DFBC68]/[0.07]" : ""}`}
                        >
                          <span className="inline-flex items-center justify-center gap-0.5 font-bold text-[#EDD18B]">
                            <Check className="w-3 h-3 text-[#DFBC68]" />
                            포함
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-2 text-[#C9C1B0]">착한 어린이 임명장</td>
                    {compareProducts.map((p) => {
                      const highlight = p.id === RECOMMENDED_PRODUCT_ID || p.id === BEST_VALUE_PRODUCT_ID;
                      return (
                        <td
                          key={p.id}
                          className={`py-2.5 px-2 text-center ${highlight ? "bg-[#DFBC68]/[0.07]" : ""}`}
                        >
                          <span className="inline-flex items-center justify-center gap-0.5 font-bold text-[#EDD18B]">
                            <Check className="w-3 h-3 text-[#DFBC68]" />
                            포함
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-2 text-[#C9C1B0]">목소리 답장 편지</td>
                    {compareProducts.map((p) => {
                      const highlight = p.id === RECOMMENDED_PRODUCT_ID || p.id === BEST_VALUE_PRODUCT_ID;
                      return (
                        <td
                          key={p.id}
                          className={`py-2.5 px-2 text-center tabular-nums ${
                            highlight ? "bg-[#DFBC68]/[0.07] font-bold text-[#F7F2E7]" : "text-[#C9C1B0]/85"
                          }`}
                        >
                          {p.grantLetterCount > 0 ? `${p.grantLetterCount}통` : <span className="text-[#C9C1B0]/25">-</span>}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-2 text-[#C9C1B0]">프리미엄 편지지</td>
                    {compareProducts.map((p) => {
                      const highlight = p.id === RECOMMENDED_PRODUCT_ID || p.id === BEST_VALUE_PRODUCT_ID;
                      return (
                        <td
                          key={p.id}
                          className={`py-2.5 px-2 text-center ${highlight ? "bg-[#DFBC68]/[0.07]" : ""}`}
                        >
                          {p.letterThemeRank >= 2 ? (
                            <span className="font-bold text-[#EDD18B]">황금·오로라</span>
                          ) : p.letterThemeRank === 1 ? (
                            <span className="font-semibold text-[#F2DA9A]">황금 왁스실</span>
                          ) : (
                            <span className="text-[#C9C1B0]/25">-</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-2 text-[#C9C1B0]">육아 치트키 영상 6종</td>
                    {compareProducts.map((p) => {
                      const highlight = p.id === RECOMMENDED_PRODUCT_ID || p.id === BEST_VALUE_PRODUCT_ID;
                      return (
                        <td
                          key={p.id}
                          className={`py-2.5 px-2 text-center ${highlight ? "bg-[#DFBC68]/[0.07]" : ""}`}
                        >
                          {includesParentingClips(p) ? (
                            <span className="inline-flex items-center justify-center gap-0.5 font-bold text-[#EDD18B]">
                              <Check className="w-3 h-3 text-[#DFBC68]" />
                              무제한
                            </span>
                          ) : (
                            <span className="text-[#C9C1B0]/25">-</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-2 text-[#C9C1B0]">아이 반응 영상 녹화</td>
                    {compareProducts.map((p) => {
                      const highlight = p.id === RECOMMENDED_PRODUCT_ID || p.id === BEST_VALUE_PRODUCT_ID;
                      return (
                        <td
                          key={p.id}
                          className={`py-2.5 px-2 text-center ${highlight ? "bg-[#DFBC68]/[0.07]" : ""}`}
                        >
                          <span className="inline-flex items-center justify-center gap-0.5 font-bold text-[#EDD18B]">
                            <Check className="w-3 h-3 text-[#DFBC68]" />
                            소장
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-2 text-[#C9C1B0]">형제·자매 공유</td>
                    {compareProducts.map((p) => {
                      const highlight = p.id === RECOMMENDED_PRODUCT_ID || p.id === BEST_VALUE_PRODUCT_ID;
                      return (
                        <td
                          key={p.id}
                          className={`py-2.5 px-2 text-center ${highlight ? "bg-[#DFBC68]/[0.07]" : ""}`}
                        >
                          <span className="inline-flex items-center justify-center gap-0.5 font-bold text-[#EDD18B]">
                            <Check className="w-3 h-3 text-[#DFBC68]" />
                            무료
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-2 text-[#C9C1B0]">유효기간</td>
                    {compareProducts.map((p) => {
                      const highlight = p.id === RECOMMENDED_PRODUCT_ID || p.id === BEST_VALUE_PRODUCT_ID;
                      return (
                        <td
                          key={p.id}
                          className={`py-2.5 px-2 text-center tabular-nums ${
                            highlight ? "bg-[#DFBC68]/[0.07] rounded-b-lg text-[#F7F2E7]" : "text-[#C9C1B0]/65"
                          }`}
                        >
                          {p.validityDays ? `${p.validityDays}일` : "-"}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="rounded-xl bg-[#0A1120]/75 border border-[#DFBC68]/20 px-3 py-2.5 space-y-1 text-[11px] text-[#F2DA9A]">
              <p className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#DFBC68] shrink-0" />
                <span>이용권 하나로 형제·자매 추가금 없이 함께 사용 · 자동 결제 없음</span>
              </p>
              <p className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#DFBC68] shrink-0" />
                <span>연결 실패나 대화 시작 전 종료 시 시간 차감 없음</span>
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowCompare(false)}
              className="w-full h-10 rounded-full bg-[#DFBC68] text-[#0E1628] text-xs font-bold cursor-pointer"
            >
              확인
            </button>
          </div>
        </div>
      )}

      <SantaDemoVideoModal
        open={showDemoVideo}
        onClose={() => setShowDemoVideo(false)}
        ctaLabel="이용권 선택하러 돌아가기"
        onCtaClick={() => {}}
      />

      <ParentGateModal
        open={showGate}
        onClose={() => {
          setShowGate(false);
          setPendingProductId(null);
        }}
        onVerified={() => {
          unlockParentGate();
          setShowGate(false);
          if (pendingProductId) {
            const target = pendingProductId;
            setPendingProductId(null);
            router.push(`/store/checkout?productId=${encodeURIComponent(target)}`);
          }
        }}
      />
    </div>
  );
}

export default function StorePage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center bg-[#0A1120] text-[#C9C1B0] text-xs">
          스토어를 불러오는 중...
        </div>
      }
    >
      <StoreContent />
    </Suspense>
  );
}
