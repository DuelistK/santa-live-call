"use client";
// 보호된 관리자 콘솔: 상품/가격/판매상태 관리, 사용자 이용권, 구독, 결제/환불, 통화 원가 추적, 감사 로그

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ShieldCheck,
  Lock,
  Plus,
  RefreshCw,
  LogOut,
  Check,
  X,
} from "lucide-react";
import {
  AdminAuditLog,
  CallSessionRecord,
  Order,
  Product,
  ProductType,
  RefundRecord,
  SubscriptionRecord,
} from "@/types/commerce";

interface AdminOverviewData {
  filter: "all" | "live" | "test";
  mockPaymentAllowed: boolean;
  liveCalls: { active: number; max: number | null };
  funnel: Array<{
    key: string;
    label: string;
    today: number;
    yesterday: number;
    last7: number;
    last14: number;
  }>;
  metrics: {
    totalUsers: number;
    activeSubscriptions: number;
    totalRevenueKrw: number;
    totalRefundedKrw: number;
    totalCallSeconds: number;
    totalApiCostKrw: number;
  };
  products: Product[];
  users: Array<{
    id: string;
    email: string | null;
    isMember: boolean;
    displayName: string;
    platform: string;
    country: string;
    availableSeconds: number;
    availableCalls: number;
    availableLetters: number;
    letterThemeRank: number;
    hasPremiumContent: boolean;
    createdAt: string;
  }>;
  orders: Order[];
  refunds: RefundRecord[];
  subscriptions: SubscriptionRecord[];
  callSessions: CallSessionRecord[];
  auditLogs: AdminAuditLog[];
}

type AdminSection = "products" | "orders" | "users" | "calls" | "funnel" | "audit";

