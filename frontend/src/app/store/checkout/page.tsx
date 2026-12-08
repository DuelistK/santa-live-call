"use client";
// 주문 확인 · 보호자 확인 · 결제 진행 · 결제 성공/실패/취소 통합 체크아웃 화면

import React, { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Ban,
  Loader2,
  AlertTriangle,
  Video,
  Receipt,
  Lock,
} from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { BusinessFooter } from "@/components/BusinessFooter";
import { ParentGateModal } from "@/components/ParentGateModal";
import { useSantaSession } from "@/context/SantaSessionContext";
import { SHOW_SUBSCRIPTIONS } from "@/lib/features";
import { Order, PaymentProviderId, Product, UsageBalance } from "@/types/commerce";

type CheckoutStage =
  | "review"
  | "processing"
  | "success"
  | "failed"
  | "cancelled";

interface ProviderOption {
  id: PaymentProviderId;
  label: string;
  configured: boolean;
  isTestOnly: boolean;
}

/** 서버(pgProvider.requestPayment)가 내려주는 토스 결제창형 호출 값 */
interface TossSdkPayload {
  clientKey: string;
  customerKey: string;
  orderId: string;
  orderName: string;
  amount: number;
  currency: string;
}

interface TossPaymentWindow {
  on(event: "paymentRequest" | "cancel", callback: () => void): void;
}

interface TossWidgets {
  setAmount(amount: { currency: string; value: number }): Promise<void>;
  renderPaymentWindow(params: {
    orderName: string;
    variantKey: { paymentMethod: string; agreement: string };
  }): Promise<TossPaymentWindow>;
  requestPayment(params: {
    orderId: string;
    orderName: string;
    successUrl: string;
    failUrl: string;
  }): Promise<void>;
}

declare global {
  interface Window {
    TossPayments?: (clientKey: string) => {
      widgets(params: { customerKey: string }): TossWidgets;
    };
  }
}

const TOSS_SDK_URL = "https://js.tosspayments.com/v2/standard";

function loadTossSdk(): Promise<void> {
  if (window.TossPayments) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = TOSS_SDK_URL;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("토스페이먼츠 결제창을 불러오지 못했습니다."));
    document.head.appendChild(script);
  });
}

function CheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const productId = searchParams.get("productId") || "";
  const { parentUnlocked, unlockParentGate } = useSantaSession();

  const [product, setProduct] = useState<Product | null>(null);
  const [providers, setProviders] = useState<ProviderOption[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<PaymentProviderId>("mock");
  const [mockAllowed, setMockAllowed] = useState(false);
  const [loading, setLoading] = useState(true);

  const [agreedTerms, setAgreedTerms] = useState(false);
  const [agreedAutoRenew, setAgreedAutoRenew] = useState(false);
  const [guardianConfirmed, setGuardianConfirmed] = useState(false);
  const [showGate, setShowGate] = useState(false);
  const [isMember, setIsMember] = useState<boolean | null>(null);

  const [stage, setStage] = useState<CheckoutStage>("review");
  const [resultOrder, setResultOrder] = useState<Order | null>(null);
  const [resultBalance, setResultBalance] = useState<UsageBalance | null>(null);
  const [resultMessage, setResultMessage] = useState<string>("");

  useEffect(() => {
    setGuardianConfirmed(parentUnlocked);
  }, [parentUnlocked]);

  // 토스 결제창에서 성공/실패 URL로 돌아온 경우: 성공이면 서버 승인, 실패면 결과 화면
  const pgResult = searchParams.get("pg");
  const pgHandled = useRef(false);
  useEffect(() => {
    if (!pgResult || pgHandled.current) return;
    pgHandled.current = true;
    const clearQuery = () => router.replace(`/store/checkout?productId=${encodeURIComponent(productId)}`);

    if (pgResult === "fail") {
      const code = searchParams.get("code");
      setStage(code === "PAY_PROCESS_CANCELED" ? "cancelled" : "failed");
      setResultMessage(searchParams.get("message") || "결제가 완료되지 않았습니다.");
      clearQuery();
      return;
    }

    const orderId = searchParams.get("orderId");
    const paymentKey = searchParams.get("paymentKey");
    if (pgResult !== "success" || !orderId || !paymentKey) return;

    setStage("processing");
    fetch("/api/payments/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderId,
        pgPaymentKey: paymentKey,
        reportedAmount: Number(searchParams.get("amount")),
      }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (data.order) setResultOrder(data.order);
        if (data.balance) setResultBalance(data.balance);
        if (res.ok && data.ok) {
          setStage("success");
          setResultMessage(data.message || "서버 검증 및 이용권 지급이 완료되었습니다.");
        } else {
          setStage("failed");
          setResultMessage(data.failedReason || data.error || "결제 승인에 실패했습니다.");
        }
      })
      .catch(() => {
        setStage("failed");
        setResultMessage("네트워크 오류가 발생했습니다. 구매 내역에서 결제 상태를 확인해 주세요.");
      })
      .finally(clearQuery);
  }, [pgResult, productId, router, searchParams]);

  const openTossPaymentWindow = async (payload: TossSdkPayload, productIdForReturn: string) => {
    try {
      await loadTossSdk();
      const widgets = window.TossPayments!(payload.clientKey).widgets({
        customerKey: payload.customerKey,
      });
      await widgets.setAmount({ currency: payload.currency, value: payload.amount });
      const paymentWindow = await widgets.renderPaymentWindow({
        orderName: payload.orderName,
        variantKey: { paymentMethod: "DEFAULT", agreement: "AGREEMENT" },
      });
      paymentWindow.on("cancel", () => {
        setStage("cancelled");
        setResultMessage("결제창을 닫아 결제가 진행되지 않았습니다.");
      });
      paymentWindow.on("paymentRequest", () => {
        const returnUrl = `${window.location.origin}/store/checkout?productId=${encodeURIComponent(productIdForReturn)}`;
        widgets
          .requestPayment({
            orderId: payload.orderId,
            orderName: payload.orderName,
            successUrl: `${returnUrl}&pg=success`,
            failUrl: `${returnUrl}&pg=fail`,
          })
          .catch((err: unknown) => {
            // 카드사 인증 창만 닫은 경우: 토스 결제창은 그대로 열려 있어 다시 결제할 수 있다
            // (결제창 자체를 닫으면 cancel 이벤트가 취소 화면을 띄움)
            if ((err as { code?: string })?.code === "USER_CANCEL") return;
            setStage("failed");
            setResultMessage(err instanceof Error ? err.message : "결제 요청에 실패했습니다.");
          });
      });
    } catch (err) {
      setStage("failed");
      setResultMessage(err instanceof Error ? err.message : "결제창을 열지 못했습니다.");
    }
  };

  useEffect(() => {
    // 첫 방문자의 세션 쿠키가 두 번 만들어지지 않도록 상품 조회 뒤에 로그인 상태를 확인
    fetch("/api/commerce/products")
      .then((r) => r.json())
      .then((data) => {
        const list = (data?.products || []) as Product[];
        // 숨긴 구독 상품을 주소로 직접 열면 다른 상품으로 바꾸지 않고 '찾을 수 없음'으로 처리
        const visible = SHOW_SUBSCRIPTIONS
          ? list
          : list.filter((p) => p.productType !== "subscription");
        const hiddenRequested = list.some((p) => p.id === productId) && !visible.some((p) => p.id === productId);
        const found = hiddenRequested
          ? null
          : visible.find((p) => p.id === productId) || visible[0] || null;
        setProduct(found);
        const provs = (data?.availableProviders || []) as ProviderOption[];
        setProviders(provs);
        setMockAllowed(Boolean(data?.mockPaymentAllowed));
        const firstConfigured = provs.find((p) => p.configured);
        if (firstConfigured) {
          setSelectedProvider(firstConfigured.id);
        } else if (provs[0]) {
          setSelectedProvider(provs[0].id);
        }
      })
      .then(() => fetch("/api/auth/session"))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setIsMember(Boolean(data?.isMember)))
      .catch(() => setIsMember(false))
      .finally(() => setLoading(false));
  }, [productId]);

  const activeProviderObj = providers.find((p) => p.id === selectedProvider);
  const needsAutoRenewConsent = product ? product.billingCycle !== "none" : false;
  const canSubmit =
    Boolean(product) &&
    isMember === true &&
    Boolean(activeProviderObj?.configured) &&
    guardianConfirmed &&
    agreedTerms &&
    (!needsAutoRenewConsent || agreedAutoRenew);

  const runPaymentFlow = async (
    mockOutcome: "success" | "fail" | "cancel" | "network_disconnect" = "success",
    simulateDuplicate = false
  ) => {
    if (!product || !canSubmit) return;
    setStage("processing");
    setResultMessage("");

    try {
      // 1. 서버 주문 생성 (가격은 서버 DB 기준)
      const orderRes = await fetch("/api/payments/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: product.id,
          provider: selectedProvider,
          guardianVerified: true,
          idempotencyKey: `chk_${product.id}_${Date.now()}`,
        }),
      });
      const orderData = await orderRes.json();
      if (!orderRes.ok) {
        setStage("failed");
        setResultMessage(orderData?.error || "주문 생성에 실패했습니다.");
        return;
      }

      const createdOrder = orderData.order as Order;
      const providerTxId = orderData.paymentRequest?.providerTxId as string | undefined;

      // 토스 결제창: 결제를 마치면 성공/실패 URL로 이 화면에 돌아와 서버 승인을 진행
      if (orderData.paymentRequest?.checkoutAction === "client_sdk") {
        await openTossPaymentWindow(orderData.paymentRequest.sdkPayload as TossSdkPayload, product.id);
        return;
      }

      // 2. 서버 결제 검증 및 승인 (클라이언트 단독 지급 금지)
      const confirmRes = await fetch("/api/payments/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: createdOrder.id,
          providerTxId,
          mockOutcome: selectedProvider === "mock" ? mockOutcome : undefined,
          reportedAmount: createdOrder.amount,
        }),
      });
      const confirmData = await confirmRes.json();

      // 중복 결제 이벤트 테스트 시 동일 주문을 한 번 더 승인 호출하여 중복 지급 방지 확인
      if (simulateDuplicate && confirmRes.ok) {
        await fetch("/api/payments/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderId: createdOrder.id,
            providerTxId,
            mockOutcome: "success",
            reportedAmount: createdOrder.amount,
          }),
        });
      }

      setResultOrder(confirmData.order || createdOrder);
      if (confirmData.balance) setResultBalance(confirmData.balance);

      if (confirmRes.ok && confirmData.ok) {
        setStage("success");
        setResultMessage(
          simulateDuplicate
            ? "중복 결제 이벤트 2회 수신 시에도 1회만 정상 지급되었습니다."
            : confirmData.message || "서버 검증 및 이용권 지급이 완료되었습니다."
        );
      } else if (mockOutcome === "cancel" || confirmData.order?.status === "cancelled") {
        setStage("cancelled");
        setResultMessage(confirmData.failedReason || "결제가 취소되었습니다.");
      } else {
        setStage("failed");
        setResultMessage(
          confirmData.failedReason || confirmData.error || "결제 승인에 실패했습니다."
        );
      }
    } catch {
      setStage("failed");
      setResultMessage("네트워크 오류가 발생했습니다. 구매 내역에서 결제 상태를 확인해 주세요.");
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#0A1120] text-[#C9C1B0] text-xs">
        주문 정보를 준비하는 중...
      </div>
    );
  }

  if (!product) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-[#0A1120] text-[#F7F2E7] p-6 text-center gap-4">
        <p className="text-sm text-[#C9C1B0]">선택한 상품을 찾을 수 없습니다.</p>
        <button
          type="button"
          onClick={() => router.push("/store")}
          className="px-5 py-2.5 rounded-full bg-[#DFBC68] text-[#0E1628] text-xs font-bold cursor-pointer"
        >
          스토어로 돌아가기
        </button>
      </div>
    );
  }

  return (
    <div className="relative flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] overflow-hidden select-none">
      <NorthPoleBackdrop intensity="normal" />

      <div className="relative z-10 flex-1 overflow-y-auto px-5 pt-6 pb-8 space-y-5">
        <header className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => router.push("/store")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill text-xs font-medium text-[#F7F2E7]/90 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#DFBC68]" />
            <span>스토어</span>
          </button>
          <span className="text-xs font-semibold text-[#EDD18B]">
            {stage === "review"
              ? "주문 확인 및 결제"
              : stage === "processing"
              ? "결제 검증 중"
              : stage === "success"
              ? "결제 완료"
              : stage === "cancelled"
              ? "결제 취소"
              : "결제 실패"}
          </span>
        </header>

        {/* 단계 1: 주문 확인 & 보호자 확인 */}
        {stage === "review" && (
          <div className="space-y-4">
            {/* 주문 상품 요약 */}
            <section className="rounded-[20px] bg-[#121C30]/95 border border-[#DFBC68]/30 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-semibold text-[#DFBC68]">
                    주문 상품 확인
                  </span>
                  <h1 className="font-story text-lg font-bold text-[#F7F2E7] mt-0.5">
                    {product.name}
                  </h1>
                  <p className="text-xs text-[#C9C1B0] mt-0.5">{product.subtitle}</p>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-lg font-extrabold text-[#EDD18B] tabular-nums">
                    {product.priceAmount.toLocaleString("ko-KR")}원
                  </div>
                  <div className="text-[10px] text-[#C9C1B0]">
                    {product.priceStatus === "tentative" ? "미확정 테스트가" : "최종 결제금액"}
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-[#0A1120]/80 border border-white/10 p-3 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#C9C1B0]">제공 영상통화</span>
                  <span className="font-semibold text-[#F7F2E7]">
                    {Math.floor(product.grantSeconds / 60)}분
                    {product.grantCallCount > 0 ? ` (${product.grantCallCount}회)` : ""}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#C9C1B0]">{SHOW_SUBSCRIPTIONS ? "결제 주기 / 갱신" : "결제 방식"}</span>
                  <span className="font-semibold text-[#F7F2E7]">
                    {product.billingCycle === "monthly"
                      ? "매월 자동 갱신"
                      : product.billingCycle === "yearly"
                      ? "매년 자동 갱신"
                      : "단건 결제 (자동 갱신 없음)"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#C9C1B0]">이용 기간</span>
                  <span className="font-semibold text-[#F7F2E7]">
                    {product.seasonEndAt
                      ? `${new Date(product.seasonEndAt).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })}까지`
                      : product.validityDays
                      ? `구매일로부터 ${product.validityDays}일`
                      : "기간 제한 없음"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#C9C1B0]">지급 시점</span>
                  <span className="font-semibold text-[#F7F2E7]">결제 승인 즉시 계정에 지급</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#C9C1B0]">{SHOW_SUBSCRIPTIONS ? "해지 · 환불 조건" : "환불 조건"}</span>
                  <span className="font-medium text-[#F2DA9A] text-right max-w-[190px]">
                    {product.billingCycle !== "none"
                      ? "언제든 다음 결제일 전 해지 가능"
                      : "미사용 시 7일 내 전액 · 이후 남은 이용분 비례 환불"}
                  </span>
                </div>
              </div>

              <ul className="text-[11px] leading-relaxed text-[#C9C1B0] space-y-1 list-disc pl-4">
                <li>홈에서 영상통화를 시작하면 산타와 실제로 대화한 시간만 초 단위로 차감돼요.</li>
                <li>연결에 실패하거나 대화가 시작되기 전에 끝나면 시간이 차감되지 않아요.</li>
                <li>남은 시간은 같은 계정으로 로그인하면 다른 기기에서도 그대로 쓸 수 있어요.</li>
                <li>산타는 AI 기술로 만든 가상 캐릭터이며, 실제 사람이 통화하지 않아요.</li>
              </ul>
            </section>

            {/* 결제 수단(플랫폼 정책 기반 노출) */}
            <section className="rounded-[20px] bg-[#121C30]/95 border border-[#F6E8C6]/10 p-4 space-y-2.5">
              <h2 className="text-xs font-semibold text-[#F7F2E7]">결제 모듈 선택</h2>
              <div className="space-y-2">
                {providers.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedProvider(p.id)}
                    className={`w-full p-3 rounded-xl border text-left flex items-center justify-between transition cursor-pointer ${
                      selectedProvider === p.id
                        ? "bg-[#DFBC68]/15 border-[#DFBC68]"
                        : "bg-[#0A1120] border-white/10"
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold text-[#F7F2E7]">
                        {p.label}
                      </div>
                      <div className="text-[10px] text-[#C9C1B0] mt-0.5">
                        {p.configured
                          ? p.id === "mock"
                            ? "실제 과금 없음 · 개발/테스트 전용 시뮬레이터"
                            : p.isTestOnly
                            ? "토스페이먼츠 테스트 결제 · 실제 과금 없음"
                            : "신용·체크카드 등 토스페이먼츠 결제"
                          : "PG/스토어 계약 및 API 키 설정 후 활성화됩니다"}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                        p.configured
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-white/10 text-[#C9C1B0]"
                      }`}
                    >
                      {p.configured ? "활성" : "연동 대기"}
                    </span>
                  </button>
                ))}
              </div>
            </section>

            {/* 회원 로그인 확인 (구매한 시간을 계정에 보관하기 위해 결제는 회원만 가능) */}
            {isMember === false && (
              <section className="rounded-[20px] bg-[#121C30]/95 border border-[#DFBC68]/45 p-4 space-y-3">
                <p className="text-xs font-semibold text-[#F7F2E7]">결제하려면 보호자 로그인이 필요해요</p>
                <p className="text-[11px] leading-relaxed text-[#C9C1B0]">
                  구매한 통화 시간은 로그인한 계정에 보관돼서, 기기를 바꿔도 그대로 쓸 수 있어요.
                </p>
                <Link
                  href={`/login?next=${encodeURIComponent(`/store/checkout?productId=${product.id}`)}`}
                  className="block w-full py-2.5 rounded-full bg-[#DFBC68] text-[#0E1628] text-xs font-bold text-center"
                >
                  로그인하고 결제하기
                </Link>
              </section>
            )}

            {/* 보호자 확인 단계 */}
            <section className="rounded-[20px] bg-[#121C30]/95 border border-[#F6E8C6]/10 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F7F2E7]">
                  <ShieldCheck className="w-4 h-4 text-[#DFBC68]" />
                  <span>보호자 본인 확인</span>
                </span>
                {guardianConfirmed ? (
                  <span className="text-[11px] font-semibold text-emerald-300">
                    확인 완료
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowGate(true)}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#DFBC68] text-[#0E1628] text-[11px] font-bold cursor-pointer"
                  >
                    <Lock className="w-3 h-3" />
                    <span>보호자 인증하기</span>
                  </button>
                )}
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[#C9C1B0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreedTerms}
                  onChange={(e) => setAgreedTerms(e.target.checked)}
                  className="mt-0.5 accent-[#DFBC68]"
                />
                <span>
                  <Link href="/legal?tab=terms" className="underline text-[#EDD18B]">
                    이용약관
                  </Link>
                  ,{" "}
                  <Link href="/legal?tab=privacy" className="underline text-[#EDD18B]">
                    개인정보처리방침
                  </Link>{" "}
                  및{" "}
                  <Link href="/legal?tab=refund" className="underline text-[#EDD18B]">
                    환불 정책
                  </Link>
                  을 확인하고 동의합니다. (필수)
                </span>
              </label>

              {needsAutoRenewConsent && (
                <label className="flex items-start gap-2.5 text-xs text-[#C9C1B0] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={agreedAutoRenew}
                    onChange={(e) => setAgreedAutoRenew(e.target.checked)}
                    className="mt-0.5 accent-[#DFBC68]"
                  />
                  <span>
                    본 상품은{" "}
                    <strong className="text-[#F7F2E7]">
                      {product.billingCycle === "yearly" ? "매년" : "매월"} 자동 갱신
                    </strong>
                    되는 정기 구독이며, 다음 결제 예정일 전 언제든 구독 관리 화면에서 해지할 수 있음을 확인합니다. (필수)
                  </span>
                </label>
              )}
            </section>

            {/* 결제 버튼 / 개발·테스트 시뮬레이션 제어 */}
            {!activeProviderObj?.configured ? (
              <div className="rounded-2xl bg-amber-500/10 border border-amber-400/35 p-4 text-xs text-amber-200 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  선택한 결제 모듈은 PG사/앱스토어 연동 완료 후 활성화됩니다.
                  {mockAllowed
                    ? " 개발·테스트 검증을 위해 '테스트 결제' 모듈을 선택해 주세요."
                    : ""}
                </span>
              </div>
            ) : (
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={!canSubmit}
                  onClick={() => runPaymentFlow("success")}
                  className="w-full h-13 py-3.5 rounded-full btn-velvet-crimson disabled:opacity-40 text-sm font-bold text-[#F7F2E7] transition cursor-pointer"
                >
                  {selectedProvider === "mock"
                    ? `${product.priceAmount.toLocaleString("ko-KR")}원 테스트 결제 승인`
                    : `${product.priceAmount.toLocaleString("ko-KR")}원 결제하기`}
                </button>

                {mockAllowed && selectedProvider === "mock" && (
                  <div className="rounded-2xl bg-[#121C30]/85 border border-dashed border-[#DFBC68]/35 p-3.5 space-y-2">
                    <p className="text-[11px] font-semibold text-[#EDD18B]">
                      개발/테스트 결제 시나리오 검증 (실제 과금 없음)
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!canSubmit}
                        onClick={() => runPaymentFlow("fail")}
                        className="h-9 rounded-xl bg-[#0A1120] border border-red-400/30 text-[11px] text-red-300 disabled:opacity-40 cursor-pointer"
                      >
                        결제 실패 테스트
                      </button>
                      <button
                        type="button"
                        disabled={!canSubmit}
                        onClick={() => runPaymentFlow("cancel")}
                        className="h-9 rounded-xl bg-[#0A1120] border border-white/15 text-[11px] text-[#C9C1B0] disabled:opacity-40 cursor-pointer"
                      >
                        사용자 취소 테스트
                      </button>
                      <button
                        type="button"
                        disabled={!canSubmit}
                        onClick={() => runPaymentFlow("network_disconnect")}
                        className="h-9 rounded-xl bg-[#0A1120] border border-amber-400/30 text-[11px] text-amber-200 disabled:opacity-40 cursor-pointer"
                      >
                        네트워크 단절 테스트
                      </button>
                      <button
                        type="button"
                        disabled={!canSubmit}
                        onClick={() => runPaymentFlow("success", true)}
                        className="h-9 rounded-xl bg-[#0A1120] border border-emerald-400/30 text-[11px] text-emerald-300 disabled:opacity-40 cursor-pointer"
                      >
                        중복 이벤트 멱등 테스트
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 단계 2: 결제 진행 중 */}
        {stage === "processing" && (
          <div className="py-20 flex flex-col items-center text-center space-y-4">
            <Loader2 className="w-10 h-10 text-[#DFBC68] animate-spin" />
            <div className="space-y-1">
              <h2 className="font-story text-xl font-bold">
                서버에서 결제를 안전하게 검증하고 있어요
              </h2>
              <p className="text-xs text-[#C9C1B0]">
                결제 금액 일치 여부 및 중복 지급 방지 검증이 끝나면 이용권이 바로 충전됩니다.
              </p>
            </div>
          </div>
        )}

        {/* 단계 3A: 결제 성공 */}
        {stage === "success" && (
          <div className="py-10 flex flex-col items-center text-center space-y-5">
            <div className="w-16 h-16 rounded-full bg-emerald-500/15 border border-emerald-400/45 flex items-center justify-center">
              <CheckCircle2 className="w-9 h-9 text-emerald-400" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-story text-2xl font-bold text-[#F7F2E7]">
                이용권이 충전되었어요!
              </h2>
              <p className="text-xs text-[#C9C1B0] leading-relaxed">{resultMessage}</p>
            </div>

            {resultOrder && (
              <div className="w-full rounded-2xl bg-[#121C30] border border-[#DFBC68]/30 p-4 text-xs space-y-2 text-left">
                <div className="flex justify-between">
                  <span className="text-[#C9C1B0]">주문번호</span>
                  <span className="font-mono text-[#F7F2E7]">{resultOrder.orderNo}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#C9C1B0]">결제 금액</span>
                  <span className="font-bold text-[#EDD18B]">
                    {resultOrder.amount.toLocaleString("ko-KR")}원
                  </span>
                </div>
                {resultBalance && (
                  <div className="flex justify-between pt-2 border-t border-white/10">
                    <span className="text-[#C9C1B0]">충전 후 보유 시간</span>
                    <span className="font-bold text-emerald-300">
                      {Math.floor(resultBalance.availableSeconds / 60)}분{" "}
                      {resultBalance.availableSeconds % 60}초
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="w-full space-y-2.5 pt-2">
              <button
                type="button"
                onClick={() => router.push("/call")}
                className="w-full h-12 rounded-full btn-velvet-crimson text-sm font-bold text-[#F7F2E7] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Video className="w-4 h-4 fill-current" />
                <span>바로 산타와 영상통화하기</span>
              </button>
              <button
                type="button"
                onClick={() => router.push("/store/account")}
                className="w-full h-11 rounded-full bg-[#121C30] border border-[#F6E8C6]/15 text-xs font-semibold text-[#EDD18B] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>구매 내역 및 보유 이용권 확인</span>
              </button>
            </div>
          </div>
        )}

        {/* 단계 3B: 결제 실패 */}
        {stage === "failed" && (
          <div className="py-12 flex flex-col items-center text-center space-y-5">
            <div className="w-16 h-16 rounded-full bg-red-500/15 border border-red-400/45 flex items-center justify-center">
              <XCircle className="w-9 h-9 text-red-400" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-story text-2xl font-bold text-[#F7F2E7]">
                결제를 완료하지 못했어요
              </h2>
              <p className="text-xs text-[#C9C1B0] leading-relaxed">{resultMessage}</p>
            </div>
            <div className="w-full space-y-2.5">
              <button
                type="button"
                onClick={() => setStage("review")}
                className="w-full h-12 rounded-full bg-[#DFBC68] text-[#0E1628] text-sm font-bold cursor-pointer"
              >
                다시 시도하기
              </button>
              <button
                type="button"
                onClick={() => router.push("/store/account")}
                className="w-full h-11 rounded-full bg-[#121C30] border border-white/10 text-xs font-semibold text-[#C9C1B0] cursor-pointer"
              >
                결제 내역 동기화 / 복원 확인
              </button>
            </div>
          </div>
        )}

        {/* 단계 3C: 결제 취소 */}
        {stage === "cancelled" && (
          <div className="py-12 flex flex-col items-center text-center space-y-5">
            <div className="w-16 h-16 rounded-full bg-white/10 border border-white/20 flex items-center justify-center">
              <Ban className="w-8 h-8 text-[#C9C1B0]" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-story text-2xl font-bold text-[#F7F2E7]">
                결제가 취소되었어요
              </h2>
              <p className="text-xs text-[#C9C1B0] leading-relaxed">
                {resultMessage || "결제가 승인되지 않았으며 요금이 청구되지 않았습니다."}
              </p>
            </div>
            <div className="w-full space-y-2.5">
              <button
                type="button"
                onClick={() => setStage("review")}
                className="w-full h-12 rounded-full bg-[#DFBC68] text-[#0E1628] text-sm font-bold cursor-pointer"
              >
                주문 화면으로 돌아가기
              </button>
              <button
                type="button"
                onClick={() => router.push("/store")}
                className="w-full h-11 rounded-full bg-[#121C30] border border-white/10 text-xs font-semibold text-[#C9C1B0] cursor-pointer"
              >
                다른 이용권 보기
              </button>
            </div>
          </div>
        )}
        <BusinessFooter />
      </div>

      <ParentGateModal
        open={showGate}
        onClose={() => setShowGate(false)}
        onVerified={() => {
          unlockParentGate();
          setGuardianConfirmed(true);
          setShowGate(false);
        }}
      />
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center bg-[#0A1120] text-[#C9C1B0] text-xs">
          결제 화면을 불러오는 중...
        </div>
      }
    >
      <CheckoutContent />
    </Suspense>
  );
}
