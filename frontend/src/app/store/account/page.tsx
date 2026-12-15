"use client";
// 보유 이용권 · 구독 관리 · 구독 해지 · 구매 내역 · 환불 · 구매 복원 및 동기화 화면

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Clock,
  Crown,
  RefreshCw,
  Receipt,
  AlertCircle,
  ExternalLink,
  X,
  Ticket,
} from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { BusinessFooter } from "@/components/BusinessFooter";
import { useSantaSession } from "@/context/SantaSessionContext";
import { getCouponRemainingDays } from "@/lib/coupons";
import { SHOW_SUBSCRIPTIONS } from "@/lib/features";
import { SubscriptionRecord, UserCommerceSummary } from "@/types/commerce";

const ORDER_STATUS_LABEL: Record<string, string> = {
  created: "결제 대기",
  pending: "승인 확인 중",
  paid: "결제 완료",
  failed: "결제 실패",
  cancelled: "결제 취소",
  refunded: "환불 완료",
};

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  return iso.slice(0, 10);
}

const LEDGER_REASON_LABELS: Record<string, string> = {
  purchase_grant: "이용권 충전",
  subscription_renewal: "구독 이용권 갱신 지급",
  subscription_grant: "구독 이용권 지급",
  welcome_grant: "첫 로그인 체험 시간",
  call_deduction: "영상통화 사용",
  call_deduct: "영상통화 사용",
  refund_revoke: "환불로 이용권 회수",
  expiry_revoke: "유효기간 만료",
  expire_revoke: "유효기간 만료",
  admin_adjust: "이용권 조정",
};

function formatDeltaSeconds(delta: number): string {
  const sign = delta >= 0 ? "+" : "-";
  const abs = Math.abs(delta);
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  if (m > 0 && s > 0) return `${sign}${m}분 ${s}초`;
  if (m > 0) return `${sign}${m}분`;
  return `${sign}${s}초`;
}

