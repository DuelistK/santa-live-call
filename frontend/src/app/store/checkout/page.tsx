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
  Ticket,
} from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { BusinessFooter } from "@/components/BusinessFooter";
import { ParentGateModal } from "@/components/ParentGateModal";
import { useSantaSession } from "@/context/SantaSessionContext";
import { calculateCouponDiscount, getCouponRemainingDays } from "@/lib/coupons";
import { SHOW_SUBSCRIPTIONS } from "@/lib/features";
import { Order, PaymentProviderId, Product, UsageBalance, UserCouponRecord } from "@/types/commerce";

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

interface TossPaymentMethodWidget {
  destroy(): Promise<void> | void;
}

interface TossAgreementStatus {
  agreedRequiredTerms: boolean;
}

interface TossAgreementWidget {
  on(event: "agreementStatusChange", callback: (status: TossAgreementStatus) => void): void;
  getAgreementStatus?(): Promise<TossAgreementStatus> | TossAgreementStatus;
  destroy(): Promise<void> | void;
}

interface TossWidgets {
  setAmount(amount: { currency: string; value: number }): Promise<void>;
  renderPaymentMethods(params: {
    selector: string;
    variantKey?: string;
  }): Promise<TossPaymentMethodWidget>;
  renderAgreement(params: {
    selector: string;
    variantKey?: string;
  }): Promise<TossAgreementWidget>;
  renderPaymentWindow(params: {
    orderName: string;
    variantKey: { paymentMethod: string; agreement: string };
  }): Promise<TossPaymentWindow>;
  requestPayment(params: {
    orderId: string;
    orderName: string;
    successUrl: string;
    failUrl: string;
    customerEmail?: string;
  }): Promise<void>;
}

interface TossPaymentsGlobal {
  (clientKey: string): {
    widgets(params: { customerKey: string }): TossWidgets;
  };
  ANONYMOUS: string;
}

declare global {
  interface Window {
    TossPayments?: TossPaymentsGlobal;
  }
}

const TOSS_SDK_URL = "https://js.tosspayments.com/v2/standard";
let tossSdkPromise: Promise<void> | null = null;

function loadTossSdk(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("브라우저 환경이 아닙니다."));
  if (window.TossPayments) return Promise.resolve();
  if (tossSdkPromise) return tossSdkPromise;
  tossSdkPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${TOSS_SDK_URL}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => {
        tossSdkPromise = null;
        reject(new Error("결제 수단 화면을 불러오지 못했습니다."));
      }, { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = TOSS_SDK_URL;
    script.onload = () => resolve();
    script.onerror = () => {
      tossSdkPromise = null;
      reject(new Error("결제 수단 화면을 불러오지 못했습니다."));
    };
    document.head.appendChild(script);
  });
  return tossSdkPromise;
}

function CheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const productId = searchParams.get("productId") || "";
  const { parentUnlocked, unlockParentGate, refreshCommerceStatus } = useSantaSession();

  const [product, setProduct] = useState<Product | null>(null);
  const [providers, setProviders] = useState<ProviderOption[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<PaymentProviderId>("mock");
  const [mockAllowed, setMockAllowed] = useState(false);
  const [pgClientKey, setPgClientKey] = useState<string | null>(null);
  const [pgCustomerKey, setPgCustomerKey] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [agreedTerms, setAgreedTerms] = useState(false);
  const [agreedAutoRenew, setAgreedAutoRenew] = useState(false);
  const [guardianConfirmed, setGuardianConfirmed] = useState(false);
  const [showGate, setShowGate] = useState(false);
  const [isMember, setIsMember] = useState<boolean | null>(null);
  const [availableCoupons, setAvailableCoupons] = useState<UserCouponRecord[]>([]);
  const [selectedCouponId, setSelectedCouponId] = useState<string | null>(null);

  // 토스 주문서형 결제위젯 상태 (신용·체크카드, 간편결제, 계좌이체 등 수단 직접 선택)
  const [tossWidgetReady, setTossWidgetReady] = useState(false);
  const [tossWidgetError, setTossWidgetError] = useState<string | null>(null);
  const [tossAgreed, setTossAgreed] = useState(true);
  const [widgetRetryKey, setWidgetRetryKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [inlineError, setInlineError] = useState("");
  const tossWidgetsRef = useRef<TossWidgets | null>(null);
  const widgetDestroyRef = useRef<Promise<void> | null>(null);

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
          void refreshCommerceStatus();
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
    setLoadError(null);
    // 첫 방문자의 세션 쿠키가 두 번 만들어지지 않도록 상품 조회 뒤에 로그인 상태를 확인
    fetch("/api/commerce/products", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("products"))))
      .then((data) => {
        const list = (data?.products || []) as Product[];
        // 숨긴 구독 상품을 주소로 직접 열면 다른 상품으로 바꾸지 않고 '찾을 수 없음'으로 처리
        const visible = SHOW_SUBSCRIPTIONS
          ? list
          : list.filter((p) => p.productType !== "subscription");
        const hiddenRequested = list.some((p) => p.id === productId) && !visible.some((p) => p.id === productId);
        const found = hiddenRequested
          ? null
          : productId
          ? visible.find((p) => p.id === productId) || null
          : visible[0] || null;
        setProduct(found);
        const provs = (data?.availableProviders || []) as ProviderOption[];
        setProviders(provs);
        setMockAllowed(Boolean(data?.mockPaymentAllowed));
        setPgClientKey(typeof data?.pgWidgetClientKey === "string" ? data.pgWidgetClientKey : null);
        const firstConfigured = provs.find((p) => p.configured);
        if (firstConfigured) {
          setSelectedProvider(firstConfigured.id);
        } else if (provs[0]) {
          setSelectedProvider(provs[0].id);
        }
      })
      .then(() => fetch("/api/auth/session", { cache: "no-store" }))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        // 약관 동의 기록이 없는 회원(기존 회원 포함)은 결제 전에 약관 확인 화면을 한 번 거친다
        if (data?.isMember && data.termsAgreed === false) {
          const here = `${window.location.pathname}${window.location.search}`;
          router.replace(`/login/terms?next=${encodeURIComponent(here)}`);
          return;
        }
        setIsMember(Boolean(data?.isMember));
        setUserEmail(typeof data?.email === "string" ? data.email : null);
        setPgCustomerKey(typeof data?.pgCustomerKey === "string" ? data.pgCustomerKey : null);
        if (data?.isMember) {
          return fetch("/api/commerce/coupons?available=1", { cache: "no-store" })
            .then((cr) => (cr.ok ? cr.json() : null))
            .then((cdata) => {
              const coupons = Array.isArray(cdata?.coupons)
                ? (cdata.coupons as UserCouponRecord[])
                : [];
              setAvailableCoupons(coupons);
              if (coupons.length > 0) {
                const best = [...coupons].sort(
                  (a, b) =>
                    b.discountPercent - a.discountPercent ||
                    Date.parse(a.expiresAt) - Date.parse(b.expiresAt)
                )[0];
                setSelectedCouponId(best.id);
              } else {
                setSelectedCouponId(null);
              }
            })
            .catch(() => {});
        }
        setAvailableCoupons([]);
        setSelectedCouponId(null);
      })
      .catch(() => {
        setLoadError("주문 정보를 불러오지 못했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.");
        setIsMember(false);
      })
      .finally(() => setLoading(false));
  }, [productId, router, reloadKey]);

  const selectedCoupon =
    availableCoupons.find((c) => c.id === selectedCouponId) || null;
  const pricing = calculateCouponDiscount(
    product?.priceAmount || 0,
    selectedCoupon?.discountPercent || 0
  );
  const finalAmount = pricing.finalAmount;
  const finalAmountRef = useRef<number>(finalAmount);
  useEffect(() => {
    finalAmountRef.current = finalAmount;
  }, [finalAmount]);

  const activeProviderObj = providers.find((p) => p.id === selectedProvider);
  const useEmbeddedTossWidget =
    selectedProvider === "pg" && Boolean(activeProviderObj?.configured) && Boolean(pgClientKey);

  // 토스 주문서형 결제위젯 렌더링: 로그인한 회원이 신용·체크카드, 간편결제, 계좌이체 등을 화면 안에서 바로 고를 수 있게 한다
  useEffect(() => {
    if (loading || stage !== "review" || !product || !useEmbeddedTossWidget || !pgClientKey || isMember !== true) {
      return;
    }

    let cancelled = false;
    let methodWidget: TossPaymentMethodWidget | null = null;
    let agreementWidget: TossAgreementWidget | null = null;

    setTossWidgetReady(false);
    setTossWidgetError(null);
    tossWidgetsRef.current = null;

    const mount = async () => {
      try {
        if (widgetDestroyRef.current) {
          await widgetDestroyRef.current.catch(() => {});
        }
        if (cancelled) return;

        await loadTossSdk();
        if (cancelled || !window.TossPayments) return;

        const widgets = window.TossPayments(pgClientKey).widgets({
          customerKey: pgCustomerKey || window.TossPayments.ANONYMOUS,
        });
        await widgets.setAmount({ currency: product.currency, value: finalAmountRef.current });
        if (cancelled) return;

        const [mWidget, aWidget] = await Promise.all([
          widgets.renderPaymentMethods({
            selector: "#toss-payment-method",
            variantKey: "DEFAULT",
          }),
          widgets.renderAgreement({
            selector: "#toss-agreement",
            variantKey: "AGREEMENT",
          }),
        ]);

        if (cancelled) {
          await Promise.all([
            Promise.resolve(mWidget.destroy?.()).catch(() => {}),
            Promise.resolve(aWidget.destroy?.()).catch(() => {}),
          ]);
          return;
        }

        methodWidget = mWidget;
        agreementWidget = aWidget;
        tossWidgetsRef.current = widgets;

        aWidget.on("agreementStatusChange", (status) => {
          if (!cancelled) {
            setTossAgreed(Boolean(status?.agreedRequiredTerms));
          }
        });
        if (typeof aWidget.getAgreementStatus === "function") {
          const initialStatus = await aWidget.getAgreementStatus();
          if (!cancelled && initialStatus && typeof initialStatus.agreedRequiredTerms === "boolean") {
            setTossAgreed(initialStatus.agreedRequiredTerms);
          }
        } else {
          setTossAgreed(true);
        }

        if (!cancelled) {
          setTossWidgetReady(true);
        }
      } catch (err) {
        if (!cancelled) {
          setTossWidgetError(
            err instanceof Error ? err.message : "결제 수단을 불러오지 못했어요. 다시 시도해 주세요."
          );
        }
      }
    };

    void mount();

    return () => {
      cancelled = true;
      tossWidgetsRef.current = null;
      const m = methodWidget;
      const a = agreementWidget;
      if (m || a) {
        widgetDestroyRef.current = Promise.all([
          Promise.resolve(m?.destroy?.()).catch(() => {}),
          Promise.resolve(a?.destroy?.()).catch(() => {}),
        ]).then(() => {});
      }
    };
  }, [loading, stage, product, useEmbeddedTossWidget, pgClientKey, pgCustomerKey, isMember, widgetRetryKey]);

  // 쿠폰 선택/해제로 최종 결제 금액이 바뀌면 토스 결제위젯 금액도 즉시 동기화한다
  useEffect(() => {
    if (!tossWidgetReady || !tossWidgetsRef.current || !product) return;
    void tossWidgetsRef.current
      .setAmount({ currency: product.currency, value: finalAmount })
      .catch(() => {});
  }, [tossWidgetReady, finalAmount, product]);

  const needsAutoRenewConsent = product ? product.billingCycle !== "none" : false;
  const pgReady = !useEmbeddedTossWidget || (tossWidgetReady && tossAgreed);
  const canSubmit =
    !submitting &&
    Boolean(product) &&
    isMember === true &&
    Boolean(activeProviderObj?.configured) &&
    pgReady &&
    guardianConfirmed &&
    agreedTerms &&
    (!needsAutoRenewConsent || agreedAutoRenew);

  // 결제 버튼이 비활성화돼 있을 때 보호자가 빠뜨린 단계를 바로 알 수 있도록 안내 문구 제공
  const disabledReason = submitting
    ? null
    : isMember === false
    ? "결제하려면 위에서 보호자 로그인을 먼저 진행해 주세요."
    : useEmbeddedTossWidget && !tossWidgetReady
    ? "결제 수단을 불러오고 있어요."
    : useEmbeddedTossWidget && !tossAgreed
    ? "결제 수단 영역의 필수 약관에 동의해 주세요."
    : !guardianConfirmed
    ? "아래 '보호자 인증하기'를 완료해 주세요."
    : !agreedTerms
    ? "상품 정보와 환불 정책 확인·결제 동의에 체크해 주세요."
    : needsAutoRenewConsent && !agreedAutoRenew
    ? "정기 구독 자동 갱신 안내에 체크해 주세요."
    : null;

  const runPaymentFlow = async (
    mockOutcome: "success" | "fail" | "cancel" | "network_disconnect" = "success",
    simulateDuplicate = false
  ) => {
    if (!product || !canSubmit) return;
    setInlineError("");
    setResultMessage("");

    // 주문서형 토스 위젯은 화면에 붙어 있어야 requestPayment를 부를 수 있으므로 stage를 유지한 채 버튼만 잠근다
    const keepWidgetMounted = useEmbeddedTossWidget && Boolean(tossWidgetsRef.current);
    if (keepWidgetMounted) {
      setSubmitting(true);
    } else {
      setStage("processing");
    }

    try {
      // 1. 서버 주문 생성 (가격·쿠폰 할인은 서버 DB 기준으로만 계산)
      const orderRes = await fetch("/api/payments/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: product.id,
          provider: selectedProvider,
          guardianVerified: true,
          couponId: selectedCoupon?.id || undefined,
          idempotencyKey: `chk_${product.id}_${selectedCoupon?.id || "none"}_${Date.now()}`,
        }),
      });
      const orderData = await orderRes.json();
      if (orderData?.code === "TERMS_AGREEMENT_REQUIRED") {
        const here = `${window.location.pathname}${window.location.search}`;
        router.replace(`/login/terms?next=${encodeURIComponent(here)}`);
        return;
      }
      if (!orderRes.ok) {
        if (keepWidgetMounted) {
          setSubmitting(false);
          setInlineError(orderData?.error || "주문 생성에 실패했습니다.");
        } else {
          setStage("failed");
          setResultMessage(orderData?.error || "주문 생성에 실패했습니다.");
        }
        return;
      }

      const createdOrder = orderData.order as Order;
      const providerTxId = orderData.paymentRequest?.providerTxId as string | undefined;

      // 토스 결제: 결제를 마치면 성공/실패 URL로 이 화면에 돌아와 서버 승인을 진행
      if (orderData.paymentRequest?.checkoutAction === "client_sdk") {
        const payload = orderData.paymentRequest.sdkPayload as TossSdkPayload;
        if (keepWidgetMounted && tossWidgetsRef.current) {
          const returnUrl = `${window.location.origin}/store/checkout?productId=${encodeURIComponent(product.id)}`;
          try {
            // 서버가 확정한 최종 할인 금액으로 결제 요청 직전 한 번 더 위젯 금액을 맞춘다
            await tossWidgetsRef.current.setAmount({
              currency: payload.currency,
              value: payload.amount,
            });
            await tossWidgetsRef.current.requestPayment({
              orderId: payload.orderId,
              orderName: payload.orderName,
              successUrl: `${returnUrl}&pg=success`,
              failUrl: `${returnUrl}&pg=fail`,
              customerEmail: userEmail || undefined,
            });
          } catch (err: unknown) {
            setSubmitting(false);
            if ((err as { code?: string })?.code === "USER_CANCEL") return;
            setInlineError(
              err instanceof Error ? err.message : "결제 요청에 실패했습니다. 결제 수단과 약관 동의를 확인해 주세요."
            );
          }
          return;
        }
        await openTossPaymentWindow(payload, product.id);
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
        void refreshCommerceStatus();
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
      if (keepWidgetMounted) {
        setSubmitting(false);
        setInlineError("네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
      } else {
        setStage("failed");
        setResultMessage("네트워크 오류가 발생했습니다. 구매 내역에서 결제 상태를 확인해 주세요.");
      }
    }
  };

  // 토스 결제창에서 성공/실패 URL로 복귀한 경우(stage !== "review")는 상품 재조회 실패에 가리지 않고 결과 화면을 먼저 보여 준다
  if (stage === "review" && loading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#0A1120] text-[#C9C1B0] text-xs">
        주문 정보를 준비하는 중...
      </div>
    );
  }

  if (stage === "review" && loadError) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-[#0A1120] text-[#F7F2E7] p-6 text-center gap-4">
        <p className="text-sm text-red-200">{loadError}</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setReloadKey((k) => k + 1);
            }}
            className="px-5 py-2.5 rounded-full bg-[#DFBC68] text-[#0E1628] text-xs font-bold cursor-pointer"
          >
            다시 불러오기
          </button>
          <button
            type="button"
            onClick={() => router.push("/store")}
            className="px-5 py-2.5 rounded-full bg-[#121C30] border border-white/15 text-[#C9C1B0] text-xs font-semibold cursor-pointer"
          >
            스토어로 돌아가기
          </button>
        </div>
      </div>
    );
  }

  if (stage === "review" && !product) {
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
        {stage === "review" && product && (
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
                  {pricing.discountAmount > 0 && (
                    <div className="text-xs text-[#C9C1B0]/70 line-through tabular-nums">
                      {product.priceAmount.toLocaleString("ko-KR")}원
                    </div>
                  )}
                  <div className="text-lg font-extrabold text-[#EDD18B] tabular-nums">
                    {finalAmount.toLocaleString("ko-KR")}원
                  </div>
                  <div className="text-[10px] text-[#C9C1B0]">
                    {pricing.discountAmount > 0 ? `${pricing.discountPercent}% 쿠폰 적용` : "최종 결제금액"}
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
                {pricing.discountAmount > 0 && selectedCoupon && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-[#C9C1B0]">상품 원가</span>
                      <span className="font-medium text-[#C9C1B0] tabular-nums">
                        {product.priceAmount.toLocaleString("ko-KR")}원
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-emerald-300 truncate">
                        쿠폰 할인 ({selectedCoupon.couponName} · {selectedCoupon.discountPercent}%)
                      </span>
                      <span className="font-bold text-emerald-300 tabular-nums shrink-0">
                        -{pricing.discountAmount.toLocaleString("ko-KR")}원
                      </span>
                    </div>
                  </>
                )}
                {SHOW_SUBSCRIPTIONS && product.billingCycle !== "none" && (
                  <div className="flex justify-between">
                    <span className="text-[#C9C1B0]">결제 주기 / 갱신</span>
                    <span className="font-semibold text-[#F7F2E7]">
                      {product.billingCycle === "yearly" ? "매년 자동 갱신" : "매월 자동 갱신"}
                    </span>
                  </div>
                )}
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
                {SHOW_SUBSCRIPTIONS && product.billingCycle !== "none" && (
                  <div className="flex justify-between">
                    <span className="text-[#C9C1B0]">해지 안내</span>
                    <span className="font-medium text-[#F2DA9A] text-right max-w-[190px]">
                      언제든 다음 결제일 전 해지 가능
                    </span>
                  </div>
                )}
              </div>

              <p className="text-[11px] leading-relaxed text-[#C9C1B0]">
                산타와 실제로 대화한 시간만 초 단위로 차감돼요.
              </p>
            </section>

            {/* 보유 할인 쿠폰 선택 (신규 가입 환영 쿠폰 등) */}
            {isMember === true && availableCoupons.length > 0 && (
              <section className="rounded-[20px] bg-[#121C30]/95 border border-[#DFBC68]/35 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-[#F7F2E7] flex items-center gap-1.5">
                    <Ticket className="w-4 h-4 text-[#DFBC68]" />
                    <span>할인 쿠폰 적용</span>
                  </h2>
                  <span className="text-[11px] font-semibold text-[#EDD18B]">
                    사용 가능 {availableCoupons.length}장
                  </span>
                </div>

                <div className="space-y-2">
                  {availableCoupons.map((cpn) => {
                    const isSelected = selectedCouponId === cpn.id;
                    const preview = calculateCouponDiscount(
                      product.priceAmount,
                      cpn.discountPercent
                    );
                    const daysLeft = getCouponRemainingDays(cpn.expiresAt);
                    const expDateLabel = new Date(cpn.expiresAt).toLocaleDateString("ko-KR", {
                      timeZone: "Asia/Seoul",
                      month: "long",
                      day: "numeric",
                    });
                    return (
                      <button
                        key={cpn.id}
                        type="button"
                        onClick={() => setSelectedCouponId(cpn.id)}
                        className={`w-full p-3 rounded-xl border text-left transition cursor-pointer flex items-center justify-between gap-3 ${
                          isSelected
                            ? "bg-[#DFBC68]/15 border-[#DFBC68]"
                            : "bg-[#0A1120] border-white/10 hover:border-[#DFBC68]/40"
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-[#F7F2E7] truncate">
                              {cpn.couponName}
                            </span>
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#DFBC68]/20 text-[#F2DA9A]">
                              {cpn.discountPercent}% OFF
                            </span>
                          </div>
                          <div className="text-[10.5px] text-[#C9C1B0]">
                            {expDateLabel}까지 사용 가능
                            {daysLeft > 0 ? ` (D-${daysLeft})` : ""}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xs font-bold text-emerald-300 tabular-nums">
                            -{preview.discountAmount.toLocaleString("ko-KR")}원
                          </div>
                          <div className="text-[10px] text-[#C9C1B0]">
                            {isSelected ? "적용 중 ✓" : "선택하기"}
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setSelectedCouponId(null)}
                    className={`w-full py-2 px-3 rounded-xl border text-xs font-medium text-left transition cursor-pointer ${
                      selectedCouponId === null
                        ? "bg-white/10 border-white/30 text-[#F7F2E7]"
                        : "bg-[#0A1120]/60 border-white/10 text-[#C9C1B0] hover:text-[#F7F2E7]"
                    }`}
                  >
                    쿠폰 적용 안 함 ({product.priceAmount.toLocaleString("ko-KR")}원 결제)
                  </button>
                </div>
              </section>
            )}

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

            {/* 결제 수단: PG 연동 시 토스 주문서형 결제위젯으로 신용·체크카드/간편결제/계좌이체 등을 직접 선택 */}
            <section className="rounded-[20px] bg-[#121C30]/95 border border-[#F6E8C6]/10 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-[#F7F2E7]">결제 수단</h2>
                {useEmbeddedTossWidget && activeProviderObj?.isTestOnly && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 font-semibold">
                    테스트 결제 · 실제 과금 없음
                  </span>
                )}
              </div>

              {/* 개발 환경에서 mock과 실제 PG가 함께 활성화된 경우에만 전환 탭 표시 */}
              {providers.length > 1 && (
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0A1120] border border-white/10">
                  {providers.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedProvider(p.id);
                        setInlineError("");
                      }}
                      className={`py-2 px-2 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                        selectedProvider === p.id
                          ? "bg-[#DFBC68] text-[#0E1628]"
                          : "text-[#C9C1B0] hover:text-[#F7F2E7]"
                      }`}
                    >
                      {p.id === "mock" ? "개발 테스트 결제" : "카드 · 간편결제"}
                    </button>
                  ))}
                </div>
              )}

              {useEmbeddedTossWidget ? (
                isMember !== true ? (
                  <p className="text-[11px] leading-relaxed text-[#C9C1B0]">
                    로그인하시면 신용·체크카드, 간편결제, 계좌이체 등 결제 수단을 선택할 수 있어요.
                  </p>
                ) : (
                <div className="space-y-2">
                  {tossWidgetError ? (
                    <div className="rounded-2xl bg-red-500/10 border border-red-400/35 p-4 text-xs text-red-200 space-y-2.5">
                      <p>{tossWidgetError}</p>
                      <button
                        type="button"
                        onClick={() => setWidgetRetryKey((k) => k + 1)}
                        className="px-3.5 py-1.5 rounded-full bg-[#DFBC68] text-[#0E1628] text-[11px] font-bold cursor-pointer"
                      >
                        결제 수단 다시 불러오기
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-white text-slate-900 overflow-hidden border border-[#DFBC68]/20">
                      {!tossWidgetReady && (
                        <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                          <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
                          <span>결제 수단을 불러오는 중...</span>
                        </div>
                      )}
                      <div id="toss-payment-method" />
                      <div
                        id="toss-agreement"
                        className={tossWidgetReady ? "border-t border-slate-100" : undefined}
                      />
                    </div>
                  )}
                </div>
                )
              ) : providers.length > 1 && activeProviderObj ? (
                <div className="p-3 rounded-xl bg-[#0A1120] border border-white/10 text-left">
                  <div className="text-xs font-semibold text-[#F7F2E7]">{activeProviderObj.label}</div>
                  <div className="text-[10px] text-[#C9C1B0] mt-0.5">
                    {activeProviderObj.configured
                      ? activeProviderObj.id === "mock"
                        ? "실제 과금 없음 · 개발/테스트 전용 시뮬레이터"
                        : "신용·체크카드, 간편결제, 계좌이체 등"
                      : "PG/스토어 계약 및 API 키 설정 후 활성화됩니다"}
                  </div>
                </div>
              ) : (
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
                              : "신용·체크카드, 간편결제, 계좌이체 등"
                            : "PG/스토어 계약 및 API 키 설정 후 활성화됩니다"}
                        </div>
                      </div>
                      {!p.configured && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-white/10 text-[#C9C1B0]">
                          연동 대기
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </section>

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
                  위 상품 정보와{" "}
                  <Link href="/legal?tab=refund" className="underline text-[#EDD18B]">
                    환불 정책
                  </Link>
                  을 확인했으며 결제에 동의합니다. (필수)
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
                  이 결제 수단은 아직 준비 중이에요.
                  {mockAllowed ? " 테스트 결제를 선택해 주세요." : ""}
                </span>
              </div>
            ) : (
              <div className="space-y-2.5">
                {inlineError && (
                  <div
                    role="alert"
                    className="rounded-2xl bg-red-500/10 border border-red-400/35 px-4 py-3 text-xs text-red-200 flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{inlineError}</span>
                  </div>
                )}
                {disabledReason && !inlineError && (
                  <p className="text-[11px] text-[#F2DA9A] text-center leading-relaxed">
                    {disabledReason}
                  </p>
                )}
                <button
                  type="button"
                  disabled={!canSubmit}
                  onClick={() => runPaymentFlow("success")}
                  className="w-full py-3.5 rounded-full btn-velvet-crimson disabled:opacity-40 disabled:cursor-not-allowed text-sm font-bold text-[#F7F2E7] transition cursor-pointer inline-flex items-center justify-center gap-2"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {submitting
                      ? "결제창을 여는 중..."
                      : selectedProvider === "mock"
                      ? `${finalAmount.toLocaleString("ko-KR")}원 테스트 결제 승인`
                      : `${finalAmount.toLocaleString("ko-KR")}원 결제하기`}
                  </span>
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
                결제를 확인하고 있어요
              </h2>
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
                  <span className="font-mono text-[#F7F2E7] select-text">{resultOrder.orderNo}</span>
                </div>
                {resultOrder.discountAmount && resultOrder.discountAmount > 0 && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-[#C9C1B0]">상품 원가</span>
                      <span className="text-[#C9C1B0] line-through tabular-nums">
                        {(resultOrder.originalAmount || resultOrder.amount + resultOrder.discountAmount).toLocaleString("ko-KR")}원
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-emerald-300 truncate">
                        쿠폰 할인{resultOrder.couponSnapshot ? ` (${resultOrder.couponSnapshot.couponName} · ${resultOrder.couponSnapshot.discountPercent}%)` : ""}
                      </span>
                      <span className="font-bold text-emerald-300 tabular-nums shrink-0">
                        -{resultOrder.discountAmount.toLocaleString("ko-KR")}원
                      </span>
                    </div>
                  </>
                )}
                <div className="flex justify-between">
                  <span className="text-[#C9C1B0]">최종 결제 금액</span>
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
                구매 내역 확인하기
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