export default function AdminPage() {
  const router = useRouter();
  const [authenticated, setAuthenticated] = useState(false);
  const [devHint, setDevHint] = useState(false);
  const [accessKey, setAccessKey] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);

  const [dataFilter, setDataFilter] = useState<"all" | "live" | "test">("all");
  const [section, setSection] = useState<AdminSection>("products");
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // 상품 편집 모달 상태
  const [editing, setEditing] = useState<{
    id?: string;
    code: string;
    name: string;
    subtitle: string;
    productType: ProductType;
    priceAmount: number;
    priceStatus: "tentative" | "confirmed";
    grantSeconds: number;
    grantCallCount: number;
    validityDays: string;
    billingCycle: "none" | "monthly" | "yearly";
    seasonEndAt: string;
    premiumContent: boolean;
    termsSummary: string;
    isActive: boolean;
  } | null>(null);

  const [refundBusyId, setRefundBusyId] = useState<string | null>(null);
  const [refundNotes, setRefundNotes] = useState<Record<string, string>>({});

  // 체험단·CS 수동 이용권 지급 폼 상태
  const [grantLookup, setGrantLookup] = useState("");
  const [grantPreset, setGrantPreset] = useState<"5m" | "10m" | "30m" | "custom">("10m");
  const [grantMinutes, setGrantMinutes] = useState("10");
  const [grantLetters, setGrantLetters] = useState("2");
  const [grantPremium, setGrantPremium] = useState(true);
  const [grantRank, setGrantRank] = useState(1);
  const [grantReason, setGrantReason] = useState("맘카페 체험단 지급");
  const [grantBusy, setGrantBusy] = useState(false);
  const [userSearch, setUserSearch] = useState("");

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const loadOverview = useCallback(async (filter: "all" | "live" | "test") => {
    const res = await fetch(`/api/admin/overview?filter=${filter}`);
    if (res.status === 401) {
      setAuthenticated(false);
      return;
    }
    if (res.ok) {
      setOverview((await res.json()) as AdminOverviewData);
    }
  }, []);

  useEffect(() => {
    fetch("/api/admin/auth")
      .then((r) => r.json())
      .then((d) => {
        setDevHint(Boolean(d?.devHintAvailable));
        if (d?.authenticated) {
          setAuthenticated(true);
          loadOverview("all");
        }
      });
  }, [loadOverview]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const res = await fetch("/api/admin/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accessKey }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAuthError(data?.error || "인증에 실패했습니다.");
      return;
    }
    setAuthenticated(true);
    setAccessKey("");
    await loadOverview(dataFilter);
  };

  const handleLogout = async () => {
    await fetch("/api/admin/auth", { method: "DELETE" });
    setAuthenticated(false);
    setOverview(null);
  };

  const handleRefundReview = async (
    refundId: string,
    action: "approve" | "reject",
    fullRefund = false
  ) => {
    if (refundBusyId) return;
    const note = (refundNotes[refundId] || "").trim();
    const confirmMsg =
      action === "reject"
        ? `이 환불 신청을 반려할까요?${note ? `\n사유: ${note}` : ""}`
        : fullRefund
        ? "사업자 책임/장애 사유로 위약금 없이 전액 환불(토스 결제 취소 + 이용권 회수)을 실행할까요?"
        : "현재 남은 미사용 비율 기준으로 토스 결제 취소 및 이용권 회수를 승인할까요?";
    if (!window.confirm(confirmMsg)) return;

    setRefundBusyId(refundId);
    try {
      const res = await fetch("/api/admin/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refundId, action, adminNote: note || undefined, fullRefund }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast(data?.error || "환불 처리에 실패했습니다.");
      } else if (action === "reject") {
        showToast("환불 신청을 반려했습니다.");
      } else {
        showToast(
          data?.duplicate
            ? "이미 환불 완료된 건입니다."
            : `${Number(data?.refundAmount || 0).toLocaleString("ko-KR")}원 환불 승인 및 이용권 회수를 완료했습니다.`
        );
      }
      await loadOverview(dataFilter);
    } catch {
      showToast("네트워크 오류로 환불 상태를 처리하지 못했습니다.");
    } finally {
      setRefundBusyId(null);
    }
  };

  const handleManualGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (grantBusy) return;
    const lookup = grantLookup.trim();
    if (!lookup) {
      showToast("대상 회원의 이메일 또는 사용자 ID를 입력해 주세요.");
      return;
    }
    setGrantBusy(true);
    try {
      const payload =
        grantPreset === "custom"
          ? {
              userLookup: lookup,
              preset: "custom" as const,
              seconds: Math.max(0, Math.round(Number(grantMinutes || 0) * 60)),
              letters: Math.max(0, Math.floor(Number(grantLetters || 0))),
              premiumContent: grantPremium,
              letterThemeRank: grantRank,
              reason: grantReason.trim() || "관리자 수동 지급",
            }
          : {
              userLookup: lookup,
              preset: grantPreset,
              reason: grantReason.trim() || `관리자 수동 지급 (${grantPreset})`,
            };

      const res = await fetch("/api/admin/grants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast(data?.error || "수동 지급에 실패했습니다.");
        return;
      }
      const mins = Math.floor(Number(data?.balance?.availableSeconds || 0) / 60);
      showToast(
        `${data?.email || data?.userId} 지급 완료 (보유 ${mins}분 · 편지 ${data?.balance?.availableLetters || 0}통)`
      );
      setGrantLookup("");
      await loadOverview(dataFilter);
    } catch {
      showToast("네트워크 오류로 지급하지 못했습니다.");
    } finally {
      setGrantBusy(false);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const res = await fetch("/api/admin/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editing.id,
        code: editing.code,
        name: editing.name,
        subtitle: editing.subtitle,
        productType: editing.productType,
        priceAmount: Number(editing.priceAmount),
        priceStatus: editing.priceStatus,
        grantSeconds: Number(editing.grantSeconds),
        grantCallCount: Number(editing.grantCallCount),
        validityDays: editing.validityDays.trim()
          ? Number(editing.validityDays)
          : null,
        billingCycle: editing.billingCycle,
        seasonEndAt: editing.seasonEndAt.trim() || null,
        premiumContent: editing.premiumContent,
        termsSummary: editing.termsSummary,
        isActive: editing.isActive,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data?.error || "상품 저장 실패");
      return;
    }
    setEditing(null);
    showToast("상품 설정이 저장되었고 감사 로그에 기록되었습니다.");
    await loadOverview(dataFilter);
  };

  const toggleProductActive = async (p: Product) => {
    try {
      const res = await fetch("/api/admin/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: p.id,
          code: p.code,
          name: p.name,
          productType: p.productType,
          priceAmount: p.priceAmount,
          grantSeconds: p.grantSeconds,
          isActive: !p.isActive,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast(data?.error || "판매 상태 변경에 실패했습니다.");
        return;
      }
      showToast(`${p.name} 판매 상태가 변경되었습니다.`);
      await loadOverview(dataFilter);
    } catch {
      showToast("네트워크 오류로 판매 상태를 변경하지 못했습니다.");
    }
  };

  if (!authenticated) {
    return (
      <div className="flex-1 flex flex-col justify-center bg-[#0A1120] text-[#F7F2E7] px-6 py-10">
        <div className="rounded-[24px] bg-[#121C30] border border-[#DFBC68]/30 p-6 space-y-5 shadow-2xl">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => router.push("/")}
              className="inline-flex items-center gap-1 text-xs text-[#C9C1B0] hover:text-[#F7F2E7] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>홈으로</span>
            </button>
            <ShieldCheck className="w-5 h-5 text-[#DFBC68]" />
          </div>

          <div className="space-y-1">
            <h1 className="font-story text-xl font-bold">관리자 콘솔 인증</h1>
            <p className="text-xs text-[#C9C1B0] leading-relaxed">
              상품 가격, 판매 상태, 결제·환불 내역 및 통화 API 원가를 관리합니다.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#C9C1B0] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>관리자 액세스 키</span>
              </label>
              <input
                type="password"
                value={accessKey}
                onChange={(e) => setAccessKey(e.target.value)}
                placeholder="ADMIN_ACCESS_KEY 입력"
                className="w-full h-11 px-3.5 rounded-xl bg-[#0A1120] border border-white/15 text-xs text-[#F7F2E7] focus:outline-none focus:border-[#DFBC68]"
              />
            </div>

            {devHint && (
              <p className="text-[11px] text-[#EDD18B]/85 bg-[#DFBC68]/10 border border-[#DFBC68]/25 rounded-xl px-3 py-2">
                로컬 개발 환경 기본 키: <code className="font-mono">santa-admin-dev-2026</code>
                <br />
                (프로덕션에서는 반드시 <code>ADMIN_ACCESS_KEY</code> 환경변수 필요)
              </p>
            )}

            {authError && (
              <p className="text-xs text-red-300 font-medium">{authError}</p>
            )}

            <button
              type="submit"
              className="w-full h-11 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] text-xs font-bold cursor-pointer"
            >
              관리자 로그인
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] overflow-hidden select-none">
      <div className="flex-1 overflow-y-auto px-4 pt-5 pb-8 space-y-4">
        {/* 상단 바 */}
        <header className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => router.push("/")}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full glass-pill text-xs text-[#F7F2E7] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#DFBC68]" />
            <span>앱</span>
          </button>

          <h1 className="font-story text-base font-bold text-[#EDD18B]">
            관리자 콘솔
          </h1>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => loadOverview(dataFilter)}
              aria-label="새로고침"
              className="w-8 h-8 rounded-full glass-pill flex items-center justify-center text-[#DFBC68] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="로그아웃"
              className="w-8 h-8 rounded-full glass-pill flex items-center justify-center text-[#C9C1B0] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* 테스트 / 실제 데이터 구분 필터 */}
        <div className="flex items-center justify-between gap-2 bg-[#121C30] border border-white/10 rounded-2xl p-2">
          <span className="text-[11px] text-[#C9C1B0] pl-2">데이터 구분</span>
          <div className="flex gap-1">
            {(
              [
                { id: "all", label: "전체" },
                { id: "live", label: "실제 결제" },
                { id: "test", label: "테스트 데이터" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setDataFilter(f.id);
                  loadOverview(f.id);
                }}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold cursor-pointer ${
                  dataFilter === f.id
                    ? "bg-[#DFBC68] text-[#0E1628]"
                    : "text-[#C9C1B0] hover:text-[#F7F2E7]"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {toast && (
          <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 px-3.5 py-2.5 text-xs text-emerald-200">
            {toast}
          </div>
        )}

        {/* 핵심 지표 */}
        {overview && (
          <section className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-[#121C30] border border-white/10 p-3">
              <div className="text-[10px] text-[#C9C1B0]">승인 매출 / 환불</div>
              <div className="text-sm font-bold text-[#EDD18B] tabular-nums mt-0.5">
                {overview.metrics.totalRevenueKrw.toLocaleString()}원
              </div>
              <div className="text-[10px] text-rose-300 mt-0.5">
                환불 {overview.metrics.totalRefundedKrw.toLocaleString()}원
              </div>
            </div>

            <div className="rounded-2xl bg-[#121C30] border border-white/10 p-3">
              <div className="text-[10px] text-[#C9C1B0]">통화 사용량 / 추정 API 원가</div>
              <div className="text-sm font-bold text-[#F7F2E7] tabular-nums mt-0.5">
                {Math.floor(overview.metrics.totalCallSeconds / 60)}분{" "}
                {overview.metrics.totalCallSeconds % 60}초
              </div>
              <div className="text-[10px] text-amber-300 mt-0.5">
                추정 원가 약 {overview.metrics.totalApiCostKrw.toLocaleString()}원
              </div>
            </div>
          </section>
        )}

        {/* 섹션 탭 */}
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {(
            [
              { id: "products", label: "상품·가격" },
              {
                id: "orders",
                label: (() => {
                  const pending = (overview?.refunds || []).filter((r) => r.status === "requested").length;
                  return pending > 0 ? `결제·환불 (대기 ${pending})` : "결제·환불·구독";
                })(),
              },
              { id: "users", label: "사용자 이용권" },
              { id: "calls", label: "통화·API원가" },
              { id: "funnel", label: "가입·결제 흐름" },
              { id: "audit", label: "감사 로그" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer ${
                section === t.id
                  ? "bg-[#DFBC68] text-[#0E1628]"
                  : "bg-[#121C30] border border-white/10 text-[#C9C1B0]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* 1. 상품 관리 */}
        {overview && section === "products" && (
          <section className="space-y-2.5">
            <button
              type="button"
              onClick={() =>
                setEditing({
                  code: `CUSTOM_${Date.now().toString().slice(-4)}`,
                  name: "",
                  subtitle: "",
                  productType: "one_time_time",
                  priceAmount: 4900,
                  priceStatus: "tentative",
                  grantSeconds: 300,
                  grantCallCount: 0,
                  validityDays: "90",
                  billingCycle: "none",
                  seasonEndAt: "",
                  premiumContent: false,
                  termsSummary: "일회성 결제 · 미사용 시 7일 내 환불 가능",
                  isActive: true,
                })
              }
              className="w-full h-10 rounded-xl bg-[#DFBC68]/20 border border-[#DFBC68]/50 text-xs font-bold text-[#EDD18B] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>새 상품 등록</span>
            </button>

            {overview.products.map((p) => (
              <div
                key={p.id}
                className="rounded-2xl bg-[#121C30] border border-white/10 p-3.5 space-y-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-[#F7F2E7]">{p.name}</div>
                    <div className="text-[10px] text-[#C9C1B0]">
                      {p.code} · {p.productType} · {Math.floor(p.grantSeconds / 60)}분
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-[#EDD18B]">
                      {p.priceAmount.toLocaleString()}원
                    </div>
                    <span
                      className={`text-[10px] ${
                        p.isActive ? "text-emerald-300" : "text-rose-300"
                      }`}
                    >
                      {p.isActive ? "판매 중" : "비활성"}
                    </span>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setEditing({
                        id: p.id,
                        code: p.code,
                        name: p.name,
                        subtitle: p.subtitle,
                        productType: p.productType,
                        priceAmount: p.priceAmount,
                        priceStatus: p.priceStatus,
                        grantSeconds: p.grantSeconds,
                        grantCallCount: p.grantCallCount,
                        validityDays: p.validityDays ? String(p.validityDays) : "",
                        billingCycle: p.billingCycle,
                        seasonEndAt: p.seasonEndAt || "",
                        premiumContent: p.premiumContent,
                        termsSummary: p.termsSummary,
                        isActive: p.isActive,
                      })
                    }
                    className="flex-1 h-8 rounded-lg bg-[#0A1120] border border-white/15 text-[11px] text-[#F7F2E7] cursor-pointer"
                  >
                    가격 · 시간 수정
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleProductActive(p)}
                    className="px-3 h-8 rounded-lg bg-[#0A1120] border border-white/15 text-[11px] text-[#EDD18B] cursor-pointer"
                  >
                    {p.isActive ? "판매 중지" : "판매 활성화"}
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        {/* 2. 결제·환불·구독 */}
        {overview && section === "orders" && (() => {
          const pendingRefunds = overview.refunds.filter((r) => r.status === "requested");
          const settledRefunds = overview.refunds.filter((r) => r.status !== "requested");
          return (
          <section className="space-y-4">
            {/* 2-0. 환불 승인 대기 큐 */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold text-amber-300">
                  환불 승인 대기 ({pendingRefunds.length}건)
                </h2>
                <span className="text-[10px] text-[#C9C1B0]">
                  검토 후 1클릭 승인(토스 자동취소) 또는 반려
                </span>
              </div>

              {pendingRefunds.length === 0 ? (
                <div className="rounded-xl bg-[#121C30]/80 border border-white/10 p-3 text-[11px] text-[#C9C1B0]">
                  현재 검토 대기 중인 환불 신청이 없습니다.
                </div>
              ) : (
                pendingRefunds.map((r) => {
                  const busy = refundBusyId === r.id;
                  const remSec = Number(r.remainingSeconds || 0);
                  const usedSec = Number(r.usedCallSeconds || 0);
                  return (
                    <div
                      key={r.id}
                      className="rounded-2xl bg-[#16223B] border border-amber-400/50 p-3.5 text-[11px] space-y-2.5 shadow-lg"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-[#F7F2E7] truncate">
                            {r.productName || r.orderNo || r.orderId}
                            {r.isTest ? " [TEST]" : ""}
                          </div>
                          <div className="text-[10px] text-[#C9C1B0] mt-0.5">
                            주문 {r.orderNo || r.orderId} · 결제{" "}
                            {(r.orderAmount ?? r.amount).toLocaleString()}원 · 신청{" "}
                            {r.createdAt.slice(0, 16).replace("T", " ")}
                          </div>
                          <div className="text-[10px] text-[#EDD18B]/90 mt-0.5">
                            계정: {r.userEmail || r.userId}
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/45 text-amber-200 text-[10px] font-bold shrink-0">
                          예상 {r.amount.toLocaleString()}원
                        </span>
                      </div>

                      {/* 악용 여부 판단을 위한 실사용 지표 */}
                      <div className="rounded-xl bg-[#0A1120]/85 border border-white/10 px-3 py-2 grid grid-cols-2 gap-1.5 text-[10.5px]">
                        <div className="text-[#C9C1B0]">
                          남은 통화:{" "}
                          <strong className="text-[#F7F2E7]">
                            {Math.floor(remSec / 60)}분 {remSec % 60}초
                          </strong>
                        </div>
                        <div className="text-[#C9C1B0]">
                          누적 통화 사용:{" "}
                          <strong className="text-[#F7F2E7]">
                            {Math.floor(usedSec / 60)}분 {usedSec % 60}초
                          </strong>
                        </div>
                        <div className="text-[#C9C1B0]">
                          작성 편지:{" "}
                          <strong className="text-[#F7F2E7]">
                            {r.writtenLettersCount ?? 0}통
                          </strong>
                        </div>
                        <div className="text-[#C9C1B0]">
                          남은 편지:{" "}
                          <strong className="text-[#F7F2E7]">
                            {r.remainingLetters ?? 0}통
                          </strong>
                        </div>
                      </div>

                      <div className="rounded-xl bg-[#0A1120]/60 px-3 py-2 text-[11px] text-[#F7F2E7]/90">
                        <span className="text-[#DFBC68] font-semibold mr-1.5">사유</span>
                        {r.reason || "(미입력)"}
                      </div>

                      <input
                        type="text"
                        value={refundNotes[r.id] || ""}
                        onChange={(e) =>
                          setRefundNotes((prev) => ({ ...prev, [r.id]: e.target.value }))
                        }
                        placeholder="관리자 메모 / 반려 사유 (선택)"
                        className="w-full h-9 px-3 rounded-xl bg-[#0A1120] border border-white/15 text-[11px] text-[#F7F2E7] placeholder-[#C9C1B0]/45"
                      />

                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          disabled={Boolean(refundBusyId)}
                          onClick={() => handleRefundReview(r.id, "approve", false)}
                          className="h-9 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/50 text-emerald-200 font-bold text-[11px] cursor-pointer disabled:opacity-45"
                        >
                          {busy ? "처리 중" : "환불 승인"}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(refundBusyId)}
                          onClick={() => handleRefundReview(r.id, "approve", true)}
                          className="h-9 rounded-xl bg-[#DFBC68]/20 hover:bg-[#DFBC68]/30 border border-[#DFBC68]/50 text-[#EDD18B] font-bold text-[11px] cursor-pointer disabled:opacity-45"
                        >
                          전액 승인
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(refundBusyId)}
                          onClick={() => handleRefundReview(r.id, "reject", false)}
                          className="h-9 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/45 text-rose-200 font-bold text-[11px] cursor-pointer disabled:opacity-45"
                        >
                          반려
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="space-y-1.5">
              <h2 className="text-xs font-bold text-[#EDD18B]">
                구독 현황 ({overview.subscriptions.length})
              </h2>
              {overview.subscriptions.map((s) => (
                <div
                  key={s.id}
                  className="rounded-xl bg-[#121C30] border border-white/10 p-3 text-[11px] space-y-0.5"
                >
                  <div className="flex justify-between">
                    <span className="font-semibold text-[#F7F2E7]">
                      {s.productName || s.productId}
                    </span>
                    <span className="text-[#EDD18B]">
                      {s.status} {s.isTest ? "[TEST]" : "[LIVE]"}
                    </span>
                  </div>
                  <div className="text-[10px] text-[#C9C1B0]">
                    user={s.userId} · 주기={s.billingCycle} · 만료={s.currentPeriodEnd.slice(0, 10)}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <h2 className="text-xs font-bold text-[#EDD18B]">
                주문 / 결제 내역 ({overview.orders.length})
              </h2>
              {overview.orders.map((o) => (
                <div
                  key={o.id}
                  className="rounded-xl bg-[#121C30] border border-white/10 p-3 text-[11px] space-y-0.5"
                >
                  <div className="flex justify-between">
                    <span className="font-semibold text-[#F7F2E7]">{o.orderNo}</span>
                    <span className="text-[#EDD18B]">
                      {o.amount.toLocaleString()}원 · {o.status}
                    </span>
                  </div>
                  <div className="text-[10px] text-[#C9C1B0]">
                    provider={o.provider} · {o.isTest ? "테스트" : "실제"} · user={o.userId}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <h2 className="text-xs font-bold text-rose-300">
                처리 완료 · 반려 환불 내역 ({settledRefunds.length})
              </h2>
              {settledRefunds.map((r) => (
                <div
                  key={r.id}
                  className="rounded-xl bg-[#121C30] border border-rose-400/20 p-3 text-[11px] space-y-1"
                >
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-[#F7F2E7] truncate">
                      {r.orderNo || r.orderId} · {r.status === "completed" ? "환불 완료" : "반려됨"}
                    </span>
                    <span
                      className={`font-bold shrink-0 ${
                        r.status === "completed" ? "text-rose-300" : "text-[#C9C1B0]"
                      }`}
                    >
                      {r.status === "completed"
                        ? `-${r.amount.toLocaleString()}원 (${r.revokedSeconds}초 회수)`
                        : "결제 유지"}
                    </span>
                  </div>
                  <div className="text-[10px] text-[#C9C1B0]">{r.reason}</div>
                </div>
              ))}
            </div>
          </section>
          );
        })()}

        {/* 3. 사용자별 이용권 + 체험단·CS 수동 이용권 지급 */}
        {overview && section === "users" && (() => {
          const q = userSearch.trim().toLowerCase();
          const filteredUsers = q
            ? overview.users.filter(
                (u) =>
                  u.id.toLowerCase().includes(q) ||
                  (u.email && u.email.toLowerCase().includes(q)) ||
                  u.displayName.toLowerCase().includes(q)
              )
            : overview.users;
          return (
          <section className="space-y-3">
            {/* 체험단·CS 원클릭 이용권 지급 패널 */}
            <form
              onSubmit={handleManualGrant}
              className="rounded-2xl bg-gradient-to-b from-[#162440] to-[#111B30] border border-[#DFBC68]/40 p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-[#EDD18B]">
                  체험단 · CS 원클릭 이용권 지급
                </h2>
                <span className="text-[10px] text-[#C9C1B0]">유효 90일 · 감사로그 자동 기록</span>
              </div>

              <input
                type="text"
                value={grantLookup}
                onChange={(e) => setGrantLookup(e.target.value)}
                placeholder="회원 이메일 또는 usr_... ID (아래 목록에서 '선택' 가능)"
                className="w-full h-9 px-3 rounded-xl bg-[#0A1120] border border-white/15 text-xs text-[#F7F2E7] placeholder-[#C9C1B0]/45"
              />

              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { id: "5m", label: "+5분권", sub: "편지1" },
                    { id: "10m", label: "+10분권", sub: "이브·편지2" },
                    { id: "30m", label: "+30분권", sub: "육아영상·편지3" },
                    { id: "custom", label: "직접 입력", sub: "분·편지" },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setGrantPreset(p.id)}
                    className={`rounded-xl py-1.5 px-1 text-center border transition cursor-pointer ${
                      grantPreset === p.id
                        ? "bg-[#DFBC68] border-[#DFBC68] text-[#0E1628]"
                        : "bg-[#0A1120] border-white/10 text-[#C9C1B0] hover:border-[#DFBC68]/40"
                    }`}
                  >
                    <div className="text-[11px] font-bold leading-tight">{p.label}</div>
                    <div
                      className={`text-[9px] mt-0.5 leading-tight ${
                        grantPreset === p.id ? "text-[#0E1628]/80" : "text-[#C9C1B0]/65"
                      }`}
                    >
                      {p.sub}
                    </div>
                  </button>
                ))}
              </div>

              {grantPreset === "custom" && (
                <div className="grid grid-cols-3 gap-2 pt-0.5 text-[11px]">
                  <label className="space-y-1">
                    <span className="text-[#C9C1B0]">추가 분</span>
                    <input
                      type="number"
                      min={0}
                      max={600}
                      value={grantMinutes}
                      onChange={(e) => setGrantMinutes(e.target.value)}
                      className="w-full h-8 px-2 rounded-lg bg-[#0A1120] border border-white/15 text-xs text-[#F7F2E7]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#C9C1B0]">편지 (통)</span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={grantLetters}
                      onChange={(e) => setGrantLetters(e.target.value)}
                      className="w-full h-8 px-2 rounded-lg bg-[#0A1120] border border-white/15 text-xs text-[#F7F2E7]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#C9C1B0]">편지지 등급</span>
                    <select
                      value={grantRank}
                      onChange={(e) => setGrantRank(Number(e.target.value))}
                      className="w-full h-8 px-1.5 rounded-lg bg-[#0A1120] border border-white/15 text-xs text-[#F7F2E7]"
                    >
                      <option value={0}>클래식</option>
                      <option value={1}>황금 (10분)</option>
                      <option value={2}>오로라 (30분·육아영상)</option>
                    </select>
                  </label>
                  <label className="col-span-3 flex items-center gap-2 text-[11px] text-[#F7F2E7]">
                    <input
                      type="checkbox"
                      checked={grantPremium}
                      onChange={(e) => setGrantPremium(e.target.checked)}
                    />
                    <span>이브 스페셜 산타 추적 특전 포함</span>
                  </label>
                </div>
              )}

              <div className="flex gap-2">
                <input
                  type="text"
                  value={grantReason}
                  onChange={(e) => setGrantReason(e.target.value)}
                  placeholder="사유 (예: 맘카페 체험단, 통화 장애 보상)"
                  className="flex-1 h-9 px-3 rounded-xl bg-[#0A1120] border border-white/15 text-xs text-[#F7F2E7] placeholder-[#C9C1B0]/45"
                />
                <button
                  type="submit"
                  disabled={grantBusy}
                  className="px-4 h-9 rounded-xl bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {grantBusy ? "지급 중..." : "즉시 지급"}
                </button>
              </div>
            </form>

            {/* 회원 검색 */}
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="이메일 · 사용자 ID로 목록 검색..."
              className="w-full h-9 px-3 rounded-xl bg-[#121C30] border border-white/10 text-xs text-[#F7F2E7] placeholder-[#C9C1B0]/45"
            />

            <div className="space-y-2">
              {filteredUsers.map((u) => (
                <div
                  key={u.id}
                  className="rounded-xl bg-[#121C30] border border-white/10 p-3 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11.5px] font-semibold text-[#F7F2E7] truncate">
                        {u.email || "(비회원 게스트)"}
                      </p>
                      <p className="font-mono text-[10px] text-[#EDD18B]/80 truncate">{u.id}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setGrantLookup(u.email || u.id)}
                      className="px-2.5 py-1 rounded-full bg-[#DFBC68]/15 hover:bg-[#DFBC68]/25 border border-[#DFBC68]/40 text-[10px] font-semibold text-[#EDD18B] shrink-0 cursor-pointer"
                    >
                      선택
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#C9C1B0]">
                    <span>
                      잔여 {Math.floor(u.availableSeconds / 60)}분 {u.availableSeconds % 60}초 · 편지 {u.availableLetters}통
                    </span>
                    <span className={u.hasPremiumContent ? "text-emerald-300 font-semibold" : "text-[#C9C1B0]"}>
                      {u.letterThemeRank >= 2
                        ? "30분권·육아영상"
                        : u.hasPremiumContent
                        ? "이브 프리미엄"
                        : "일반"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
          );
        })()}

        {/* 4. 통화 사용량 & API 원가 추적 */}
        {overview && section === "calls" && (
          <section className="space-y-2">
            <div className="rounded-xl bg-[#121C30] border border-[#DFBC68]/30 p-3 text-xs flex justify-between">
              <span className="text-[#C9C1B0]">지금 통화 중 (모든 사용자)</span>
              <span className="font-semibold text-[#EDD18B] tabular-nums">
                {overview.liveCalls.active}건 · 상한{" "}
                {overview.liveCalls.max === null ? "없음 (MAX_CONCURRENT_CALLS 미설정)" : `${overview.liveCalls.max}건`}
              </span>
            </div>
            {overview.callSessions.map((c) => (
              <div
                key={c.id}
                className="rounded-xl bg-[#121C30] border border-white/10 p-3 text-[11px] space-y-1"
              >
                <div className="flex justify-between">
                  <span className="font-semibold text-[#F7F2E7]">
                    {c.avatarProvider.toUpperCase()} · {c.status}
                  </span>
                  <span className="text-[#EDD18B] font-mono">
                    과금 {c.billedSeconds}초 · 추정원가 {c.estimatedApiCostKrw}원
                  </span>
                </div>
                <div className="text-[10px] text-[#C9C1B0]">
                  user={c.userId} · {c.endReason || "진행/발급"} · {c.isTest ? "TEST" : "LIVE"}
                </div>
              </div>
            ))}
          </section>
        )}

        {/* 가입·결제 흐름: 단계별 수와 방문 대비 비율 (최근 7일) */}
        {overview && section === "funnel" && (
          <section className="space-y-2">
            <div className="rounded-xl bg-[#121C30] border border-white/10 p-3 overflow-x-auto">
              <table className="w-full text-[11px] tabular-nums">
                <thead>
                  <tr className="text-[#C9C1B0] text-left">
                    <th className="py-1.5 pr-2 font-semibold">단계</th>
                    <th className="py-1.5 px-1.5 font-semibold text-right">오늘</th>
                    <th className="py-1.5 px-1.5 font-semibold text-right">어제</th>
                    <th className="py-1.5 px-1.5 font-semibold text-right">7일</th>
                    <th className="py-1.5 px-1.5 font-semibold text-right">방문 대비</th>
                    <th className="py-1.5 pl-1.5 font-semibold text-right">14일</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-[#F7F2E7]">
                  {overview.funnel.map((f) => {
                    const visits7 = overview.funnel.find((x) => x.key === "visit")?.last7 || 0;
                    return (
                      <tr key={f.key}>
                        <td className="py-1.5 pr-2 whitespace-nowrap">{f.label}</td>
                        <td className="py-1.5 px-1.5 text-right">{f.today}</td>
                        <td className="py-1.5 px-1.5 text-right">{f.yesterday}</td>
                        <td className="py-1.5 px-1.5 text-right font-semibold text-[#EDD18B]">{f.last7}</td>
                        <td className="py-1.5 px-1.5 text-right text-[#C9C1B0]">
                          {visits7 > 0 ? `${((f.last7 / visits7) * 100).toFixed(1)}%` : "-"}
                        </td>
                        <td className="py-1.5 pl-1.5 text-right">{f.last14}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-[10px] text-[#C9C1B0] leading-relaxed">
              방문·로그인 화면·상점·결제 화면·통화 화면은 브라우저당 하루 한 번 센 수, 나머지는 그날 해당 행동을 한
              사용자 수입니다 (한국 시간 기준, 위 데이터 필터 적용). 개인을 알아볼 수 있는 정보는 저장하지 않습니다.
            </p>
          </section>
        )}

        {/* 5. 감사 로그 */}
        {overview && section === "audit" && (
          <section className="space-y-2">
            {overview.auditLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl bg-[#121C30] border border-white/10 p-3 text-[11px] space-y-1"
              >
                <div className="flex justify-between">
                  <span className="font-semibold text-[#EDD18B]">{log.action}</span>
                  <span className="text-[10px] text-[#C9C1B0]">
                    {log.createdAt.slice(0, 19).replace("T", " ")}
                  </span>
                </div>
                <div className="text-[10px] text-[#C9C1B0]">
                  actor={log.actorId} · target={log.targetType}:{log.targetId}
                </div>
              </div>
            ))}
          </section>
        )}
      </div>

      {/* 상품 등록/수정 모달 */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-3"
          onClick={() => setEditing(null)}
        >
          <form
            onSubmit={handleSaveProduct}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[392px] max-h-[88dvh] overflow-y-auto rounded-[24px] bg-[#121C30] border border-[#DFBC68]/40 p-5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-story text-base font-bold text-[#F7F2E7]">
                {editing.id ? "상품 수정" : "새 상품 등록"}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-[#C9C1B0]">상품 코드</span>
                <input
                  required
                  value={editing.code}
                  onChange={(e) => setEditing({ ...editing, code: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#0A1120] border border-white/15"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#C9C1B0]">상품 유형</span>
                <select
                  value={editing.productType}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      productType: e.target.value as ProductType,
                    })
                  }
                  className="w-full h-9 px-2 rounded-lg bg-[#0A1120] border border-white/15"
                >
                  <option value="one_time_time">일회성 시간 충전</option>
                  <option value="one_time_count">일회성 횟수권</option>
                  <option value="one_time_split">일회성 분할 시간제</option>
                  <option value="subscription">정기 구독</option>
                  <option value="season_pass">시즌 패스</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] text-[#C9C1B0]">상품명</span>
              <input
                required
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0A1120] border border-white/15"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-[#C9C1B0]">가격 (원)</span>
                <input
                  type="number"
                  min={0}
                  value={editing.priceAmount}
                  onChange={(e) =>
                    setEditing({ ...editing, priceAmount: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 rounded-lg bg-[#0A1120] border border-white/15"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#C9C1B0]">제공 통화 (초)</span>
                <input
                  type="number"
                  min={0}
                  value={editing.grantSeconds}
                  onChange={(e) =>
                    setEditing({ ...editing, grantSeconds: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 rounded-lg bg-[#0A1120] border border-white/15"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-[#C9C1B0]">제공 횟수 (선택)</span>
                <input
                  type="number"
                  min={0}
                  value={editing.grantCallCount}
                  onChange={(e) =>
                    setEditing({ ...editing, grantCallCount: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 rounded-lg bg-[#0A1120] border border-white/15"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#C9C1B0]">결제 주기</span>
                <select
                  value={editing.billingCycle}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      billingCycle: e.target.value as "none" | "monthly" | "yearly",
                    })
                  }
                  className="w-full h-9 px-2 rounded-lg bg-[#0A1120] border border-white/15"
                >
                  <option value="none">단건</option>
                  <option value="monthly">월간</option>
                  <option value="yearly">연간</option>
                </select>
              </label>
            </div>

            <div className="flex items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={editing.premiumContent}
                  onChange={(e) =>
                    setEditing({ ...editing, premiumContent: e.target.checked })
                  }
                  className="accent-[#DFBC68]"
                />
                <span>프리미엄 콘텐츠 포함</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={editing.isActive}
                  onChange={(e) =>
                    setEditing({ ...editing, isActive: e.target.checked })
                  }
                  className="accent-[#DFBC68]"
                />
                <span>판매 활성화</span>
              </label>
            </div>

            <button
              type="submit"
              className="w-full h-11 rounded-full bg-[#DFBC68] text-[#0E1628] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>저장 및 감사 로그 기록</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