export default function StoreAccountPage() {
  const router = useRouter();
  const { refreshCommerceStatus } = useSantaSession();
  const [summary, setSummary] = useState<UserCommerceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [cancelTargetSub, setCancelTargetSub] = useState<SubscriptionRecord | null>(
    null
  );
  const [cancelReason, setCancelReason] = useState("당분간 이용 계획이 없어서");
  const [refundTarget, setRefundTarget] = useState<{
    orderId: string;
    orderNo: string;
    productName: string;
    orderAmount: number;
    refundAmount: number;
    unusedRatio: number;
    lateFeeApplied: boolean;
  } | null>(null);
  const [refundReason, setRefundReason] = useState("이용 계획이 변경되었어요");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [authState, setAuthState] = useState<{ isMember: boolean; email: string | null } | null>(
    null
  );
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const loadSummary = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch("/api/commerce/me", { cache: "no-store" });
      if (res.ok) {
        setSummary((await res.json()) as UserCommerceSummary);
      } else {
        setLoadError("이용권 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
      }
      // 첫 방문자의 세션 쿠키가 두 번 만들어지지 않도록 이용권 조회 뒤에 로그인 상태를 확인
      const authRes = await fetch("/api/auth/session", { cache: "no-store" });
      if (authRes.ok) {
        setAuthState(await authRes.json());
      }
    } catch {
      setLoadError("네트워크 연결을 확인한 뒤 다시 시도해 주세요.");
    } finally {
      setLoading(false);
    }
  }, []);

  const handleLogout = async () => {
    if (busyMsg) return;
    setBusyMsg("로그아웃 중...");
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) {
        showToast("로그아웃하지 못했어요. 잠시 후 다시 시도해 주세요.");
        return;
      }
      setSummary(null);
      setAuthState(null);
      setLoading(true);
      await loadSummary();
      void refreshCommerceStatus();
      showToast("로그아웃했어요.");
    } catch {
      showToast("네트워크 오류로 로그아웃하지 못했어요.");
    } finally {
      setBusyMsg(null);
    }
  };

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const handleRestore = async () => {
    if (busyMsg) return;
    setBusyMsg("구매 내역을 다시 불러오는 중...");
    try {
      const res = await fetch("/api/payments/restore", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast(data?.error || "구매 내역을 불러오지 못했어요.");
        return;
      }
      showToast(data?.message || "구매 내역을 다시 불러왔어요.");
      await loadSummary();
    } catch {
      showToast("네트워크 오류로 구매 내역을 불러오지 못했어요.");
    } finally {
      setBusyMsg(null);
    }
  };

  const handleSubAction = async (
    subId: string,
    action: "cancel" | "renew" | "fail_renewal" | "expire",
    reason?: string
  ) => {
    if (busyMsg) return;
    setBusyMsg("구독 상태 업데이트 중...");
    try {
      const res = await fetch(`/api/payments/subscriptions/${subId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason }),
      });
      const data = await res.json().catch(() => null);
      if (data?.managementUrl) {
        showToast(data.message || "플랫폼 구독 관리 페이지에서 해지해 주세요.");
      } else if (!res.ok) {
        showToast(data?.error || "구독 상태를 변경하지 못했어요.");
      } else {
        showToast(data?.message || "구독 상태를 반영했습니다.");
      }
      setCancelTargetSub(null);
      await loadSummary();
    } catch {
      showToast("네트워크 오류로 구독 상태를 변경하지 못했어요.");
    } finally {
      setBusyMsg(null);
    }
  };

  const handleOpenRefundModal = async (ord: {
    id: string;
    orderNo: string;
    productName: string;
    amount: number;
  }) => {
    if (busyMsg) return;
    setBusyMsg("환불 가능 금액을 확인하는 중...");
    try {
      const preview = await fetch(`/api/payments/refund?orderId=${encodeURIComponent(ord.id)}`, {
        cache: "no-store",
      })
        .then((r) => r.json())
        .catch(() => null);
      if (!preview || typeof preview.refundAmount !== "number") {
        showToast(preview?.error || "환불 예정 금액을 확인하지 못했습니다.");
        return;
      }
      if (preview.refundAmount <= 0) {
        showToast("남은 이용분이 없어 환불을 신청할 수 없어요.");
        return;
      }
      setRefundReason("이용 계획이 변경되었어요");
      setRefundTarget({
        orderId: ord.id,
        orderNo: ord.orderNo,
        productName: ord.productName,
        orderAmount: ord.amount,
        refundAmount: preview.refundAmount,
        unusedRatio: Number(preview.unusedRatio || 0),
        lateFeeApplied: Boolean(preview.lateFeeApplied),
      });
    } finally {
      setBusyMsg(null);
    }
  };

  const handleSubmitRefundRequest = async () => {
    if (!refundTarget || busyMsg) return;
    const reasonText = refundReason.trim() || "보호자 환불 요청";
    setBusyMsg("환불 신청을 접수하는 중...");
    try {
      const res = await fetch("/api/payments/refund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: refundTarget.orderId, reason: reasonText }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        showToast(
          data.message || "환불 신청이 접수되었어요. 관리자 확인 후 순차 처리해 드립니다."
        );
        setRefundTarget(null);
      } else {
        showToast(data?.error || "환불 신청을 접수하지 못했어요.");
      }
      await loadSummary();
      void refreshCommerceStatus();
    } catch {
      showToast("네트워크 오류로 환불 신청을 접수하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setBusyMsg(null);
    }
  };

  return (
    <div className="relative flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] overflow-hidden select-none">
      <NorthPoleBackdrop intensity="normal" />

      <div className="relative z-10 flex-1 overflow-y-auto px-5 pt-6 pb-8 space-y-5">
        <header className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => router.push("/my")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill text-xs font-medium text-[#F7F2E7]/90 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#DFBC68]" />
            <span>마이로</span>
          </button>

          <Link
            href="/store"
            className="px-3.5 py-1.5 rounded-full bg-[#DFBC68] text-[#0E1628] text-xs font-bold"
          >
            이용권 충전
          </Link>
        </header>

        <section className="space-y-1">
          <h1 className="font-story text-2xl font-bold text-[#F7F2E7]">
            {SHOW_SUBSCRIPTIONS ? "보유 이용권 · 구독 관리" : "보유 이용권 · 구매 내역"}
          </h1>
        </section>

        {authState && (
          <section className="rounded-[20px] bg-[#121C30]/95 border border-[#F6E8C6]/10 px-4 py-3 flex items-center justify-between gap-3">
            <p className="text-xs text-[#C9C1B0] min-w-0">
              {authState.isMember ? (
                <>
                  <span className="block text-[10px] font-semibold text-[#DFBC68]">로그인 계정</span>
                  <span className="block truncate text-[#F7F2E7]">{authState.email || "회원"}</span>
                </>
              ) : (
                "로그인하지 않았어요. 구매하려면 보호자 로그인이 필요해요."
              )}
            </p>
            {authState.isMember ? (
              <button
                type="button"
                onClick={handleLogout}
                className="shrink-0 px-3 py-1.5 rounded-full glass-pill text-[11px] font-semibold text-[#F7F2E7]/90 cursor-pointer"
              >
                로그아웃
              </button>
            ) : (
              <Link
                href="/login?next=%2Fstore%2Faccount"
                className="shrink-0 px-3 py-1.5 rounded-full bg-[#DFBC68] text-[#0E1628] text-[11px] font-bold"
              >
                로그인
              </Link>
            )}
          </section>
        )}

        {toast && (
          <div className="rounded-2xl bg-[#DFBC68]/20 border border-[#DFBC68]/50 px-4 py-3 text-xs text-[#F7F2E7]">
            {toast}
          </div>
        )}

        {busyMsg && (
          <div className="rounded-2xl bg-[#121C30] border border-white/10 px-4 py-2.5 text-xs text-[#EDD18B]">
            {busyMsg}
          </div>
        )}

        {loading ? (
          <div className="h-40 rounded-2xl bg-[#121C30]/60 animate-pulse" />
        ) : loadError || !summary ? (
          <section className="rounded-[22px] bg-[#121C30]/95 border border-red-400/30 p-5 text-center space-y-3">
            <p className="text-xs text-red-200">
              {loadError || "이용권 정보를 불러오지 못했어요."}
            </p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void loadSummary();
              }}
              className="px-4 py-2 rounded-full bg-[#DFBC68] text-[#0E1628] text-xs font-bold cursor-pointer"
            >
              다시 불러오기
            </button>
          </section>
        ) : (
          <>
            {/* 1. 보유 이용권 요약 + 구매 복원/동기화 */}
            <section className="rounded-[22px] bg-[#121C30]/95 border border-[#DFBC68]/30 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#EDD18B]">
                  <Clock className="w-4 h-4 text-[#DFBC68]" />
                  <span>보유 영상통화 시간</span>
                </span>
                {summary.balance.hasPremiumContent && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#DFBC68]/20 text-[10px] font-bold text-[#EDD18B]">
                    <Crown className="w-3 h-3" />
                    <span>프리미엄 활성</span>
                  </span>
                )}
              </div>

              <div className="text-2xl font-extrabold text-[#F7F2E7] tabular-nums">
                {Math.floor(summary.balance.availableSeconds / 60)}분{" "}
                {summary.balance.availableSeconds % 60}초
                {summary.balance.availableCalls > 0 && (
                  <span className="text-sm font-semibold text-[#EDD18B] ml-2">
                    ({summary.balance.availableCalls}회)
                  </span>
                )}
              </div>

              {summary.balance.activeSeasonPassUntil && (
                <p className="text-[11px] text-[#F2DA9A]">
                  크리스마스 시즌 패스 유효기간: ~
                  {formatDate(summary.balance.activeSeasonPassUntil)}
                </p>
              )}

              {authState?.isMember && (
                <button
                  type="button"
                  disabled={Boolean(busyMsg)}
                  onClick={handleRestore}
                  className="w-full h-10 rounded-xl bg-[#0A1120] hover:bg-[#17233B] border border-[#F6E8C6]/15 text-xs font-semibold text-[#EDD18B] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>구매 내역 다시 불러오기</span>
                </button>
              )}
            </section>

            {/* 1-b. 보유 할인 쿠폰 */}
            {(summary.coupons || []).length > 0 && (
              <section className="rounded-[22px] bg-[#121C30]/95 border border-[#DFBC68]/25 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-bold text-[#F7F2E7] flex items-center gap-1.5">
                    <Ticket className="w-4 h-4 text-[#DFBC68]" />
                    <span>보유 할인 쿠폰</span>
                  </h2>
                  <Link
                    href="/store"
                    className="text-[11px] font-semibold text-[#EDD18B] hover:underline"
                  >
                    이용권에 적용하기
                  </Link>
                </div>

                <div className="space-y-2">
                  {(summary.coupons || []).map((cpn) => {
                    const isAvail = cpn.status === "available";
                    const daysLeft = getCouponRemainingDays(cpn.expiresAt);
                    return (
                      <div
                        key={cpn.id}
                        className={`rounded-xl border p-3 flex items-center justify-between gap-2 text-xs ${
                          isAvail
                            ? "bg-[#0A1120] border-[#DFBC68]/35"
                            : "bg-[#0A1120]/60 border-white/10 opacity-70"
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-[#F2DA9A] tabular-nums shrink-0">
                              {cpn.discountPercent}% OFF
                            </span>
                            <span className="font-semibold text-[#F7F2E7] truncate">
                              {cpn.couponName}
                            </span>
                          </div>
                          <div className="text-[10.5px] text-[#C9C1B0]">
                            만료 {formatDate(cpn.expiresAt)}
                            {isAvail && daysLeft > 0 ? ` (D-${daysLeft})` : ""}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap shrink-0 ${
                            isAvail
                              ? "bg-emerald-500/20 text-emerald-300"
                              : cpn.status === "used"
                              ? "bg-sky-500/20 text-sky-300"
                              : "bg-white/10 text-[#C9C1B0]"
                          }`}
                        >
                          {isAvail ? "사용 가능" : cpn.status === "used" ? "사용 완료" : "만료"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 2. 구독 관리 (SHOW_SUBSCRIPTIONS가 false면 숨김) */}
            {SHOW_SUBSCRIPTIONS && (
            <section className="rounded-[22px] bg-[#121C30]/95 border border-[#F6E8C6]/10 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold text-[#F7F2E7] flex items-center gap-1.5">
                  <Crown className="w-4 h-4 text-[#DFBC68]" />
                  <span>정기 구독 관리</span>
                </h2>
                <Link
                  href="/store?tab=subscription"
                  className="text-[11px] text-[#DFBC68] hover:underline"
                >
                  구독 상품 보기
                </Link>
              </div>

              {summary.subscriptions.length === 0 ? (
                <p className="text-xs text-[#C9C1B0] py-2">
                  현재 등록된 정기 구독이 없습니다.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {summary.subscriptions.map((sub) => (
                    <div
                      key={sub.id}
                      className="rounded-xl bg-[#0A1120] border border-white/10 p-3.5 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#F7F2E7]">
                          {sub.productName || "북극 패밀리 구독"}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            sub.status === "active"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : sub.status === "cancel_at_period_end"
                              ? "bg-amber-500/20 text-amber-200"
                              : sub.status === "past_due"
                              ? "bg-red-500/20 text-red-300"
                              : "bg-white/10 text-[#C9C1B0]"
                          }`}
                        >
                          {sub.status === "active"
                            ? "구독 중"
                            : sub.status === "cancel_at_period_end"
                            ? "해지 예약 (만료일까지 이용)"
                            : sub.status === "past_due"
                            ? "결제 실패 (재결제 필요)"
                            : sub.status === "expired"
                            ? "만료됨"
                            : "해지됨"}
                        </span>
                      </div>

                      <div className="text-[11px] text-[#C9C1B0] space-y-0.5">
                        <div>
                          결제 주기: {sub.billingCycle === "yearly" ? "연간" : "월간"} · 자동 갱신:{" "}
                          {sub.autoRenew ? "켜짐" : "꺼짐"}
                        </div>
                        <div>이용 기간: ~{formatDate(sub.currentPeriodEnd)}</div>
                        {sub.nextBillingAt && (
                          <div>다음 결제 예정일: {formatDate(sub.nextBillingAt)}</div>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {(sub.status === "active" || sub.status === "past_due") && (
                          <button
                            type="button"
                            onClick={() => setCancelTargetSub(sub)}
                            className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-red-500/20 border border-white/10 text-[11px] text-[#F7F2E7] cursor-pointer"
                          >
                            구독 해지
                          </button>
                        )}
                        {(sub.provider === "apple_iap" ||
                          sub.provider === "google_play") && (
                          <a
                            href={
                              sub.provider === "apple_iap"
                                ? "https://apps.apple.com/account/subscriptions"
                                : "https://play.google.com/store/account/subscriptions"
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/[0.06] text-[11px] text-[#EDD18B]"
                          >
                            <span>스토어 구독 관리</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {summary.mockPaymentAllowed && sub.isTest && sub.status !== "expired" && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleSubAction(sub.id, "renew")}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-[10px] text-emerald-300 cursor-pointer"
                            >
                              [테스트] 갱신
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSubAction(sub.id, "fail_renewal")}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/30 text-[10px] text-amber-200 cursor-pointer"
                            >
                              [테스트] 결제실패
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSubAction(sub.id, "expire")}
                              className="px-2.5 py-1.5 rounded-lg bg-red-500/15 border border-red-400/30 text-[10px] text-red-300 cursor-pointer"
                            >
                              [테스트] 만료
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
            )}

            {/* 3. 구매 내역 및 환불 */}
            <section className="rounded-[22px] bg-[#121C30]/95 border border-[#F6E8C6]/10 p-4 space-y-3">
              <h2 className="text-xs font-bold text-[#F7F2E7] flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-[#DFBC68]" />
                <span>구매 내역</span>
              </h2>

              {summary.orders.length === 0 ? (
                <p className="text-xs text-[#C9C1B0] py-2">구매 내역이 없습니다.</p>
              ) : (
                <div className="space-y-2">
                  {summary.orders.map((ord) => {
                    const orderRefund = (summary.refunds || []).find((r) => r.orderId === ord.id);
                    const isPendingRefund = orderRefund?.status === "requested";
                    const isRejectedRefund = orderRefund?.status === "rejected";
                    return (
                    <div
                      key={ord.id}
                      className="rounded-xl bg-[#0A1120] border border-white/10 p-3 space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#F7F2E7] truncate">
                          {ord.productSnapshot?.name || ord.productId}
                        </span>
                        <span className="text-[11px] font-bold text-[#EDD18B] shrink-0 tabular-nums">
                          {ord.amount.toLocaleString("ko-KR")}원
                        </span>
                      </div>
                      {ord.discountAmount && ord.discountAmount > 0 ? (
                        <div className="text-[10px] text-emerald-300">
                          쿠폰 할인 -{ord.discountAmount.toLocaleString("ko-KR")}원
                          {ord.couponSnapshot
                            ? ` (${ord.couponSnapshot.couponName} · ${ord.couponSnapshot.discountPercent}%)`
                            : ""}
                        </div>
                      ) : null}
                      <div className="flex items-center justify-between text-[10px] text-[#C9C1B0]">
                        <span>
                          {ord.orderNo} · {formatDate(ord.createdAt)}
                          {ord.isTest ? " · 테스트" : ""}
                        </span>
                        <span className="font-semibold text-[#F2DA9A]">
                          {isPendingRefund
                            ? "환불 검토 중"
                            : ORDER_STATUS_LABEL[ord.status] || ord.status}
                        </span>
                      </div>
                      {isPendingRefund && (
                        <div className="pt-1 flex items-center justify-between text-[10.5px] text-amber-200/90">
                          <span>환불 신청 접수 완료 · 담당자 확인 후 처리돼요</span>
                        </div>
                      )}
                      {isRejectedRefund && orderRefund && (
                        <div className="pt-1 text-[10.5px] text-rose-300/90">
                          환불 반려: {orderRefund.reason}
                        </div>
                      )}
                      {ord.status === "paid" &&
                        !isPendingRefund &&
                        (summary.mockPaymentAllowed || !ord.isTest) && (
                          <div className="pt-1 flex justify-end">
                            <button
                              type="button"
                              disabled={Boolean(busyMsg)}
                              onClick={() =>
                                handleOpenRefundModal({
                                  id: ord.id,
                                  orderNo: ord.orderNo,
                                  productName: ord.productSnapshot?.name || ord.productId,
                                  amount: ord.amount,
                                })
                              }
                              className="text-[10px] text-[#C9C1B0]/65 hover:text-[#F7F2E7] underline underline-offset-2 cursor-pointer disabled:opacity-40"
                            >
                              환불 신청
                            </button>
                          </div>
                        )}
                    </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 4. 최근 충전·차감 원장 */}
            <section className="rounded-[22px] bg-[#121C30]/95 border border-[#F6E8C6]/10 p-4 space-y-2.5">
              <h2 className="text-xs font-bold text-[#F7F2E7]">
                통화 시간 사용 내역
              </h2>
              {summary.ledger.length === 0 ? (
                <p className="text-xs text-[#C9C1B0]">기록이 없습니다.</p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {summary.ledger.map((row) => (
                    <div
                      key={row.id}
                      className="flex items-center justify-between gap-2 py-2 px-3 rounded-xl bg-[#0A1120] border border-white/[0.06] text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="text-[#F7F2E7] truncate">
                          {row.note || LEDGER_REASON_LABELS[row.reason] || row.reason}
                        </div>
                        <div className="text-[10px] text-[#C9C1B0]/70">
                          {formatDate(row.createdAt)} · 잔액{" "}
                          {Math.floor(row.balanceAfterSeconds / 60)}분{" "}
                          {row.balanceAfterSeconds % 60}초
                        </div>
                      </div>
                      <span
                        className={`font-mono font-bold shrink-0 ${
                          row.deltaSeconds >= 0 ? "text-emerald-300" : "text-rose-300"
                        }`}
                      >
                        {formatDeltaSeconds(row.deltaSeconds)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
        <BusinessFooter />
      </div>

      {/* 환불 신청 접수 모달 (즉시 자동 환불이 아닌 관리자 검토 후 처리) */}
      {refundTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm px-5"
          onClick={() => setRefundTarget(null)}
        >
          <div
            className="w-full max-w-[360px] rounded-[24px] bg-[#121C30] border border-[#DFBC68]/35 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-story text-lg font-bold text-[#F7F2E7]">
                환불 신청 접수
              </h3>
              <button
                type="button"
                aria-label="닫기"
                onClick={() => setRefundTarget(null)}
                className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-[#C9C1B0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[#0A1120] border border-white/10 p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#C9C1B0]">상품명</span>
                <span className="font-semibold text-[#F7F2E7] truncate">
                  {refundTarget.productName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#C9C1B0]">예상 환불액</span>
                <span className="font-bold text-[#EDD18B]">
                  {refundTarget.refundAmount.toLocaleString("ko-KR")}원
                  <span className="text-[10px] font-normal text-[#C9C1B0] ml-1">
                    (잔여 {Math.round(refundTarget.unusedRatio * 100)}%)
                  </span>
                </span>
              </div>
              {refundTarget.lateFeeApplied && (
                <p className="text-[10.5px] text-amber-200/90 pt-1">
                  결제 후 7일이 경과되어 위약금 10%가 공제된 금액이에요.
                </p>
              )}
            </div>

            <div className="rounded-xl bg-[#0A1120] border border-[#DFBC68]/25 p-3 text-[11px] text-[#C9C1B0] flex items-start gap-2 leading-relaxed">
              <AlertCircle className="w-4 h-4 text-[#DFBC68] shrink-0 mt-0.5" />
              <span>
                환불 신청이 접수되면 담당자가 이용 내역을 확인한 뒤{" "}
                <strong className="text-[#F7F2E7]">영업일 1~3일 이내</strong> 결제 수단으로
                환불 처리해 드려요. 승인 시 남은 통화 시간·편지·혜택은 회수됩니다.
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#C9C1B0]">
                환불 사유
              </label>
              <div className="flex flex-wrap gap-1.5 pb-1">
                {["이용 계획이 변경되었어요", "실수로 중복 결제했어요", "결제 수단을 변경하고 싶어요"].map(
                  (preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRefundReason(preset)}
                      className={`px-2.5 py-1 rounded-full text-[10.5px] border transition cursor-pointer ${
                        refundReason === preset
                          ? "bg-[#DFBC68]/20 border-[#DFBC68] text-[#EDD18B]"
                          : "bg-[#0A1120] border-white/10 text-[#C9C1B0]"
                      }`}
                    >
                      {preset}
                    </button>
                  )
                )}
              </div>
              <input
                type="text"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value.slice(0, 150))}
                placeholder="환불 사유를 입력해 주세요"
                className="w-full h-10 px-3 rounded-xl bg-[#0A1120] border border-white/15 text-xs text-[#F7F2E7]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="h-10 rounded-full bg-white/[0.06] text-xs font-semibold text-[#C9C1B0] cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                disabled={Boolean(busyMsg)}
                onClick={handleSubmitRefundRequest}
                className="h-10 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-xs font-bold text-[#0E1628] cursor-pointer disabled:opacity-50"
              >
                환불 신청 접수
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 구독 해지 확인 모달 */}
      {cancelTargetSub && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm px-5"
          onClick={() => setCancelTargetSub(null)}
        >
          <div
            className="w-full max-w-[350px] rounded-[24px] bg-[#121C30] border border-[#F6E8C6]/15 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-story text-lg font-bold text-[#F7F2E7]">
                구독 해지 확인
              </h3>
              <button
                type="button"
                aria-label="닫기"
                onClick={() => setCancelTargetSub(null)}
                className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-[#C9C1B0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[#0A1120] border border-amber-400/25 p-3 text-xs text-[#C9C1B0] flex items-start gap-2 leading-relaxed">
              <AlertCircle className="w-4 h-4 text-[#DFBC68] shrink-0 mt-0.5" />
              <span>
                자동 갱신만 해지되며, 현재 결제 기간 만료일(
                <strong className="text-[#F7F2E7]">
                  {formatDate(cancelTargetSub.currentPeriodEnd)}
                </strong>
                )까지는 남은 통화 시간과 프리미엄 혜택을 계속 이용할 수 있습니다.
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#C9C1B0]">
                해지 사유 (선택)
              </label>
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#0A1120] border border-white/15 text-xs text-[#F7F2E7]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCancelTargetSub(null)}
                className="h-10 rounded-full bg-white/[0.06] text-xs font-semibold text-[#C9C1B0] cursor-pointer"
              >
                유지하기
              </button>
              <button
                type="button"
                onClick={() =>
                  handleSubAction(cancelTargetSub.id, "cancel", cancelReason)
                }
                className="h-10 rounded-full bg-[#9E1B20] hover:bg-[#B22026] text-xs font-bold text-[#F7F2E7] cursor-pointer"
              >
                해지 확정
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
