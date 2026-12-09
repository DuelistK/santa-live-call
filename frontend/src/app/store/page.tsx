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
} from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { BusinessFooter } from "@/components/BusinessFooter";
import { ParentGateModal } from "@/components/ParentGateModal";
import { useSantaSession } from "@/context/SantaSessionContext";
import { SHOW_SUBSCRIPTIONS } from "@/lib/features";
import { Product, UsageBalance } from "@/types/commerce";

type StoreTab = "one_time" | "subscription" | "season_pass";


/** 상품 유형별로 실제 서비스 장면 이미지를 보여 준다 (심사 기준: 실제 상품 이미지) */
function productImageFor(p: Product): string {
  switch (p.productType) {
    case "one_time_count":
      return "/images/santa-live-stage.png";
    case "one_time_split":
      return "/images/story-north-pole.png";
    case "season_pass":
      return "/images/story-magic-book.png";
    default:
      return "/images/santa-portal-portrait.png";
  }
}

function formatPrice(amount: number, currency: string) {
  if (currency === "KRW") return `${amount.toLocaleString("ko-KR")}원`;
  return `${currency} ${amount.toLocaleString()}`;
}

/** 출시 시즌 동안 일회성 이용권에 붙이는 안내 문구 (정가 대비 할인 표시는 쓰지 않음) */
const LAUNCH_PROMO_LABEL = "크리스마스 출시 특가";
/** 일회성 이용권 중 처음에 골라 두는 추천 상품 */
const RECOMMENDED_PRODUCT_ID = "prod_time_10m";

/** 분당 가격: 나누어떨어지지 않으면 반올림하고 '약'을 붙인다 */
function formatPerMinute(p: Product) {
  const mins = p.grantSeconds / 60;
  if (!mins || p.grantCallCount > 0) return null;
  const per = p.priceAmount / mins;
  return `분당 ${Number.isInteger(per) ? "" : "약 "}${Math.round(per).toLocaleString("ko-KR")}원`;
}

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

