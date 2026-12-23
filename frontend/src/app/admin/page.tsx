"use client";
// 보호된 관리자 운영 콘솔: PC 와이드 대시보드(사이드바 + 테이블) · 모바일 반응형
// 결제·환불 승인 큐, 체험단·CS 수동 지급, 상품·가격, 통화·API 원가, 가입·결제 퍼널, 감사 로그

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
  Receipt,
  Users,
  Package,
  PhoneCall,
  TrendingUp,
  FileText,
  Search,
  AlertTriangle,
  Copy,
  ChevronDown,
  ChevronUp,
  Gift,
  Ticket,
} from "lucide-react";
import {
  AdminAuditLog,
  CallSessionRecord,
  CouponPolicy,
  Order,
  Product,
  ProductType,
  RefundRecord,
  SubscriptionRecord,
  UserCouponRecord,
} from "@/types/commerce";
import { calculateCouponDiscount } from "@/lib/coupons";
import { SHOW_SUBSCRIPTIONS } from "@/lib/features";

interface AdminUserRow {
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
}

interface CallQualityPeriod {
  attempts: number;
  started: number;
  firstVoiceMedianSec: number | null;
  firstVoiceSamples: number;
  finished: number;
  shortCalls: number;
  shortCallPercent: number | null;
  noAnswer: number;
}

interface AdminOverviewData {
  filter: "all" | "live" | "test";
  mockPaymentAllowed: boolean;
  liveCalls: { active: number; max: number | null };
  callQuality: {
    today: CallQualityPeriod;
    last7: CallQualityPeriod;
    last14: CallQualityPeriod;
    endReasons: Array<{ reason: string; count: number }>;
    endReasonTotal: number;
  };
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
  users: AdminUserRow[];
  orders: Order[];
  refunds: RefundRecord[];
  subscriptions: SubscriptionRecord[];
  callSessions: CallSessionRecord[];
  auditLogs: AdminAuditLog[];
  couponPolicy?: CouponPolicy;
  couponStats?: {
    total: number;
    available: number;
    used: number;
    expired: number;
  };
  recentCoupons?: UserCouponRecord[];
}

type AdminSection = "orders" | "users" | "products" | "coupons" | "calls" | "funnel" | "audit";

// =========================================================================
// 한글 라벨 · 상태 배지 · 시간 포맷 유틸리티
// =========================================================================