/** 이용권에 든 산타 편지 수와 프리미엄 편지지 */
const LETTER_THEME_NAMES = ["", "황금 왁스실", "황금 왁스실·오로라 특급"];
function formatLetterThemes(p: Product) {
  return LETTER_THEME_NAMES[p.letterThemeRank] || "";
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
  const { parentUnlocked, unlockParentGate } = useSantaSession();

  const initialTab = (searchParams.get("tab") as StoreTab) || "one_time";
  const [activeTab, setActiveTab] = useState<StoreTab>(
    ["one_time", ...(SHOW_SUBSCRIPTIONS ? ["subscription"] : [])].includes(initialTab)
      ? initialTab
      : "one_time"
  );
  const [products, setProducts] = useState<Product[]>([]);
  const [balance, setBalance] = useState<UsageBalance | null>(null);
  const [mockAllowed, setMockAllowed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [pickedOneTimeId, setPickedOneTimeId] = useState<string>(RECOMMENDED_PRODUCT_ID);
  const [showCompare, setShowCompare] = useState(false);
  const [showGate, setShowGate] = useState(false);
  const [pendingProductId, setPendingProductId] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/commerce/products").then((r) => r.json()),
      fetch("/api/commerce/me").then((r) => r.json()),
    ])
      .then(([prodData, meData]) => {
        if (Array.isArray(prodData?.products)) {
          setProducts(prodData.products);
        }
        setMockAllowed(Boolean(prodData?.mockPaymentAllowed));
        if (meData?.balance) {
          setBalance(meData.balance);
        }
      })
      .finally(() => setLoading(false));
  }, []);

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
          <p className="text-xs text-[#C9C1B0] leading-relaxed">
            연결 실패나 대화 시작 전 종료는 시간이 차감되지 않아요.
          </p>

          {balance && (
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
        ) : (
          <div className="space-y-3">
            {activeTab === "one_time" && filteredProducts.length > 0 && (
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="일회성 이용권 선택">
                {filteredProducts.map((p) => {
                  const picked = p.id === pickedOneTime?.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={picked}
                      onClick={() => setPickedOneTimeId(p.id)}
                      className={`text-left rounded-2xl p-3 border transition cursor-pointer ${
                        picked
                          ? "bg-[#1A2640] border-[#DFBC68] shadow-[0_0_18px_rgba(223,188,104,0.18)]"
                          : "bg-[#121C30]/95 border-[#F6E8C6]/12 hover:border-[#F6E8C6]/30"
                      }`}
                    >
                      <p className="text-[10px] text-[#C9C1B0] truncate">{p.subtitle}</p>
                      <p className="mt-1 text-lg font-extrabold text-[#F7F2E7]">
                        {Math.floor(p.grantSeconds / 60)}분
                      </p>
                      <span className="mt-1 block w-full rounded-xl bg-[#9E1B20]/35 border border-[#DFBC68]/40 px-1 py-0.5 text-center text-[9px] leading-tight font-semibold text-[#F2DA9A] break-keep">
                        {LAUNCH_PROMO_LABEL}
                      </span>
                      <p className="mt-1.5 text-sm font-extrabold text-[#EDD18B] tabular-nums">
                        {formatPrice(p.priceAmount, p.currency)}
                      </p>
                      {/* 프리미엄 특전 표시 (없는 상품은 자리만 맞춤) */}
                      <p className={`mt-0.5 text-[10px] font-semibold text-[#F2DA9A] ${p.premiumContent ? "" : "invisible"}`}>
                        + 이브 특전
                      </p>
                      {/* 작은 이용권 여러 장보다 싼 금액 (없는 상품은 자리만 맞춤) */}
                      <p className={`mt-0.5 text-[10px] font-semibold text-emerald-300 tabular-nums ${savingsVsSmaller(p, filteredProducts) ? "" : "invisible"}`}>
                        {savingsVsSmaller(p, filteredProducts)?.short ?? "-"}
                      </p>
                      {formatPerMinute(p) && (
                        <p className="mt-2 pt-2 border-t border-white/10 text-[10px] text-[#C9C1B0] tabular-nums">
                          {formatPerMinute(p)}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            {detailProducts.map((product) => (
              <article
                key={product.id}
                className="rounded-[22px] bg-[#121C30]/95 border border-[#F6E8C6]/12 p-4 space-y-3 shadow-lg"
              >
                {/* 실제 서비스 화면 이미지 (상품마다 다른 장면) */}
                <img
                  src={productImageFor(product)}
                  alt={`${product.name} 이용 화면 예시`}
                  className="w-full h-28 object-cover rounded-[16px] border border-white/10"
                  loading="lazy"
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
                          {LAUNCH_PROMO_LABEL}
                        </span>
                      )}
                    </div>
                    <h2 className="font-story text-base font-bold text-[#F7F2E7]">
                      {product.name}
                    </h2>
                    <p className="text-xs text-[#C9C1B0]">{product.subtitle}</p>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-base font-extrabold text-[#EDD18B] tabular-nums">
                      {formatPrice(product.priceAmount, product.currency)}
                    </div>
                    <div className="text-[10px] text-[#C9C1B0]/80">
                      최종 결제금액
                    </div>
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

                <ul className="space-y-1">
                  {product.features.slice(0, 3).map((feat) => (
                    <li
                      key={feat}
                      className="flex items-start gap-1.5 text-[11px] text-[#F7F2E7]/85"
                    >
                      <Check className="w-3.5 h-3.5 text-[#DFBC68] shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>

                <p className="text-[10px] text-[#C9C1B0]/75 leading-relaxed border-t border-white/[0.06] pt-2">
                  {product.termsSummary}
                </p>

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
                    선택하고 진행
                  </button>
                </div>
              </article>
            ))}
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
              <div className="flex justify-between">
                <span className="text-[#C9C1B0]">자동 갱신 여부</span>
                <span className="font-semibold text-[#F7F2E7]">
                  {selectedProduct.billingCycle === "none"
                    ? "자동 갱신 없음 (단건)"
                    : selectedProduct.billingCycle === "yearly"
                    ? "매년 자동 갱신"
                    : "매월 자동 갱신"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#C9C1B0]">산타 편지</span>
                <span className="font-semibold text-[#F7F2E7]">
                  {selectedProduct.grantLetterCount > 0
                    ? [`${selectedProduct.grantLetterCount}통`, formatLetterThemes(selectedProduct)]
                        .filter(Boolean)
                        .join(" · ")
                    : "-"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#C9C1B0]">이브 산타 추적</span>
                <span className="font-semibold text-[#F7F2E7]">
                  {selectedProduct.premiumContent ? "포함" : "-"}
                </span>
              </div>
            </div>

            <div className="text-[11px] text-[#C9C1B0] bg-[#0A1120]/60 rounded-xl p-3 border border-white/5 leading-relaxed">
              <strong className="text-[#EDD18B] block mb-1">해지 및 환불 조건</strong>
              {selectedProduct.termsSummary}
            </div>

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
                    <th className="py-2 pr-2">구분</th>
                    {compareProducts.map((p) => (
                      <th key={p.id} className="py-2 px-2">
                        {Math.floor(p.grantSeconds / 60)}분
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-[#F7F2E7]/85">
                  <tr>
                    <td className="py-2 pr-2 text-[#C9C1B0]">가격</td>
                    {compareProducts.map((p) => (
                      <td key={p.id} className="py-2 px-2 tabular-nums whitespace-nowrap">{formatPrice(p.priceAmount, p.currency)}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 pr-2 text-[#C9C1B0]">분당 가격</td>
                    {compareProducts.map((p) => (
                      <td key={p.id} className="py-2 px-2 tabular-nums whitespace-nowrap">{formatPerMinute(p)?.replace("분당 ", "") ?? "-"}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 pr-2 text-[#C9C1B0]">유효기간</td>
                    {compareProducts.map((p) => (
                      <td key={p.id} className="py-2 px-2">{p.validityDays ? `${p.validityDays}일` : "-"}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 pr-2 text-[#C9C1B0]">작은 이용권 대비</td>
                    {compareProducts.map((p) => (
                      <td key={p.id} className="py-2 px-2 text-emerald-300 whitespace-nowrap">
                        {savingsVsSmaller(p, compareProducts)?.short ?? "-"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 pr-2 text-[#C9C1B0]">산타 편지</td>
                    {compareProducts.map((p) => (
                      <td key={p.id} className="py-2 px-2 tabular-nums">
                        {p.grantLetterCount > 0 ? `${p.grantLetterCount}통` : "-"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 pr-2 text-[#C9C1B0]">프리미엄 편지지</td>
                    {compareProducts.map((p) => (
                      <td key={p.id} className={`py-2 px-2 ${p.letterThemeRank > 0 ? "text-[#EDD18B]" : ""}`}>
                        {p.letterThemeRank >= 2 ? "황금·오로라" : p.letterThemeRank === 1 ? "황금 왁스실" : "-"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 pr-2 text-[#C9C1B0]">이브 산타 추적</td>
                    {compareProducts.map((p) => (
                      <td key={p.id} className={`py-2 px-2 ${p.premiumContent ? "text-[#EDD18B]" : ""}`}>
                        {p.premiumContent ? "포함" : "-"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 pr-2 text-[#C9C1B0]">자동 갱신</td>
                    {compareProducts.map((p) => (
                      <td key={p.id} className="py-2 px-2">없음</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 pr-2 text-[#C9C1B0]">연결 실패 시 차감</td>
                    {compareProducts.map((p) => (
                      <td key={p.id} className="py-2 px-2">없음</td>
                    ))}
                  </tr>
                </tbody>
              </table>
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