function formatKstShort(iso: string): string {
  try {
    return new Date(iso).toLocaleString("ko-KR", {
      timeZone: "Asia/Seoul",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

function formatDurationKo(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  if (m === 0) return `${s}초`;
  if (s === 0) return `${m}분`;
  return `${m}분 ${s}초`;
}

const ORDER_STATUS_META: Record<string, { label: string; cls: string }> = {
  paid: { label: "결제 완료", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-400/35" },
  refunded: { label: "환불 완료", cls: "bg-rose-500/15 text-rose-300 border-rose-400/35" },
  pending: { label: "결제 대기", cls: "bg-amber-500/15 text-amber-200 border-amber-400/35" },
  failed: { label: "결제 실패", cls: "bg-rose-500/10 text-rose-300/80 border-rose-400/25" },
  cancelled: { label: "사용자 취소", cls: "bg-slate-500/15 text-slate-300 border-slate-400/25" },
};

const CALL_STATUS_META: Record<string, { label: string; cls: string }> = {
  conversation_started: { label: "대화 진행", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-400/35" },
  connected: { label: "연결됨", cls: "bg-sky-500/15 text-sky-300 border-sky-400/35" },
  ended: { label: "정상 종료", cls: "bg-slate-500/15 text-slate-200 border-slate-400/25" },
  failed: { label: "연결 실패", cls: "bg-rose-500/15 text-rose-300 border-rose-400/35" },
  abandoned: { label: "미응답 종료", cls: "bg-amber-500/15 text-amber-200 border-amber-400/30" },
  issued: { label: "토큰 발급", cls: "bg-white/10 text-[#C9C1B0] border-white/15" },
};

const CALL_END_REASON_LABELS: Record<string, string> = {
  user_hangup: "종료 버튼으로 끊음",
  santa_farewell: "작별 인사 후 자동 종료",
  silence_wrapup: "오래 말이 없어 종료",
  balance_exhausted: "통화 시간 소진",
  santa_no_answer: "산타 미응답",
  page_unload: "화면을 닫음",
  user_or_auto_end: "직접 또는 자동 종료 (예전 기록)",
  normal_end: "정상 종료",
  ended_before_conversation: "대화 전에 끊음",
  abandoned_before_conversation: "대화 전에 연결 끊김",
  abnormal_disconnect_settled: "통화 중 연결 끊김",
  connection_failed: "연결 실패",
};

/** 종료 이유의 한국어 이름. 모르는 값은 브라우저가 보낸 원문을 짧게 잘라 보여 준다 */
function formatEndReason(reason: string): string {
  return Object.hasOwn(CALL_END_REASON_LABELS, reason)
    ? CALL_END_REASON_LABELS[reason]
    : reason.slice(0, 40);
}

const PRODUCT_TYPE_LABELS: Record<string, string> = {
  one_time_time: "일회성 시간권",
  one_time_count: "일회성 횟수권",
  one_time_split: "분할 시간권",
  subscription: "정기 구독",
  season_pass: "시즌 패스",
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  "admin.login": "관리자 로그인",
  "entitlement.manual_grant": "수동 이용권 지급",
  "refund.approve": "환불 승인 (비례)",
  "refund.approve_full": "환불 전액 승인",
  "refund.reject": "환불 반려",
  "product.upsert": "상품 생성 · 수정",
  "product.update": "상품 수정",
  "product.create": "새 상품 등록",
  "coupon_policy.update": "신규 가입 쿠폰 설정",
  "coupon.manual_issue": "할인 쿠폰 수동 발급",
};

const SECTION_META: Record<AdminSection, { title: string; subtitle: string }> = {
  orders: {
    title: "결제 · 환불 관리",
    subtitle: "환불 승인 대기를 검토하고 전체 결제·주문 내역을 확인합니다.",
  },
  users: {
    title: "회원 · 수동 이용권 지급",
    subtitle: "체험단·CS 보상용 이용권을 원클릭으로 지급하고 회원 잔여량을 조회합니다.",
  },
  products: {
    title: "상품 · 가격 관리",
    subtitle: "판매 중인 이용권 가격·시간·활성 상태를 관리합니다.",
  },
  coupons: {
    title: "신규 가입 할인 쿠폰",
    subtitle: "회원가입 시 자동 발급할 할인 쿠폰의 이름·할인율·사용 가능 기간(만료일)을 설정합니다.",
  },
  calls: {
    title: "통화 · API 원가",
    subtitle: "실시간 동시 통화 수와 세션별 과금 시간·추정 API 원가를 추적합니다.",
  },
  funnel: {
    title: "가입 · 결제 흐름",
    subtitle: "방문부터 결제·통화·편지까지 단계별 전환율과 이탈 구간을 확인합니다.",
  },
  audit: {
    title: "감사 로그",
    subtitle: "관리자 로그인, 상품 변경, 환불 승인·반려, 수동 지급 이력을 기록합니다.",
  },
};

export default function AdminPage() {
  const router = useRouter();
  const [authenticated, setAuthenticated] = useState(false);
  const [devHint, setDevHint] = useState(false);
  const [accessKey, setAccessKey] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);

  const [dataFilter, setDataFilter] = useState<"all" | "live" | "test">("all");
  const [section, setSection] = useState<AdminSection>("orders");
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [refreshing, setRefreshing] = useState(false);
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
  const [showInactiveProducts, setShowInactiveProducts] = useState(false);

  // 환불 검토 상태
  const [refundBusyId, setRefundBusyId] = useState<string | null>(null);
  const [refundNotes, setRefundNotes] = useState<Record<string, string>>({});

  // 주문 검색/필터 상태
  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState<"all" | "paid" | "refunded" | "other">("all");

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

  // 감사 로그 펼침 상태
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);

  // 신규 가입 할인 쿠폰 정책 설정 및 수동 발급 폼 상태
  const [couponEnabled, setCouponEnabled] = useState(false);
  const [couponName, setCouponName] = useState("신규 가입 환영 할인 쿠폰");
  const [couponDiscount, setCouponDiscount] = useState("10");
  const [couponValidDays, setCouponValidDays] = useState("7");
  const [couponSaving, setCouponSaving] = useState(false);
  const [couponIssueLookup, setCouponIssueLookup] = useState("");
  const [couponIssuing, setCouponIssuing] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const copyText = (text: string, label = "값") => {
    if (!text) return;
    navigator.clipboard
      ?.writeText(text)
      .then(() => showToast(`${label} 복사됨: ${text}`))
      .catch(() => {});
  };

  const loadOverview = useCallback(async (filter: "all" | "live" | "test") => {
    setRefreshing(true);
    try {
      const res = await fetch(`/api/admin/overview?filter=${filter}`, { cache: "no-store" });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (res.ok) {
        const next = (await res.json()) as AdminOverviewData;
        setOverview(next);
        if (next.couponPolicy) {
          setCouponEnabled(Boolean(next.couponPolicy.enabled));
          setCouponName(next.couponPolicy.couponName || "신규 가입 환영 할인 쿠폰");
          setCouponDiscount(String(next.couponPolicy.discountPercent ?? 10));
          setCouponValidDays(String(next.couponPolicy.validDays ?? 7));
        }
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetch("/api/admin/auth")
      .then((r) => r.json())
      .then((d) => {
        setDevHint(Boolean(d?.devHintAvailable));
        if (d?.authenticated) {
          setAuthenticated(true);
          void loadOverview("all");
        }
      })
      .catch(() => {});
  }, [loadOverview]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessKey }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data?.error || "관리자 인증 실패");
        return;
      }
      setAuthenticated(true);
      setAccessKey("");
      await loadOverview(dataFilter);
    } catch {
      setAuthError("서버에 연결할 수 없습니다.");
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/auth", { method: "DELETE" });
    setAuthenticated(false);
    setOverview(null);
  };

  const handleSaveCouponPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setCouponSaving(true);
    try {
      const res = await fetch("/api/admin/coupons", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: couponEnabled,
          couponName,
          discountPercent: Number(couponDiscount),
          validDays: Number(couponValidDays),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error || "쿠폰 정책 저장 실패");
        return;
      }
      showToast(
        couponEnabled
          ? `신규 가입 쿠폰(${couponDiscount}% · ${couponValidDays}일) 활성화 저장 완료`
          : "신규 가입 쿠폰 설정을 저장했습니다 (자동 발급 꺼짐)"
      );
      await loadOverview(dataFilter);
    } catch {
      showToast("쿠폰 정책 저장 중 네트워크 오류가 발생했습니다.");
    } finally {
      setCouponSaving(false);
    }
  };

  const handleManualIssueCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponIssueLookup.trim()) {
      showToast("쿠폰을 발급할 회원의 이메일 또는 사용자 ID를 입력해 주세요.");
      return;
    }
    setCouponIssuing(true);
    try {
      const res = await fetch("/api/admin/coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userLookup: couponIssueLookup.trim(),
          couponName,
          discountPercent: Number(couponDiscount),
          validDays: Number(couponValidDays),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error || "쿠폰 발급 실패");
        return;
      }
      showToast(
        `${data.user?.email || data.user?.id} 회원에게 '${data.coupon?.couponName}' (${data.coupon?.discountPercent}%) 발급 완료`
      );
      setCouponIssueLookup("");
      await loadOverview(dataFilter);
    } catch {
      showToast("쿠폰 발급 중 네트워크 오류가 발생했습니다.");
    } finally {
      setCouponIssuing(false);
    }
  };

  const handleRefundReview = async (
    refundId: string,
    action: "approve" | "reject",
    fullRefund = false
  ) => {
    const adminNote = (refundNotes[refundId] || "").trim();
    const confirmMsg =
      action === "approve"
        ? fullRefund
          ? "공제 없이 전액 환불(토스 결제 취소 + 이용권 전량 회수)을 승인하시겠습니까?"
          : "남은 이용 비율대로 환불(토스 결제 취소 + 이용권 회수)을 승인하시겠습니까?"
        : `이 환불 신청을 반려하시겠습니까?${adminNote ? `\n반려 사유: ${adminNote}` : "\n(결제와 이용권은 그대로 유지됩니다)"}`;
    if (!window.confirm(confirmMsg)) return;

    setRefundBusyId(refundId);
    try {
      const res = await fetch("/api/admin/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refundId, action, adminNote, fullRefund }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast(data?.error || "환불 처리에 실패했습니다.");
        return;
      }
      setRefundNotes((prev) => {
        const next = { ...prev };
        delete next[refundId];
        return next;
      });
      showToast(
        action === "approve"
          ? `환불 승인 완료 (${Number(data?.refundAmount || 0).toLocaleString()}원 취소 처리)`
          : "환불 신청을 반려했습니다."
      );
      await loadOverview(dataFilter);
    } catch {
      showToast("네트워크 오류로 환불 처리를 완료하지 못했습니다.");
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
        validityDays: editing.validityDays.trim() ? Number(editing.validityDays) : null,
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
        showToast(data?.error || "판매 상태를 바꾸지 못했습니다.");
        return;
      }
      showToast(p.isActive ? "판매 중지로 전환되었습니다." : "판매 활성화되었습니다.");
      await loadOverview(dataFilter);
    } catch {
      showToast("네트워크 오류로 판매 상태를 바꾸지 못했습니다.");
    }
  };

  // =========================================================================
  // 1. 미인증 로그인 화면 (중앙 카드)
  // =========================================================================
  if (!authenticated) {
    return (
      <div className="flex-1 min-h-dvh flex items-center justify-center bg-[#070D19] text-[#F7F2E7] px-4 py-10">
        <div className="w-full max-w-md rounded-2xl bg-[#111B2E] border border-[#DFBC68]/25 p-7 space-y-6 shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => router.push("/")}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C9C1B0] hover:text-[#F7F2E7] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>산타링 홈으로</span>
            </button>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#DFBC68]">
              <ShieldCheck className="w-4 h-4" />
              <span>SantaRing Admin</span>
            </span>
          </div>

          <div className="space-y-1.5">
            <h1 className="font-story text-2xl font-bold text-[#F7F2E7]">관리자 콘솔</h1>
            <p className="text-xs text-[#C9C1B0] leading-relaxed">
              결제·환불 승인, 체험단 이용권 지급, 상품 가격 및 실시간 통화 현황을 관리합니다.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#D8D1C0] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>관리자 액세스 키</span>
              </label>
              <input
                type="password"
                autoFocus
                value={accessKey}
                onChange={(e) => setAccessKey(e.target.value)}
                placeholder="ADMIN_ACCESS_KEY 입력"
                className="w-full h-11 px-3.5 rounded-xl bg-[#080F1E] border border-white/15 text-sm text-[#F7F2E7] placeholder-[#C9C1B0]/40 focus:outline-none focus:border-[#DFBC68]"
              />
            </div>

            {devHint && (
              <p className="text-xs text-[#EDD18B]/90 bg-[#DFBC68]/10 border border-[#DFBC68]/25 rounded-xl px-3.5 py-2.5 leading-relaxed">
                로컬 개발 기본 키: <code className="font-mono font-semibold">santa-admin-dev-2026</code>
                <br />
                <span className="text-[11px] text-[#C9C1B0]">
                  (운영 환경에서는 Vercel <code>ADMIN_ACCESS_KEY</code> 필수)
                </span>
              </p>
            )}

            {authError && (
              <p className="text-xs text-rose-300 font-medium bg-rose-500/10 border border-rose-400/25 rounded-xl px-3 py-2">
                {authError}
              </p>
            )}

            <button
              type="submit"
              className="w-full h-11 rounded-xl bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] text-sm font-bold transition cursor-pointer"
            >
              관리자 로그인
            </button>
          </form>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. 파생 지표 계산
  // =========================================================================
  const pendingRefunds = (overview?.refunds || []).filter((r) => r.status === "requested");
  const settledRefunds = (overview?.refunds || []).filter((r) => r.status !== "requested");
  const activeProducts = (overview?.products || []).filter((p) => p.isActive);
  const inactiveProducts = (overview?.products || []).filter((p) => !p.isActive);
  const memberCount = (overview?.users || []).filter((u) => u.isMember).length;
  const paidToday = overview?.funnel.find((f) => f.key === "paid")?.today ?? 0;

  const grossRevenue = overview?.metrics.totalRevenueKrw ?? 0;
  const totalRefunded = overview?.metrics.totalRefundedKrw ?? 0;
  const totalApiCost = overview?.metrics.totalApiCostKrw ?? 0;
  const netRevenue = Math.max(0, grossRevenue - totalRefunded);
  const estMarginPct =
    netRevenue > 0 ? Math.max(0, Math.round(((netRevenue - totalApiCost) / netRevenue) * 100)) : null;

  const navItems: Array<{
    id: AdminSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string | number;
    badgeTone?: "amber" | "emerald" | "neutral";
  }> = [
    {
      id: "orders",
      label: "결제 · 환불",
      icon: Receipt,
      badge: pendingRefunds.length > 0 ? `대기 ${pendingRefunds.length}` : undefined,
      badgeTone: "amber",
    },
    {
      id: "users",
      label: "회원 · 수동 지급",
      icon: Users,
      badge: overview ? memberCount : undefined,
      badgeTone: "neutral",
    },
    {
      id: "products",
      label: "상품 · 가격",
      icon: Package,
      badge: overview ? activeProducts.length : undefined,
      badgeTone: "neutral",
    },
    {
      id: "coupons",
      label: "할인 쿠폰",
      icon: Ticket,
      badge: overview?.couponPolicy ? (overview.couponPolicy.enabled ? "ON" : "OFF") : undefined,
      badgeTone: overview?.couponPolicy?.enabled ? "emerald" : "neutral",
    },
    {
      id: "calls",
      label: "통화 · API 원가",
      icon: PhoneCall,
      badge: overview && overview.liveCalls.active > 0 ? `LIVE ${overview.liveCalls.active}` : undefined,
      badgeTone: "emerald",
    },
    { id: "funnel", label: "가입 · 결제 흐름", icon: TrendingUp },
    { id: "audit", label: "감사 로그", icon: FileText },
  ];

  // =========================================================================
  // 3. 인증된 관리자 와이드 대시보드 (PC 사이드바 + 모바일 반응형, select-text 허용)
  // =========================================================================
  return (
    <div className="flex-1 min-h-dvh w-full bg-[#070D19] text-[#F7F2E7] select-text lg:flex">
      {/* 좌측 고정 사이드바 (PC lg 이상) */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-white/[0.08] bg-[#0B1324] sticky top-0 h-dvh">
        <div className="px-5 py-5 border-b border-white/[0.08]">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-[#DFBC68]/15 border border-[#DFBC68]/35 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4 text-[#DFBC68]" />
            </span>
            <div>
              <div className="font-story text-base font-bold text-[#F7F2E7] leading-tight">
                Santa<span className="text-[#EDD18B]">Ring</span>
              </div>
              <div className="text-[11px] text-[#A9A391]">운영 백오피스</div>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="관리자 메뉴">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13px] font-medium transition cursor-pointer ${
                  active
                    ? "bg-[#DFBC68]/16 text-[#F7F2E7] border border-[#DFBC68]/35 font-semibold"
                    : "text-[#C9C1B0] hover:bg-white/[0.04] hover:text-[#F7F2E7] border border-transparent"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? "text-[#DFBC68]" : "text-[#A9A391]"}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums shrink-0 ${
                      item.badgeTone === "amber"
                        ? "bg-amber-400/20 text-amber-200 border border-amber-300/40"
                        : item.badgeTone === "emerald"
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40"
                        : "bg-white/[0.07] text-[#C9C1B0]"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/[0.08] space-y-1.5">
          <button
            type="button"
            onClick={() => router.push("/")}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-[#C9C1B0] hover:text-[#F7F2E7] hover:bg-white/[0.04] transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#DFBC68]" />
            <span>산타링 앱으로 이동</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-rose-300/85 hover:text-rose-200 hover:bg-rose-500/10 transition cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>관리자 로그아웃</span>
          </button>
        </div>
      </aside>

      {/* 우측 메인 작업 영역 */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* 상단 헤더 바 (모바일 + PC 공통) */}
        <header className="sticky top-0 z-20 bg-[#070D19]/92 backdrop-blur-md border-b border-white/[0.08] px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => router.push("/")}
                className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#111B2E] border border-white/10 text-xs text-[#F7F2E7] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>앱</span>
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-[#F7F2E7] truncate">
                  {SECTION_META[section].title}
                </h1>
                <p className="hidden sm:block text-xs text-[#A9A391] truncate">
                  {SECTION_META[section].subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* 데이터 구분 세그먼트 */}
              <div className="inline-flex items-center p-1 rounded-xl bg-[#111B2E] border border-white/10">
                {(
                  [
                    { id: "all", label: "전체" },
                    { id: "live", label: "실제 결제" },
                    { id: "test", label: "테스트" },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setDataFilter(f.id);
                      void loadOverview(f.id);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      dataFilter === f.id
                        ? "bg-[#DFBC68] text-[#0E1628]"
                        : "text-[#C9C1B0] hover:text-[#F7F2E7]"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => loadOverview(dataFilter)}
                disabled={refreshing}
                aria-label="데이터 새로고침"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#111B2E] hover:bg-[#17243D] border border-white/10 text-xs font-medium text-[#EDD18B] transition cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">새로고침</span>
              </button>

              <button
                type="button"
                onClick={handleLogout}
                aria-label="로그아웃"
                className="lg:hidden w-9 h-9 rounded-xl bg-[#111B2E] border border-white/10 flex items-center justify-center text-[#C9C1B0] cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 모바일 전용 가로 섹션 네비게이션 */}
          <div className="lg:hidden mt-3 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {navItems.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 flex items-center gap-1.5 cursor-pointer ${
                    active
                      ? "bg-[#DFBC68] text-[#0E1628]"
                      : "bg-[#111B2E] border border-white/10 text-[#C9C1B0]"
                  }`}
                >
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                        active ? "bg-[#0E1628]/15 text-[#0E1628]" : "bg-amber-400/20 text-amber-200"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </header>

        {/* 메인 컨텐츠 */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6">
          <div className="max-w-6xl mx-auto space-y-6">
            {/* 토스트 알림 */}
            {toast && (
              <div
                role="status"
                className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 px-4 py-3 text-xs sm:text-sm font-medium text-emerald-200 flex items-center justify-between gap-3"
              >
                <span>{toast}</span>
                <button
                  type="button"
                  onClick={() => setToast(null)}
                  className="text-emerald-200/70 hover:text-emerald-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* 환불 승인 대기 최우선 알림 배너 (다른 탭에 있을 때만 표시) */}
            {overview && pendingRefunds.length > 0 && section !== "orders" && (
              <div className="rounded-xl bg-amber-500/12 border border-amber-400/45 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs sm:text-sm text-amber-100">
                  <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
                  <span>
                    검토 대기 중인 환불 신청이 <strong className="text-amber-300">{pendingRefunds.length}건</strong>{" "}
                    있습니다.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSection("orders")}
                  className="px-3.5 py-1.5 rounded-lg bg-amber-300 hover:bg-amber-200 text-[#0E1628] text-xs font-bold cursor-pointer"
                >
                  바로 검토하기
                </button>
              </div>
            )}

            {/* 4칸 핵심 KPI 요약 바 */}
            {overview && (
              <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-2xl bg-[#111B2E] border border-white/[0.09] p-4 space-y-1">
                  <div className="text-xs text-[#A9A391]">순매출 (결제 − 환불)</div>
                  <div className="text-lg sm:text-xl font-bold text-[#EDD18B] tabular-nums">
                    {netRevenue.toLocaleString()}원
                  </div>
                  <div className="text-[11px] text-[#C9C1B0] tabular-nums">
                    승인 {grossRevenue.toLocaleString()}원 · 환불 {totalRefunded.toLocaleString()}원
                    {estMarginPct !== null ? ` · 마진 ~${estMarginPct}%` : ""}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSection("orders")}
                  className={`rounded-2xl p-4 space-y-1 text-left transition cursor-pointer border ${
                    pendingRefunds.length > 0
                      ? "bg-amber-500/10 border-amber-400/45 hover:bg-amber-500/15"
                      : "bg-[#111B2E] border-white/[0.09] hover:border-white/20"
                  }`}
                >
                  <div className="text-xs text-[#A9A391]">환불 승인 대기</div>
                  <div
                    className={`text-lg sm:text-xl font-bold tabular-nums ${
                      pendingRefunds.length > 0 ? "text-amber-300" : "text-[#F7F2E7]"
                    }`}
                  >
                    {pendingRefunds.length}건
                  </div>
                  <div className="text-[11px] text-[#C9C1B0]">
                    {pendingRefunds.length > 0 ? "클릭해 바로 승인 · 반려" : "처리 완료 환불 " + settledRefunds.length + "건"}
                  </div>
                </button>

                <div className="rounded-2xl bg-[#111B2E] border border-white/[0.09] p-4 space-y-1">
                  <div className="text-xs text-[#A9A391]">누적 통화 · 추정 API 원가</div>
                  <div className="text-lg sm:text-xl font-bold text-[#F7F2E7] tabular-nums">
                    {formatDurationKo(overview.metrics.totalCallSeconds)}
                  </div>
                  <div className="text-[11px] text-[#C9C1B0] tabular-nums">
                    지금 통화 중{" "}
                    <strong className={overview.liveCalls.active > 0 ? "text-emerald-300" : "text-[#F7F2E7]"}>
                      {overview.liveCalls.active}건
                    </strong>{" "}
                    · 원가 약 {totalApiCost.toLocaleString()}원
                  </div>
                </div>

                <div className="rounded-2xl bg-[#111B2E] border border-white/[0.09] p-4 space-y-1">
                  <div className="text-xs text-[#A9A391]">회원 · 오늘 결제</div>
                  <div className="text-lg sm:text-xl font-bold text-[#F7F2E7] tabular-nums">
                    {memberCount}명
                  </div>
                  <div className="text-[11px] text-[#C9C1B0] tabular-nums">
                    전체 세션 {overview.metrics.totalUsers} · 오늘 결제 완료{" "}
                    <strong className="text-[#EDD18B]">{paidToday}건</strong>
                  </div>
                </div>
              </section>
            )}

            {/* =================================================================
                섹션 1: 결제 · 환불 관리
               ================================================================= */}
            {overview && section === "orders" && (() => {
              const q = orderSearch.trim().toLowerCase();
              const filteredOrders = overview.orders.filter((o) => {
                if (orderStatusFilter === "paid" && o.status !== "paid") return false;
                if (orderStatusFilter === "refunded" && o.status !== "refunded") return false;
                if (orderStatusFilter === "other" && (o.status === "paid" || o.status === "refunded")) {
                  return false;
                }
                if (!q) return true;
                return (
                  o.orderNo.toLowerCase().includes(q) ||
                  o.userId.toLowerCase().includes(q) ||
                  (o.productSnapshot?.name || "").toLowerCase().includes(q)
                );
              });

              return (
                <div className="space-y-6">
                  {/* 1-A. 환불 승인 대기 큐 */}
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-bold text-[#F7F2E7] flex items-center gap-2">
                        <span>환불 승인 대기</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-bold tabular-nums ${
                            pendingRefunds.length > 0
                              ? "bg-amber-400/20 text-amber-200 border border-amber-300/40"
                              : "bg-white/[0.08] text-[#C9C1B0]"
                          }`}
                        >
                          {pendingRefunds.length}건
                        </span>
                      </h2>
                      <span className="text-xs text-[#A9A391]">
                        사용 내역 확인 후 1클릭 승인(토스 자동 취소) 또는 반려
                      </span>
                    </div>

                    {pendingRefunds.length === 0 ? (
                      <div className="rounded-2xl bg-[#111B2E]/70 border border-white/[0.08] px-4 py-5 text-xs text-[#A9A391]">
                        현재 검토 대기 중인 환불 신청이 없습니다.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                        {pendingRefunds.map((r) => {
                          const busy = refundBusyId === r.id;
                          const remSec = Number(r.remainingSeconds || 0);
                          const usedSec = Number(r.usedCallSeconds || 0);
                          return (
                            <article
                              key={r.id}
                              className="rounded-2xl bg-[#142038] border border-amber-400/45 p-4 space-y-3.5"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 space-y-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-sm font-bold text-[#F7F2E7]">
                                      {r.productName || r.orderNo || r.orderId}
                                    </span>
                                    {r.isTest && (
                                      <span className="px-1.5 py-0.5 rounded bg-slate-500/25 text-[10px] font-semibold text-slate-300">
                                        테스트
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-[#C9C1B0] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <button
                                      type="button"
                                      onClick={() => copyText(r.orderNo || r.orderId, "주문번호")}
                                      className="inline-flex items-center gap-1 font-mono text-[#EDD18B] hover:underline cursor-pointer"
                                    >
                                      <span>{r.orderNo || r.orderId}</span>
                                      <Copy className="w-3 h-3" />
                                    </button>
                                    <span>· 결제 {(r.orderAmount ?? r.amount).toLocaleString()}원</span>
                                    <span>· {formatKstShort(r.createdAt)}</span>
                                  </div>
                                  <div className="text-xs text-[#EDD18B]/90">
                                    계정: {r.userEmail || r.userId}
                                  </div>
                                </div>

                                <span className="px-2.5 py-1 rounded-full bg-amber-400/20 border border-amber-300/45 text-amber-200 text-xs font-bold tabular-nums shrink-0">
                                  예상 {r.amount.toLocaleString()}원
                                </span>
                              </div>

                              {/* 실사용 지표 4칸 */}
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl bg-[#0A1120] border border-white/[0.08] p-3 text-xs">
                                <div>
                                  <div className="text-[11px] text-[#A9A391]">남은 통화</div>
                                  <div className="font-bold text-[#F7F2E7] tabular-nums mt-0.5">
                                    {formatDurationKo(remSec)}
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[11px] text-[#A9A391]">누적 사용</div>
                                  <div className="font-bold text-[#F7F2E7] tabular-nums mt-0.5">
                                    {formatDurationKo(usedSec)}
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[11px] text-[#A9A391]">작성 편지</div>
                                  <div className="font-bold text-[#F7F2E7] tabular-nums mt-0.5">
                                    {r.writtenLettersCount ?? 0}통
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[11px] text-[#A9A391]">남은 편지</div>
                                  <div className="font-bold text-[#F7F2E7] tabular-nums mt-0.5">
                                    {r.remainingLetters ?? 0}통
                                  </div>
                                </div>
                              </div>

                              <div className="rounded-xl bg-[#0A1120]/70 border border-white/[0.06] px-3.5 py-2.5 text-xs text-[#F7F2E7]">
                                <span className="text-[#DFBC68] font-semibold mr-2">신청 사유</span>
                                {r.reason || "(미입력)"}
                              </div>

                              <input
                                type="text"
                                value={refundNotes[r.id] || ""}
                                onChange={(e) =>
                                  setRefundNotes((prev) => ({ ...prev, [r.id]: e.target.value }))
                                }
                                placeholder="관리자 메모 또는 반려 사유 (선택)"
                                className="w-full h-10 px-3 rounded-xl bg-[#080F1E] border border-white/15 text-xs text-[#F7F2E7] placeholder-[#A9A391]/55 focus:outline-none focus:border-[#DFBC68]"
                              />

                              <div className="grid grid-cols-3 gap-2">
                                <button
                                  type="button"
                                  disabled={Boolean(refundBusyId)}
                                  onClick={() => handleRefundReview(r.id, "approve", false)}
                                  className="h-10 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-200 font-bold text-xs cursor-pointer disabled:opacity-45"
                                >
                                  {busy ? "처리 중..." : "비례 승인"}
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(refundBusyId)}
                                  onClick={() => handleRefundReview(r.id, "approve", true)}
                                  className="h-10 rounded-xl bg-[#DFBC68]/20 hover:bg-[#DFBC68]/30 border border-[#DFBC68]/45 text-[#EDD18B] font-bold text-xs cursor-pointer disabled:opacity-45"
                                >
                                  전액 승인
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(refundBusyId)}
                                  onClick={() => handleRefundReview(r.id, "reject", false)}
                                  className="h-10 rounded-xl bg-rose-500/18 hover:bg-rose-500/28 border border-rose-400/40 text-rose-200 font-bold text-xs cursor-pointer disabled:opacity-45"
                                >
                                  반려
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* 1-B. 주문 / 결제 내역 (검색 + 상태 필터 + PC 테이블) */}
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <h2 className="text-sm font-bold text-[#F7F2E7]">
                        주문 · 결제 내역 ({filteredOrders.length})
                      </h2>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-[#A9A391] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={orderSearch}
                            onChange={(e) => setOrderSearch(e.target.value)}
                            placeholder="주문번호 · 상품명 · 사용자 ID"
                            className="h-9 pl-8 pr-3 w-52 sm:w-60 rounded-xl bg-[#111B2E] border border-white/10 text-xs text-[#F7F2E7] placeholder-[#A9A391]/55 focus:outline-none focus:border-[#DFBC68]"
                          />
                        </div>
                        <div className="inline-flex p-0.5 rounded-xl bg-[#111B2E] border border-white/10 text-xs">
                          {(
                            [
                              { id: "all", label: "전체" },
                              { id: "paid", label: "결제 완료" },
                              { id: "refunded", label: "환불" },
                              { id: "other", label: "대기·실패" },
                            ] as const
                          ).map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => setOrderStatusFilter(st.id)}
                              className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer ${
                                orderStatusFilter === st.id
                                  ? "bg-[#DFBC68]/20 text-[#EDD18B] font-semibold"
                                  : "text-[#A9A391] hover:text-[#F7F2E7]"
                              }`}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[#111B2E] border border-white/[0.09] overflow-hidden">
                      {filteredOrders.length === 0 ? (
                        <p className="p-6 text-center text-xs text-[#A9A391]">
                          조건에 맞는 주문 내역이 없습니다.
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs text-left border-collapse">
                            <thead>
                              <tr className="border-b border-white/[0.08] bg-[#0D1628] text-[#A9A391]">
                                <th className="py-3 px-4 font-semibold">시각 (KST)</th>
                                <th className="py-3 px-4 font-semibold">주문번호</th>
                                <th className="py-3 px-4 font-semibold">상품</th>
                                <th className="py-3 px-4 font-semibold text-right">금액</th>
                                <th className="py-3 px-4 font-semibold">상태</th>
                                <th className="py-3 px-4 font-semibold">구분</th>
                                <th className="py-3 px-4 font-semibold">사용자 ID</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/[0.06]">
                              {filteredOrders.map((o) => {
                                const meta = ORDER_STATUS_META[o.status] || {
                                  label: o.status,
                                  cls: "bg-white/10 text-[#C9C1B0] border-white/15",
                                };
                                return (
                                  <tr key={o.id} className="hover:bg-white/[0.025] transition">
                                    <td className="py-3 px-4 whitespace-nowrap text-[#C9C1B0] tabular-nums">
                                      {formatKstShort(o.createdAt)}
                                    </td>
                                    <td className="py-3 px-4 whitespace-nowrap">
                                      <button
                                        type="button"
                                        onClick={() => copyText(o.orderNo, "주문번호")}
                                        className="font-mono text-[#F7F2E7] hover:text-[#EDD18B] inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <span>{o.orderNo}</span>
                                        <Copy className="w-3 h-3 opacity-50" />
                                      </button>
                                    </td>
                                    <td className="py-3 px-4 text-[#F7F2E7] font-medium">
                                      {o.productSnapshot?.name || o.productId}
                                    </td>
                                    <td className="py-3 px-4 text-right font-bold text-[#EDD18B] tabular-nums whitespace-nowrap">
                                      {o.amount.toLocaleString()}원
                                    </td>
                                    <td className="py-3 px-4 whitespace-nowrap">
                                      <span
                                        className={`inline-flex px-2 py-0.5 rounded-full border text-[11px] font-semibold ${meta.cls}`}
                                      >
                                        {meta.label}
                                      </span>
                                    </td>
                                    <td className="py-3 px-4 whitespace-nowrap text-[#C9C1B0]">
                                      {o.isTest ? (
                                        <span className="text-slate-400">테스트 ({o.provider})</span>
                                      ) : (
                                        <span className="text-emerald-300 font-medium">실결제 ({o.provider})</span>
                                      )}
                                    </td>
                                    <td className="py-3 px-4 whitespace-nowrap">
                                      <button
                                        type="button"
                                        onClick={() => copyText(o.userId, "사용자 ID")}
                                        className="font-mono text-[11px] text-[#A9A391] hover:text-[#EDD18B] cursor-pointer"
                                      >
                                        {o.userId}
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </section>

                  {/* 1-C. 처리 완료 · 반려 환불 내역 */}
                  {settledRefunds.length > 0 && (
                    <section className="space-y-2.5">
                      <h2 className="text-sm font-bold text-[#F7F2E7]">
                        처리 완료 · 반려 환불 ({settledRefunds.length})
                      </h2>
                      <div className="rounded-2xl bg-[#111B2E] border border-white/[0.09] divide-y divide-white/[0.06]">
                        {settledRefunds.map((r) => (
                          <div
                            key={r.id}
                            className="p-3.5 sm:px-4 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                    r.status === "completed"
                                      ? "bg-rose-500/15 text-rose-300 border-rose-400/35"
                                      : "bg-slate-500/15 text-slate-300 border-slate-400/25"
                                  }`}
                                >
                                  {r.status === "completed" ? "환불 완료" : "반려됨"}
                                </span>
                                <span className="font-mono font-semibold text-[#F7F2E7]">
                                  {r.orderNo || r.orderId}
                                </span>
                                <span className="text-[#A9A391]">{formatKstShort(r.updatedAt)}</span>
                              </div>
                              <p className="text-[#C9C1B0]">{r.reason}</p>
                            </div>
                            <span
                              className={`font-bold tabular-nums shrink-0 ${
                                r.status === "completed" ? "text-rose-300" : "text-[#A9A391]"
                              }`}
                            >
                              {r.status === "completed"
                                ? `-${r.amount.toLocaleString()}원 (${formatDurationKo(r.revokedSeconds)} 회수)`
                                : "결제 유지"}
                            </span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* 1-D. 구독 현황 (실제 구독 데이터가 있을 때만 노출) */}
                  {overview.subscriptions.length > 0 && (
                    <section className="space-y-2.5">
                      <h2 className="text-sm font-bold text-[#F7F2E7]">
                        정기 구독 현황 ({overview.subscriptions.length})
                      </h2>
                      <div className="rounded-2xl bg-[#111B2E] border border-white/[0.09] divide-y divide-white/[0.06]">
                        {overview.subscriptions.map((s) => (
                          <div key={s.id} className="p-3.5 flex flex-wrap justify-between gap-2 text-xs">
                            <div>
                              <span className="font-semibold text-[#F7F2E7]">
                                {s.productName || s.productId}
                              </span>
                              <span className="text-[#A9A391] ml-2 font-mono">{s.userId}</span>
                            </div>
                            <div className="text-[#EDD18B]">
                              {s.status} · 만료 {s.currentPeriodEnd.slice(0, 10)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              );
            })()}

            {/* =================================================================
                섹션 2: 회원 · 체험단/CS 원클릭 수동 지급
               ================================================================= */}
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
                <div className="grid grid-cols-1 xl:grid-cols-[380px_1fr] gap-5 items-start">
                  {/* 좌측(PC) / 상단(모바일): 원클릭 수동 지급 패널 */}
                  <form
                    onSubmit={handleManualGrant}
                    className="rounded-2xl bg-[#111B2E] border border-[#DFBC68]/35 p-5 space-y-4 xl:sticky xl:top-24"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-bold text-[#EDD18B] flex items-center gap-2">
                        <Gift className="w-4 h-4 text-[#DFBC68]" />
                        <span>체험단 · CS 이용권 지급</span>
                      </h2>
                      <span className="text-[11px] text-[#A9A391]">유효 90일</span>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#C9C1B0]">대상 회원</label>
                      <input
                        type="text"
                        value={grantLookup}
                        onChange={(e) => setGrantLookup(e.target.value)}
                        placeholder="이메일 또는 usr_... ID (오른쪽 목록에서 선택)"
                        className="w-full h-10 px-3 rounded-xl bg-[#080F1E] border border-white/15 text-xs text-[#F7F2E7] placeholder-[#A9A391]/50 focus:outline-none focus:border-[#DFBC68]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#C9C1B0]">지급 패키지</label>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            { id: "5m", label: "+5분권", sub: "편지 1통 · 임명장" },
                            { id: "10m", label: "+10분권", sub: "이브 특전 · 편지 2통" },
                            { id: "30m", label: "+30분권", sub: "육아영상 6종 · 편지 3통" },
                            { id: "custom", label: "직접 입력", sub: "분 · 편지 자유 지정" },
                          ] as const
                        ).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setGrantPreset(p.id)}
                            className={`rounded-xl p-2.5 text-left border transition cursor-pointer ${
                              grantPreset === p.id
                                ? "bg-[#DFBC68] border-[#DFBC68] text-[#0E1628]"
                                : "bg-[#080F1E] border-white/10 text-[#C9C1B0] hover:border-[#DFBC68]/40"
                            }`}
                          >
                            <div className="text-xs font-bold leading-tight">{p.label}</div>
                            <div
                              className={`text-[10.5px] mt-0.5 leading-tight ${
                                grantPreset === p.id ? "text-[#0E1628]/80" : "text-[#A9A391]"
                              }`}
                            >
                              {p.sub}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {grantPreset === "custom" && (
                      <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                        <label className="space-y-1">
                          <span className="text-[11px] text-[#C9C1B0]">추가 분</span>
                          <input
                            type="number"
                            min={0}
                            max={600}
                            value={grantMinutes}
                            onChange={(e) => setGrantMinutes(e.target.value)}
                            className="w-full h-9 px-2.5 rounded-lg bg-[#080F1E] border border-white/15 text-xs text-[#F7F2E7]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] text-[#C9C1B0]">편지 (통)</span>
                          <input
                            type="number"
                            min={0}
                            max={50}
                            value={grantLetters}
                            onChange={(e) => setGrantLetters(e.target.value)}
                            className="w-full h-9 px-2.5 rounded-lg bg-[#080F1E] border border-white/15 text-xs text-[#F7F2E7]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] text-[#C9C1B0]">편지지 등급</span>
                          <select
                            value={grantRank}
                            onChange={(e) => setGrantRank(Number(e.target.value))}
                            className="w-full h-9 px-1.5 rounded-lg bg-[#080F1E] border border-white/15 text-xs text-[#F7F2E7]"
                          >
                            <option value={0}>클래식</option>
                            <option value={1}>황금 (10분)</option>
                            <option value={2}>오로라 (30분)</option>
                          </select>
                        </label>
                        <label className="col-span-3 flex items-center gap-2 text-xs text-[#F7F2E7] pt-1">
                          <input
                            type="checkbox"
                            checked={grantPremium}
                            onChange={(e) => setGrantPremium(e.target.checked)}
                            className="accent-[#DFBC68]"
                          />
                          <span>이브 스페셜 산타 추적 특전 포함</span>
                        </label>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#C9C1B0]">지급 사유 (감사 로그 기록)</label>
                      <input
                        type="text"
                        value={grantReason}
                        onChange={(e) => setGrantReason(e.target.value)}
                        placeholder="예: 맘카페 체험단 지급, 통화 장애 보상"
                        className="w-full h-10 px-3 rounded-xl bg-[#080F1E] border border-white/15 text-xs text-[#F7F2E7] placeholder-[#A9A391]/50 focus:outline-none focus:border-[#DFBC68]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={grantBusy}
                      className="w-full h-11 rounded-xl bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] text-xs font-bold transition cursor-pointer disabled:opacity-50"
                    >
                      {grantBusy ? "지급 처리 중..." : "이용권 즉시 지급하기"}
                    </button>
                  </form>

                  {/* 우측(PC) / 하단(모바일): 회원 목록 테이블 */}
                  <div className="space-y-3 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-bold text-[#F7F2E7]">
                        회원 · 사용자 목록 ({filteredUsers.length})
                      </h2>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[#A9A391] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={userSearch}
                          onChange={(e) => setUserSearch(e.target.value)}
                          placeholder="이메일 · 사용자 ID 검색"
                          className="h-9 pl-8 pr-3 w-56 sm:w-64 rounded-xl bg-[#111B2E] border border-white/10 text-xs text-[#F7F2E7] placeholder-[#A9A391]/55 focus:outline-none focus:border-[#DFBC68]"
                        />
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[#111B2E] border border-white/[0.09] overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead>
                            <tr className="border-b border-white/[0.08] bg-[#0D1628] text-[#A9A391]">
                              <th className="py-3 px-4 font-semibold">계정 (이메일 / ID)</th>
                              <th className="py-3 px-4 font-semibold text-right">잔여 통화</th>
                              <th className="py-3 px-4 font-semibold text-right">편지</th>
                              <th className="py-3 px-4 font-semibold">등급</th>
                              <th className="py-3 px-4 font-semibold text-right">지급 선택</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/[0.06]">
                            {filteredUsers.map((u) => (
                              <tr key={u.id} className="hover:bg-white/[0.025] transition">
                                <td className="py-3 px-4">
                                  <div className="font-semibold text-[#F7F2E7]">
                                    {u.email || <span className="text-[#A9A391] font-normal">비회원 게스트</span>}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => copyText(u.id, "사용자 ID")}
                                    className="font-mono text-[11px] text-[#A9A391] hover:text-[#EDD18B] cursor-pointer"
                                  >
                                    {u.id}
                                  </button>
                                </td>
                                <td className="py-3 px-4 text-right font-bold text-[#EDD18B] tabular-nums whitespace-nowrap">
                                  {formatDurationKo(u.availableSeconds)}
                                </td>
                                <td className="py-3 px-4 text-right tabular-nums text-[#F7F2E7] whitespace-nowrap">
                                  {u.availableLetters}통
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap">
                                  {u.letterThemeRank >= 2 ? (
                                    <span className="px-2 py-0.5 rounded-full bg-[#DFBC68]/20 border border-[#DFBC68]/45 text-[#EDD18B] text-[11px] font-semibold">
                                      30분 · 육아영상
                                    </span>
                                  ) : u.hasPremiumContent ? (
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[11px] font-semibold">
                                      이브 프리미엄
                                    </span>
                                  ) : (
                                    <span className="text-[#A9A391]">일반</span>
                                  )}
                                </td>
                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setGrantLookup(u.email || u.id);
                                      showToast(`대상 선택됨: ${u.email || u.id}`);
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-[#DFBC68]/15 hover:bg-[#DFBC68]/25 border border-[#DFBC68]/40 text-[11px] font-bold text-[#EDD18B] cursor-pointer"
                                  >
                                    지급 선택
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* =================================================================
                섹션 3: 상품 · 가격 관리 (판매 중 강조 + 판매 중지 접기)
               ================================================================= */}
            {/* =============================================================== */}
            {/* 섹션 3-2: 신규 가입 할인 쿠폰 설정 및 발급 내역                      */}
            {/* =============================================================== */}
            {overview && section === "coupons" && (
              <div className="space-y-5">
                {/* 쿠폰 발급 현황 KPI 4칸 */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    {
                      label: "전체 발급 쿠폰",
                      value: `${(overview.couponStats?.total ?? 0).toLocaleString()}건`,
                      sub: overview.couponPolicy?.enabled ? "신규 가입 자동 발급 켜짐" : "자동 발급 꺼짐",
                      tone: "text-[#EDD18B]",
                    },
                    {
                      label: "사용 가능",
                      value: `${(overview.couponStats?.available ?? 0).toLocaleString()}건`,
                      sub: "결제 시 즉시 적용 가능",
                      tone: "text-emerald-300",
                    },
                    {
                      label: "결제 사용 완료",
                      value: `${(overview.couponStats?.used ?? 0).toLocaleString()}건`,
                      sub: "실제 할인 결제 반영",
                      tone: "text-sky-300",
                    },
                    {
                      label: "기간 만료",
                      value: `${(overview.couponStats?.expired ?? 0).toLocaleString()}건`,
                      sub: "유효기간 경과",
                      tone: "text-[#A9A391]",
                    },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="rounded-2xl bg-[#111B2E] border border-white/[0.08] p-4 space-y-1"
                    >
                      <div className="text-[11px] font-medium text-[#A9A391]">{stat.label}</div>
                      <div className={`text-xl font-bold tabular-nums ${stat.tone}`}>{stat.value}</div>
                      <div className="text-[11px] text-[#C9C1B0]/80">{stat.sub}</div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                  {/* 좌측: 신규 가입 쿠폰 정책 설정 + 테스트 수동 발급 */}
                  <div className="xl:col-span-5 space-y-5">
                    <form
                      onSubmit={handleSaveCouponPolicy}
                      className="rounded-2xl bg-[#111B2E] border border-[#DFBC68]/25 p-5 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h2 className="text-sm font-bold text-[#F7F2E7] flex items-center gap-2">
                            <Ticket className="w-4 h-4 text-[#DFBC68]" />
                            <span>신규 가입 자동 발급 쿠폰 설정</span>
                          </h2>
                          <p className="text-[11px] text-[#A9A391] mt-1 leading-relaxed">
                            활성화하면 카카오·구글·이메일로 최초 가입하는 회원 계정에 1회 자동 발급됩니다.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={couponEnabled}
                          onClick={() => setCouponEnabled((v) => !v)}
                          className={`shrink-0 relative inline-flex h-7 w-12 items-center rounded-full transition cursor-pointer ${
                            couponEnabled ? "bg-emerald-500" : "bg-white/15"
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                              couponEnabled ? "translate-x-6" : "translate-x-1"
                            }`}
                          />
                        </button>
                      </div>

                      <div className="rounded-xl bg-[#080F1E] border border-white/10 px-3.5 py-2.5 flex items-center justify-between text-xs">
                        <span className="text-[#C9C1B0]">현재 자동 발급 상태</span>
                        <span
                          className={`font-bold ${
                            couponEnabled ? "text-emerald-300" : "text-[#A9A391]"
                          }`}
                        >
                          {couponEnabled ? "켜짐 (신규 가입 시 즉시 발급)" : "꺼짐 (발급 중단)"}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-[#C9C1B0]">쿠폰명</label>
                        <input
                          type="text"
                          required
                          maxLength={50}
                          value={couponName}
                          onChange={(e) => setCouponName(e.target.value)}
                          placeholder="예: 신규 가입 환영 15% 할인 쿠폰"
                          className="w-full h-10 px-3 rounded-xl bg-[#080F1E] border border-white/15 text-xs text-[#F7F2E7] placeholder-[#A9A391]/50 focus:outline-none focus:border-[#DFBC68]"
                        />
                        <p className="text-[11px] text-[#A9A391]">
                          이름의 &lsquo;크리스마스&rsquo;는 1~2월에 &lsquo;설날&rsquo;로 자동으로 바뀌고, 3~10월에는 빠져요.
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-[#C9C1B0]">할인율 (%)</label>
                          <div className="relative">
                            <input
                              type="number"
                              required
                              min={1}
                              max={90}
                              value={couponDiscount}
                              onChange={(e) => setCouponDiscount(e.target.value)}
                              className="w-full h-10 pl-3 pr-8 rounded-xl bg-[#080F1E] border border-white/15 text-xs font-semibold text-[#F7F2E7] tabular-nums focus:outline-none focus:border-[#DFBC68]"
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#A9A391]">
                              %
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {[5, 10, 15, 20, 30].map((pct) => (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => setCouponDiscount(String(pct))}
                                className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold cursor-pointer border transition ${
                                  Number(couponDiscount) === pct
                                    ? "bg-[#DFBC68] text-[#0E1628] border-[#DFBC68]"
                                    : "bg-[#080F1E] text-[#C9C1B0] border-white/10 hover:border-[#DFBC68]/40"
                                }`}
                              >
                                {pct}%
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-[#C9C1B0]">
                            사용 가능 기간 (발급 후 일수)
                          </label>
                          <div className="relative">
                            <input
                              type="number"
                              required
                              min={1}
                              max={365}
                              value={couponValidDays}
                              onChange={(e) => setCouponValidDays(e.target.value)}
                              className="w-full h-10 pl-3 pr-8 rounded-xl bg-[#080F1E] border border-white/15 text-xs font-semibold text-[#F7F2E7] tabular-nums focus:outline-none focus:border-[#DFBC68]"
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#A9A391]">
                              일
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {[3, 7, 14, 30].map((days) => (
                              <button
                                key={days}
                                type="button"
                                onClick={() => setCouponValidDays(String(days))}
                                className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold cursor-pointer border transition ${
                                  Number(couponValidDays) === days
                                    ? "bg-[#DFBC68] text-[#0E1628] border-[#DFBC68]"
                                    : "bg-[#080F1E] text-[#C9C1B0] border-white/10 hover:border-[#DFBC68]/40"
                                }`}
                              >
                                {days}일
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* 현재 판매 상품 기준 실시간 할인 금액 미리보기 */}
                      {activeProducts.filter((p) => SHOW_SUBSCRIPTIONS || p.productType !== "subscription").length > 0 && (
                        <div className="rounded-xl bg-[#080F1E] border border-white/10 p-3 space-y-2">
                          <div className="text-[11px] font-semibold text-[#EDD18B]">
                            현재 판매 상품 적용 시 예상 결제 금액 ({Math.min(90, Math.max(1, Number(couponDiscount) || 0))}% 할인)
                          </div>
                          <div className="space-y-1.5">
                            {activeProducts
                              .filter((p) => SHOW_SUBSCRIPTIONS || p.productType !== "subscription")
                              .map((p) => {
                              const calc = calculateCouponDiscount(
                                p.priceAmount,
                                Number(couponDiscount) || 0
                              );
                              return (
                                <div
                                  key={p.id}
                                  className="flex items-center justify-between gap-2 text-xs"
                                >
                                  <span className="text-[#C9C1B0] truncate">{p.name}</span>
                                  <span className="tabular-nums shrink-0">
                                    <span className="text-[#A9A391] line-through mr-1.5">
                                      {p.priceAmount.toLocaleString()}원
                                    </span>
                                    <span className="font-bold text-[#F7F2E7]">
                                      {calc.finalAmount.toLocaleString()}원
                                    </span>
                                    <span className="text-[10.5px] text-emerald-300 ml-1">
                                      (-{calc.discountAmount.toLocaleString()}원)
                                    </span>
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={couponSaving}
                        className="w-full h-11 rounded-xl bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] text-xs font-bold transition cursor-pointer disabled:opacity-50"
                      >
                        {couponSaving ? "저장 중..." : "신규 가입 쿠폰 설정 저장"}
                      </button>
                    </form>

                    {/* 특정 회원 쿠폰 수동 발급 (기존 계정 결제 테스트 · CS 보상용) */}
                    <form
                      onSubmit={handleManualIssueCoupon}
                      className="rounded-2xl bg-[#111B2E] border border-white/[0.08] p-5 space-y-3"
                    >
                      <div>
                        <h3 className="text-xs font-bold text-[#F7F2E7]">
                          개별 회원 쿠폰 수동 발급 (테스트 · CS용)
                        </h3>
                        <p className="text-[11px] text-[#A9A391] mt-0.5">
                          위에서 입력한 쿠폰명·할인율·기간으로 기존 회원에게 즉시 쿠폰을 발급합니다.
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={couponIssueLookup}
                          onChange={(e) => setCouponIssueLookup(e.target.value)}
                          placeholder="회원 이메일 또는 user ID"
                          className="flex-1 h-10 px-3 rounded-xl bg-[#080F1E] border border-white/15 text-xs text-[#F7F2E7] placeholder-[#A9A391]/50 focus:outline-none focus:border-[#DFBC68]"
                        />
                        <button
                          type="submit"
                          disabled={couponIssuing}
                          className="px-4 h-10 rounded-xl bg-[#DFBC68]/20 hover:bg-[#DFBC68]/30 border border-[#DFBC68]/45 text-[#F2DA9A] text-xs font-bold transition cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          {couponIssuing ? "발급 중..." : "즉시 발급"}
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* 우측: 최근 발급된 쿠폰 목록 테이블 */}
                  <div className="xl:col-span-7 space-y-3 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-bold text-[#F7F2E7]">
                        최근 발급 쿠폰 내역 ({overview.recentCoupons?.length ?? 0})
                      </h2>
                      <span className="text-[11px] text-[#A9A391]">최근 60건</span>
                    </div>

                    <div className="rounded-2xl bg-[#111B2E] border border-white/[0.08] overflow-x-auto">
                      {(overview.recentCoupons || []).length === 0 ? (
                        <div className="p-8 text-center text-xs text-[#A9A391]">
                          아직 발급된 쿠폰이 없습니다. 신규 가입 자동 발급을 켜거나 왼쪽에서 테스트 발급해 보세요.
                        </div>
                      ) : (
                        <table className="w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="border-b border-white/[0.08] text-[11px] text-[#A9A391]">
                              <th className="py-3 px-4 font-medium">회원</th>
                              <th className="py-3 px-3 font-medium">쿠폰명</th>
                              <th className="py-3 px-3 font-medium">할인</th>
                              <th className="py-3 px-3 font-medium">상태</th>
                              <th className="py-3 px-4 font-medium">발급 / 만료</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/[0.05]">
                            {(overview.recentCoupons || []).map((c) => {
                              const statusBadge =
                                c.status === "available"
                                  ? {
                                      label: "사용 가능",
                                      cls: "bg-emerald-500/15 text-emerald-300 border-emerald-400/35",
                                    }
                                  : c.status === "used"
                                  ? {
                                      label: "사용 완료",
                                      cls: "bg-sky-500/15 text-sky-300 border-sky-400/35",
                                    }
                                  : c.status === "expired"
                                  ? {
                                      label: "만료됨",
                                      cls: "bg-slate-500/15 text-slate-300 border-slate-400/25",
                                    }
                                  : {
                                      label: "회수됨",
                                      cls: "bg-rose-500/15 text-rose-300 border-rose-400/35",
                                    };
                              return (
                                <tr key={c.id} className="hover:bg-white/[0.02]">
                                  <td className="py-3 px-4 align-top">
                                    <div className="font-medium text-[#F7F2E7] max-w-[160px] truncate">
                                      {c.userEmail || c.userId}
                                    </div>
                                    <div className="text-[10.5px] text-[#A9A391]">
                                      {c.sourceType === "signup_welcome" ? "신규 가입 자동" : "관리자 수동"}
                                    </div>
                                  </td>
                                  <td className="py-3 px-3 align-top text-[#F7F2E7]/90">
                                    {c.couponName}
                                  </td>
                                  <td className="py-3 px-3 align-top font-bold text-[#EDD18B] tabular-nums">
                                    {c.discountPercent}%
                                  </td>
                                  <td className="py-3 px-3 align-top">
                                    <span
                                      className={`inline-flex px-2 py-0.5 rounded-full text-[10.5px] font-semibold border whitespace-nowrap ${statusBadge.cls}`}
                                    >
                                      {statusBadge.label}
                                    </span>
                                  </td>
                                  <td className="py-3 px-4 align-top text-[11px] text-[#C9C1B0] tabular-nums whitespace-nowrap">
                                    <div>발급 {formatKstShort(c.issuedAt)}</div>
                                    <div className="text-[#A9A391]">만료 {formatKstShort(c.expiresAt)}</div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {overview && section === "products" && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[#F7F2E7]">
                    현재 판매 중인 상품 ({activeProducts.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() =>
                      setEditing({
                        code: `CUSTOM_${Date.now().toString().slice(-4)}`,
                        name: "",
                        subtitle: "",
                        productType: "one_time_time",
                        priceAmount: 5900,
                        priceStatus: "confirmed",
                        grantSeconds: 300,
                        grantCallCount: 0,
                        validityDays: "90",
                        billingCycle: "none",
                        seasonEndAt: "",
                        premiumContent: false,
                        termsSummary: "일회성 결제 · 미사용 시 7일 내 전액 환불",
                        isActive: true,
                      })
                    }
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] text-xs font-bold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>새 상품 등록</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {activeProducts.map((p) => (
                    <article
                      key={p.id}
                      className="rounded-2xl bg-[#111B2E] border border-[#DFBC68]/25 p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[11px] font-semibold">
                            판매 중
                          </span>
                          <span className="text-[11px] text-[#A9A391]">
                            {PRODUCT_TYPE_LABELS[p.productType] || p.productType}
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-[#F7F2E7]">{p.name}</h3>
                        <p className="text-xs text-[#C9C1B0]">{p.subtitle}</p>
                        <div className="pt-1 flex items-baseline justify-between">
                          <span className="text-xl font-bold text-[#EDD18B] tabular-nums">
                            {p.priceAmount.toLocaleString()}원
                          </span>
                          <span className="text-xs text-[#C9C1B0] tabular-nums">
                            {Math.floor(p.grantSeconds / 60)}분 · 편지 {p.grantLetterCount}통
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-[#A9A391]">
                          {p.code} · 유효 {p.validityDays ?? "-"}일
                        </p>
                      </div>

                      <div className="flex gap-2 pt-2 border-t border-white/[0.07]">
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
                          className="flex-1 h-9 rounded-xl bg-[#080F1E] hover:bg-[#16233D] border border-white/15 text-xs font-semibold text-[#F7F2E7] cursor-pointer"
                        >
                          가격 · 시간 수정
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleProductActive(p)}
                          className="px-3 h-9 rounded-xl bg-[#080F1E] hover:bg-rose-500/15 border border-white/15 text-xs font-medium text-rose-300 cursor-pointer"
                        >
                          중지
                        </button>
                      </div>
                    </article>
                  ))}
                </div>

                {/* 판매 중지된 구 상품 접기 토글 */}
                {inactiveProducts.length > 0 && (
                  <div className="space-y-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowInactiveProducts((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A9A391] hover:text-[#F7F2E7] cursor-pointer"
                    >
                      {showInactiveProducts ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                      <span>판매 중지 상품 {showInactiveProducts ? "숨기기" : `보기 (${inactiveProducts.length}개)`}</span>
                    </button>

                    {showInactiveProducts && (
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                        {inactiveProducts.map((p) => (
                          <div
                            key={p.id}
                            className="rounded-2xl bg-[#111B2E]/60 border border-white/[0.07] p-4 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[#C9C1B0] truncate">{p.name}</div>
                              <div className="text-[11px] text-[#A9A391] mt-0.5 tabular-nums">
                                {p.priceAmount.toLocaleString()}원 · {Math.floor(p.grantSeconds / 60)}분 · {p.code}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleProductActive(p)}
                              className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-[#DFBC68]/20 border border-white/10 text-[11px] font-semibold text-[#EDD18B] shrink-0 cursor-pointer"
                            >
                              재활성화
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* =================================================================
                섹션 4: 통화 · API 원가 추적
               ================================================================= */}
            {overview && section === "calls" && (
              <div className="space-y-4">
                <div className="rounded-2xl bg-[#111B2E] border border-[#DFBC68]/30 px-4 py-3.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                  <span className="text-[#C9C1B0]">현재 실시간 동시 통화 (전체 사용자)</span>
                  <span className="font-bold text-[#EDD18B] tabular-nums">
                    {overview.liveCalls.active}건 · 동시 상한{" "}
                    {overview.liveCalls.max === null ? "미설정 (무제한)" : `${overview.liveCalls.max}건`}
                  </span>
                </div>

                {/* 통화 품질: 오늘 · 7일 · 14일 */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                  <div className="lg:col-span-2 rounded-2xl bg-[#111B2E] border border-white/[0.09] overflow-hidden">
                    <h3 className="px-4 pt-4 pb-3 text-sm font-bold text-[#F7F2E7]">통화 품질</h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse tabular-nums">
                        <thead>
                          <tr className="border-y border-white/[0.08] bg-[#0D1628] text-[#A9A391]">
                            <th className="py-3 px-4 font-semibold">지표</th>
                            <th className="py-3 px-3 font-semibold text-right">오늘</th>
                            <th className="py-3 px-3 font-semibold text-right">7일</th>
                            <th className="py-3 px-4 font-semibold text-right">14일</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {(
                            [
                              ["통화 시도", (q) => `${q.attempts.toLocaleString()}건`],
                              ["대화 시작", (q) => `${q.started.toLocaleString()}건`],
                              [
                                "첫 목소리까지 (중앙값)",
                                (q) =>
                                  q.firstVoiceMedianSec === null
                                    ? "기록 없음"
                                    : `${q.firstVoiceMedianSec}초 (${q.firstVoiceSamples.toLocaleString()}건)`,
                              ],
                              [
                                "1분 안에 끝난 대화",
                                (q) =>
                                  q.shortCallPercent === null
                                    ? "기록 없음"
                                    : `${q.shortCallPercent}% (${q.shortCalls.toLocaleString()}/${q.finished.toLocaleString()}건)`,
                              ],
                              ["산타 미응답", (q) => `${q.noAnswer.toLocaleString()}건`],
                            ] as Array<[string, (q: CallQualityPeriod) => string]>
                          ).map(([label, format]) => (
                            <tr key={label}>
                              <td className="py-3 px-4 text-[#C9C1B0]">{label}</td>
                              <td className="py-3 px-3 text-right font-bold text-[#F7F2E7] whitespace-nowrap">
                                {format(overview.callQuality.today)}
                              </td>
                              <td className="py-3 px-3 text-right text-[#F7F2E7] whitespace-nowrap">
                                {format(overview.callQuality.last7)}
                              </td>
                              <td className="py-3 px-4 text-right text-[#C9C1B0] whitespace-nowrap">
                                {format(overview.callQuality.last14)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="px-4 py-3 border-t border-white/[0.06] text-[11px] text-[#A9A391]">
                      1분 안에 끝난 대화에서 통화 시간이 다 돼 끝난 경우는 뺐어요.
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#111B2E] border border-white/[0.09] p-4">
                    <h3 className="text-sm font-bold text-[#F7F2E7]">종료 이유 (14일)</h3>
                    {overview.callQuality.endReasons.length === 0 ? (
                      <p className="mt-3 text-xs text-[#A9A391]">기록 없음</p>
                    ) : (
                      <ul className="mt-3 space-y-2 text-xs">
                        {overview.callQuality.endReasons.map((r) => (
                          <li key={r.reason} className="flex items-baseline justify-between gap-3">
                            <span className="min-w-0 break-words text-[#C9C1B0]">{formatEndReason(r.reason)}</span>
                            <span className="shrink-0 font-bold text-[#F7F2E7] tabular-nums">
                              {r.count.toLocaleString()}건
                            </span>
                          </li>
                        ))}
                        {(() => {
                          const shown = overview.callQuality.endReasons.reduce((acc, r) => acc + r.count, 0);
                          const rest = overview.callQuality.endReasonTotal - shown;
                          return rest > 0 ? (
                            <li className="flex items-baseline justify-between gap-3 text-[#A9A391]">
                              <span>그 밖의 이유</span>
                              <span className="tabular-nums">{rest.toLocaleString()}건</span>
                            </li>
                          ) : null;
                        })()}
                      </ul>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl bg-[#111B2E] border border-white/[0.09] overflow-hidden">
                  {overview.callSessions.length === 0 ? (
                    <p className="p-6 text-center text-xs text-[#A9A391]">통화 기록이 없습니다.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="border-b border-white/[0.08] bg-[#0D1628] text-[#A9A391]">
                            <th className="py-3 px-4 font-semibold">시각 (KST)</th>
                            <th className="py-3 px-4 font-semibold">엔진</th>
                            <th className="py-3 px-4 font-semibold">상태</th>
                            <th className="py-3 px-4 font-semibold text-right">과금 시간</th>
                            <th className="py-3 px-4 font-semibold text-right">추정 원가</th>
                            <th className="py-3 px-4 font-semibold">종료 사유</th>
                            <th className="py-3 px-4 font-semibold">사용자 ID</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {overview.callSessions.map((c) => {
                            const st = CALL_STATUS_META[c.status] || {
                              label: c.status,
                              cls: "bg-white/10 text-[#C9C1B0] border-white/15",
                            };
                            return (
                              <tr key={c.id} className="hover:bg-white/[0.025] transition">
                                <td className="py-3 px-4 whitespace-nowrap text-[#C9C1B0] tabular-nums">
                                  {formatKstShort(c.createdAt)}
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap font-mono font-semibold text-[#F7F2E7]">
                                  {c.avatarProvider.toUpperCase()}
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap">
                                  <span
                                    className={`inline-flex px-2 py-0.5 rounded-full border text-[11px] font-semibold ${st.cls}`}
                                  >
                                    {st.label}
                                  </span>
                                </td>
                                <td className="py-3 px-4 text-right font-bold text-[#F7F2E7] tabular-nums whitespace-nowrap">
                                  {formatDurationKo(c.billedSeconds)}
                                </td>
                                <td className="py-3 px-4 text-right font-semibold text-[#EDD18B] tabular-nums whitespace-nowrap">
                                  {c.estimatedApiCostKrw.toLocaleString()}원
                                </td>
                                <td className="py-3 px-4 text-[#C9C1B0]">
                                  {c.endReason ? formatEndReason(c.endReason) : "진행/발급"}
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-[#A9A391]">
                                  {c.userId}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* =================================================================
                섹션 5: 가입 · 결제 흐름 (시각적 막대 그래프 + 전환율)
               ================================================================= */}
            {overview && section === "funnel" && (() => {
              const maxLast7 = Math.max(1, ...overview.funnel.map((x) => x.last7));
              const visits7 = overview.funnel.find((x) => x.key === "visit")?.last7 || 0;
              return (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-[#111B2E] border border-white/[0.09] overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse tabular-nums">
                        <thead>
                          <tr className="border-b border-white/[0.08] bg-[#0D1628] text-[#A9A391]">
                            <th className="py-3 px-4 font-semibold">단계</th>
                            <th className="py-3 px-4 font-semibold w-48 hidden sm:table-cell">7일 흐름</th>
                            <th className="py-3 px-3 font-semibold text-right">오늘</th>
                            <th className="py-3 px-3 font-semibold text-right">어제</th>
                            <th className="py-3 px-3 font-semibold text-right">7일</th>
                            <th className="py-3 px-3 font-semibold text-right">방문 대비</th>
                            <th className="py-3 px-4 font-semibold text-right">14일</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {overview.funnel.map((f) => {
                            const barPct = Math.round((f.last7 / maxLast7) * 100);
                            const vsVisit =
                              visits7 > 0 ? `${((f.last7 / visits7) * 100).toFixed(1)}%` : "-";
                            return (
                              <tr key={f.key} className="hover:bg-white/[0.025]">
                                <td className="py-3 px-4 font-medium text-[#F7F2E7] whitespace-nowrap">
                                  {f.label}
                                </td>
                                <td className="py-3 px-4 hidden sm:table-cell">
                                  <div className="h-2 rounded-full bg-white/[0.07] overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-gradient-to-r from-[#B88E34] to-[#EDD18B]"
                                      style={{ width: `${Math.max(f.last7 > 0 ? 4 : 0, barPct)}%` }}
                                    />
                                  </div>
                                </td>
                                <td className="py-3 px-3 text-right text-[#F7F2E7]">{f.today}</td>
                                <td className="py-3 px-3 text-right text-[#C9C1B0]">{f.yesterday}</td>
                                <td className="py-3 px-3 text-right font-bold text-[#EDD18B]">{f.last7}</td>
                                <td className="py-3 px-3 text-right text-[#C9C1B0]">{vsVisit}</td>
                                <td className="py-3 px-4 text-right text-[#C9C1B0]">{f.last14}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <p className="text-xs text-[#A9A391] leading-relaxed">
                    방문·로그인 화면·상점·결제 화면·통화 화면은 브라우저당 하루 한 번 집계되며, 가입·주문·결제·통화 시작·편지는 실제 서버 기록 기준입니다 (한국 시간 · 개인 식별 정보 미저장).
                  </p>
                </div>
              );
            })()}

            {/* =================================================================
                섹션 6: 감사 로그 (한글 액션명 + 상세 펼치기)
               ================================================================= */}
            {overview && section === "audit" && (
              <div className="rounded-2xl bg-[#111B2E] border border-white/[0.09] divide-y divide-white/[0.06]">
                {overview.auditLogs.length === 0 ? (
                  <p className="p-6 text-center text-xs text-[#A9A391]">감사 로그가 없습니다.</p>
                ) : (
                  overview.auditLogs.map((log) => {
                    const isOpen = expandedAuditId === log.id;
                    const hasDetail = Boolean(log.beforeJson || log.afterJson);
                    return (
                      <div key={log.id} className="p-4 text-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2 py-0.5 rounded-full bg-[#DFBC68]/15 border border-[#DFBC68]/35 text-[#EDD18B] font-semibold text-[11px]">
                              {AUDIT_ACTION_LABELS[log.action] || log.action}
                            </span>
                            <span className="text-[#C9C1B0] font-mono text-[11px]">
                              {log.targetType}:{log.targetId}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-[#A9A391] tabular-nums">
                              {formatKstShort(log.createdAt)} · {log.actorId}
                            </span>
                            {hasDetail && (
                              <button
                                type="button"
                                onClick={() => setExpandedAuditId(isOpen ? null : log.id)}
                                className="text-[11px] font-semibold text-[#DFBC68] hover:underline cursor-pointer"
                              >
                                {isOpen ? "접기" : "상세"}
                              </button>
                            )}
                          </div>
                        </div>

                        {isOpen && hasDetail && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                            {log.beforeJson && (
                              <pre className="rounded-xl bg-[#080F1E] border border-white/[0.08] p-2.5 text-[11px] text-[#A9A391] overflow-x-auto">
                                BEFORE: {log.beforeJson}
                              </pre>
                            )}
                            {log.afterJson && (
                              <pre className="rounded-xl bg-[#080F1E] border border-white/[0.08] p-2.5 text-[11px] text-emerald-200/85 overflow-x-auto">
                                AFTER: {log.afterJson}
                              </pre>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </main>
      </div>

      {/* 상품 등록/수정 모달 */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-3"
          onClick={() => setEditing(null)}
        >
          <form
            onSubmit={handleSaveProduct}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-2xl bg-[#111B2E] border border-[#DFBC68]/40 p-5 space-y-3.5 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-story text-base font-bold text-[#F7F2E7]">
                {editing.id ? "상품 수정" : "새 상품 등록"}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-[#C9C1B0]">상품 코드</span>
                <input
                  required
                  value={editing.code}
                  onChange={(e) => setEditing({ ...editing, code: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#080F1E] border border-white/15"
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
                  className="w-full h-9 px-2 rounded-lg bg-[#080F1E] border border-white/15"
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
                className="w-full h-9 px-2.5 rounded-lg bg-[#080F1E] border border-white/15"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-[#C9C1B0]">가격 (원)</span>
                <input
                  type="number"
                  min={0}
                  value={editing.priceAmount}
                  onChange={(e) =>
                    setEditing({ ...editing, priceAmount: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 rounded-lg bg-[#080F1E] border border-white/15"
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
                  className="w-full h-9 px-2.5 rounded-lg bg-[#080F1E] border border-white/15"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-[#C9C1B0]">제공 횟수 (선택)</span>
                <input
                  type="number"
                  min={0}
                  value={editing.grantCallCount}
                  onChange={(e) =>
                    setEditing({ ...editing, grantCallCount: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 rounded-lg bg-[#080F1E] border border-white/15"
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
                  className="w-full h-9 px-2 rounded-lg bg-[#080F1E] border border-white/15"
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
              className="w-full h-11 rounded-xl bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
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
