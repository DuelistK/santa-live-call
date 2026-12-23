"use client";
// 하단 탭 5: 마이 (보호자 통합 마이페이지 — 로그인 계정 · 잔여 시간/편지/혜택 · 다자녀 수첩 · 구매/환불 진입)

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  User,
  Lock,
  Clock,
  Mail,
  Award,
  Crown,
  CreditCard,
  Receipt,
  PencilLine,
  Plus,
  ChevronRight,
  LogIn,
  LogOut,
  BookOpen,
  FileText,
  Sparkles,
  Star,
  Headphones,
  Smartphone,
  Cloud,
} from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { BottomTabNav } from "@/components/BottomTabNav";
import { BusinessFooter } from "@/components/BusinessFooter";
import { ParentGateModal } from "@/components/ParentGateModal";
import { useSantaSession } from "@/context/SantaSessionContext";
import { useBusinessInfo } from "@/context/BusinessInfoContext";
import { SHOW_SUBSCRIPTIONS } from "@/lib/features";
import { getPreviewableNow, isEvePerkUsable } from "@/lib/season";
import type { UserCommerceSummary } from "@/types/commerce";

const SESSION_MY_CACHE_KEY = "santa_my_summary_cache_v1";

interface CachedMyMeta {
  loaded: boolean;
  isMember: boolean;
  email: string | null;
  nearestExpiresAt: string | null;
  paidOrderCount: number;
}

const DEFAULT_MY_META: CachedMyMeta = {
  loaded: false,
  isMember: false,
  email: null,
  nearestExpiresAt: null,
  paidOrderCount: 0,
};

function formatSecondsKo(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  if (m > 0 && s > 0) return `${m}분 ${s}초`;
  if (m > 0) return `${m}분`;
  return `${s}초`;
}

function letterThemeLabel(rank: number): string {
  if (rank >= 2) return "오로라 특급";
  if (rank >= 1) return "황금 왁스실";
  return "클래식";
}

function formatDateYmd(iso: string | null | undefined): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

export default function MyPage() {
  const router = useRouter();
  const businessInfo = useBusinessInfo();
  const {
    isHydrated,
    note,
    profiles,
    activeProfileId,
    switchProfile,
    addChildProfile,
    habitStamps,
    callHistory,
    parentUnlocked,
    unlockParentGate,
    lockParentGate,
    commerceStatus,
    refreshCommerceStatus,
  } = useSantaSession();

  const [showGate, setShowGate] = useState(false);
  const gateAutoOpenedRef = useRef(false);

  const [myMeta, setMyMeta] = useState<CachedMyMeta>(() => {
    if (typeof window === "undefined") return DEFAULT_MY_META;
    try {
      const raw = window.sessionStorage.getItem(SESSION_MY_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CachedMyMeta>;
        if (parsed && typeof parsed.isMember === "boolean") {
          return {
            loaded: true,
            isMember: Boolean(parsed.isMember),
            email: typeof parsed.email === "string" ? parsed.email : null,
            nearestExpiresAt:
              typeof parsed.nearestExpiresAt === "string" ? parsed.nearestExpiresAt : null,
            paidOrderCount: Number(parsed.paidOrderCount || 0),
          };
        }
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_MY_META;
  });

  const [busyLogout, setBusyLogout] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [isStandalonePwa, setIsStandalonePwa] = useState(true);
  const [showIosPwaGuide, setShowIosPwaGuide] = useState(false);
  const deferredInstallPromptRef = useRef<{ prompt: () => Promise<void> } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // PWA 풀스크린 설치 가능 여부 감지 (이미 앱 모드로 실행 중이면 안내 카드 숨김)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const standalone =
      window.matchMedia?.("(display-mode: standalone)")?.matches ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone);
    setIsStandalonePwa(standalone);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      deferredInstallPromptRef.current = e as unknown as { prompt: () => Promise<void> };
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  const handleInstallPwa = async () => {
    const promptEvt = deferredInstallPromptRef.current;
    if (promptEvt) {
      try {
        await promptEvt.prompt();
        deferredInstallPromptRef.current = null;
        return;
      } catch {
        // fall through to manual guide
      }
    }
    setShowIosPwaGuide((prev) => !prev);
  };

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // 보호자 잠금이 걸린 채로 마이 탭에 처음 진입하면 확인 모달을 1회 자동으로 띄운다
  useEffect(() => {
    if (!isHydrated) return;
    if (!parentUnlocked && !gateAutoOpenedRef.current) {
      gateAutoOpenedRef.current = true;
      setShowGate(true);
    }
  }, [isHydrated, parentUnlocked]);

  const loadMyMeta = useCallback(async () => {
    try {
      const [commerceRes, authRes] = await Promise.all([
        fetch("/api/commerce/me", { cache: "no-store" }),
        fetch("/api/auth/session", { cache: "no-store" }),
      ]);

      let nearestExpiresAt: string | null = null;
      let paidOrderCount = 0;

      if (commerceRes.ok) {
        const summary = (await commerceRes.json()) as UserCommerceSummary;
        const activeExpiries = (summary.entitlements || [])
          .filter(
            (e) =>
              e.status === "active" &&
              e.expiresAt &&
              (e.remainingSeconds > 0 || e.remainingLetters > 0 || e.remainingCalls > 0)
          )
          .map((e) => e.expiresAt as string)
          .sort();
        nearestExpiresAt = activeExpiries[0] || null;
        paidOrderCount = (summary.orders || []).filter((o) => o.status === "paid").length;
      }

      let isMember = false;
      let email: string | null = null;
      if (authRes.ok) {
        const authData = (await authRes.json()) as { isMember?: boolean; email?: string | null };
        isMember = Boolean(authData.isMember);
        email = authData.email ?? null;
      }

      const next: CachedMyMeta = {
        loaded: true,
        isMember,
        email,
        nearestExpiresAt,
        paidOrderCount,
      };
      setMyMeta(next);
      try {
        window.sessionStorage.setItem(SESSION_MY_CACHE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
    } catch {
      setMyMeta((prev) => (prev.loaded ? prev : { ...prev, loaded: true }));
    }
  }, []);

  useEffect(() => {
    if (!isHydrated || !parentUnlocked) return;
    void loadMyMeta();
    void refreshCommerceStatus();
  }, [isHydrated, parentUnlocked, loadMyMeta, refreshCommerceStatus]);

  const handleLogout = async () => {
    if (busyLogout) return;
    setBusyLogout(true);
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) {
        showToast("로그아웃하지 못했어요. 잠시 후 다시 시도해 주세요.");
        return;
      }
      try {
        window.sessionStorage.removeItem(SESSION_MY_CACHE_KEY);
      } catch {
        // ignore
      }
      setMyMeta({
        loaded: true,
        isMember: false,
        email: null,
        nearestExpiresAt: null,
        paidOrderCount: 0,
      });
      await refreshCommerceStatus();
      showToast("로그아웃했어요.");
    } catch {
      showToast("네트워크 오류로 로그아웃하지 못했어요.");
    } finally {
      setBusyLogout(false);
    }
  };

  const childDisplayName =
    note.childName && note.childName !== "우리 아이" ? note.childName : "이름 미입력";

  // 이 문구는 하이드레이션이 끝난 뒤에만 그려지므로 여기서 바로 날짜를 읽어도 서버 화면과 어긋나지 않는다
  const evePerkUsable = isEvePerkUsable(getPreviewableNow());
  const benefitLabel = commerceStatus.hasParentingClips
    ? `육아 영상 · ${evePerkUsable ? "이브" : "거실 인증샷"} · 임명장`
    : commerceStatus.hasPremiumContent
    ? `${evePerkUsable ? "이브 특전" : "거실 인증샷"} · 임명장`
    : commerceStatus.hasPaidPass
    ? "임명장 해금"
    : "기본";

  // 하이드레이션 전에는 잠금 화면 깜빡임을 막기 위해 최소 배경과 하단 탭만 유지
  if (!isHydrated) {
    return (
      <div className="relative flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] overflow-hidden select-none">
        <NorthPoleBackdrop intensity="normal" />
        <div className="relative z-10 flex-1" />
        <BottomTabNav />
      </div>
    );
  }

  // 보호자 잠금 상태: 아이가 실수로 눌러도 계정·결제 화면 대신 따뜻한 잠금 화면만 표시
  if (!parentUnlocked) {
    return (
      <div className="relative flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] overflow-hidden select-none">
        <NorthPoleBackdrop intensity="normal" />

        <div className="relative z-10 flex-1 overflow-y-auto px-5 pt-8 pb-6 flex flex-col items-center justify-center text-center">
          <div className="w-full max-w-[330px] rounded-[26px] bg-gradient-to-b from-[#13203A] to-[#0D1628] border border-[#DFBC68]/30 p-6 space-y-4 shadow-2xl">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#DFBC68]/15 border border-[#DFBC68]/35 flex items-center justify-center">
              <Lock className="w-6 h-6 text-[#DFBC68]" />
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold tracking-wider uppercase text-[#DFBC68]">
                GUARDIAN ONLY
              </p>
              <h1 className="font-story text-xl font-bold text-[#F7F2E7]">
                보호자 전용 공간이에요
              </h1>
              <p className="text-xs text-[#C9C1B0] leading-relaxed break-keep">
                내 로그인 계정, 남은 통화 시간·편지, 비밀 산타 수첩과 구매 내역을
                한눈에 관리할 수 있어요.
              </p>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => setShowGate(true)}
                className="w-full h-11 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>보호자 확인하고 열기</span>
              </button>
              <Link
                href="/"
                className="w-full h-10 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-[#C9C1B0] font-medium text-xs flex items-center justify-center transition"
              >
                홈으로 돌아가기
              </Link>
            </div>
          </div>
        </div>

        <ParentGateModal
          open={showGate}
          onClose={() => setShowGate(false)}
          onVerified={() => {
            unlockParentGate();
            setShowGate(false);
          }}
        />
        <BottomTabNav />
      </div>
    );
  }

  return (
    <div className="relative flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] overflow-hidden select-none">
      <NorthPoleBackdrop intensity="normal" />

      <div className="relative z-10 flex-1 overflow-y-auto px-5 pt-6 pb-6 space-y-4">
        {/* 헤더 */}
        <header className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#DFBC68]">
              <User className="w-3.5 h-3.5" />
              <span>GUARDIAN MY PAGE</span>
            </span>
            <h1 className="font-story text-2xl font-bold text-[#F7F2E7]">
              마이 페이지
            </h1>
          </div>
          <button
            type="button"
            onClick={() => {
              lockParentGate();
              gateAutoOpenedRef.current = true;
            }}
            className="mt-1 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-[#F6E8C6]/15 text-[11px] font-semibold text-[#C9C1B0] hover:text-[#F7F2E7] transition cursor-pointer"
          >
            <Lock className="w-3 h-3 text-[#DFBC68]" />
            <span>잠그기</span>
          </button>
        </header>

        {toast && (
          <div className="px-3.5 py-2.5 rounded-2xl bg-[#13203A] border border-[#DFBC68]/45 text-xs text-[#EDD18B] font-medium">
            {toast}
          </div>
        )}

        {/* 1. 보호자 계정 카드 */}
        <section className="rounded-[22px] bg-[#121C30]/92 border border-[#F6E8C6]/12 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[#DFBC68]/15 border border-[#DFBC68]/30 flex items-center justify-center shrink-0">
                <User className="w-5 h-5 text-[#DFBC68]" />
              </div>
              <div className="min-w-0">
                {myMeta.loaded && myMeta.isMember ? (
                  <>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-[#F7F2E7]">보호자 회원</span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
                        로그인됨
                      </span>
                    </div>
                    <p className="text-xs text-[#C9C1B0] truncate mt-0.5">
                      {myMeta.email || "연결된 보호자 계정"}
                    </p>
                  </>
                ) : myMeta.loaded ? (
                  <>
                    <p className="text-xs font-bold text-[#F7F2E7]">비로그인 상태</p>
                    <p className="text-[11px] text-[#C9C1B0] mt-0.5">
                      로그인하면 이용권·편지가 계정에 보관돼요
                    </p>
                  </>
                ) : (
                  <div className="space-y-1.5">
                    <div className="h-3.5 w-24 rounded bg-white/10 animate-pulse" />
                    <div className="h-3 w-36 rounded bg-white/[0.06] animate-pulse" />
                  </div>
                )}
              </div>
            </div>

            {myMeta.loaded &&
              (myMeta.isMember ? (
                <button
                  type="button"
                  disabled={busyLogout}
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-semibold text-[#C9C1B0] shrink-0 transition cursor-pointer disabled:opacity-50"
                >
                  <LogOut className="w-3 h-3" />
                  <span>{busyLogout ? "처리 중" : "로그아웃"}</span>
                </button>
              ) : (
                <Link
                  href="/login?next=%2Fmy"
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] text-[11px] font-bold shrink-0 transition"
                >
                  <LogIn className="w-3 h-3" />
                  <span>로그인</span>
                </Link>
              ))}
          </div>
        </section>

        {/* 2. 내 이용권 · 보유 현황 대시보드 */}
        <section className="rounded-[24px] bg-gradient-to-b from-[#14223D] to-[#0E182C] border border-[#DFBC68]/35 p-4 space-y-3.5 shadow-xl">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#EDD18B]">
              <Crown className="w-4 h-4 text-[#DFBC68]" />
              <span>내 이용권 현황</span>
            </span>
            {myMeta.nearestExpiresAt && (
              <span className="text-[11px] text-[#C9C1B0]">
                ~{formatDateYmd(myMeta.nearestExpiresAt)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-[#0A1120]/80 border border-[#F6E8C6]/10 p-3 text-center space-y-1">
              <Clock className="w-4 h-4 text-[#DFBC68] mx-auto" />
              <p className="text-[10.5px] text-[#C9C1B0]">남은 통화</p>
              <p className="text-sm font-bold text-[#F7F2E7] tabular-nums">
                {commerceStatus.loaded
                  ? formatSecondsKo(commerceStatus.availableSeconds)
                  : "—"}
              </p>
            </div>

            <div className="rounded-2xl bg-[#0A1120]/80 border border-[#F6E8C6]/10 p-3 text-center space-y-1">
              <Mail className="w-4 h-4 text-[#DFBC68] mx-auto" />
              <p className="text-[10.5px] text-[#C9C1B0]">남은 편지</p>
              <p className="text-sm font-bold text-[#F7F2E7] tabular-nums">
                {commerceStatus.loaded ? `${commerceStatus.availableLetters}통` : "—"}
              </p>
              {commerceStatus.loaded && commerceStatus.availableLetters > 0 && (
                <p className="text-[9.5px] text-[#DFBC68]/90 truncate">
                  {letterThemeLabel(commerceStatus.letterThemeRank)}
                </p>
              )}
            </div>

            <div className="rounded-2xl bg-[#0A1120]/80 border border-[#F6E8C6]/10 p-3 text-center space-y-1">
              <Award className="w-4 h-4 text-[#DFBC68] mx-auto" />
              <p className="text-[10.5px] text-[#C9C1B0]">보유 혜택</p>
              <p className="text-[11.5px] font-bold text-[#EDD18B] leading-tight pt-0.5 break-keep">
                {commerceStatus.loaded ? benefitLabel : "—"}
              </p>
            </div>
          </div>

          {/* 5분·10분 구매자 대상: 누적 30분 육아 치트키 6종 업셀 게이지 */}
          {commerceStatus.loaded &&
            commerceStatus.totalPaidSeconds > 0 &&
            !commerceStatus.hasParentingClips && (() => {
              const paidMin = Math.floor(commerceStatus.totalPaidSeconds / 60);
              const remainMin = Math.max(1, 30 - paidMin);
              const pct = Math.min(95, Math.max(10, Math.round((commerceStatus.totalPaidSeconds / 1800) * 100)));
              return (
                <div className="rounded-2xl bg-[#0A1120]/85 border border-[#DFBC68]/30 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-[#EDD18B]">
                      육아 치트키 영상 6종까지 {remainMin}분 남았어요
                    </span>
                    <span className="text-[#C9C1B0] tabular-nums font-semibold">
                      누적 {paidMin}분 / 30분
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#B88E34] to-[#F3D88B]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-[10.5px] text-[#C9C1B0] leading-relaxed break-keep">
                    이용권을 추가해 누적 30분이 되면 양치·취침·식사 산타 영상 6종이 자동으로 무제한 열려요.
                  </p>
                </div>
              );
            })()}

          <div className="pt-0.5">
            <Link
              href={
                commerceStatus.totalPaidSeconds > 0 && !commerceStatus.hasParentingClips
                  ? "/store?pick=prod_time_30m"
                  : "/store"
              }
              className="w-full h-11 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>이용권 충전하기</span>
            </Link>
          </div>
        </section>

        {/* 3. 우리 아이 프로필 & 비밀 산타 수첩 */}
        <section className="rounded-[22px] bg-[#121C30]/92 border border-[#F6E8C6]/12 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#DFBC68]" />
              <h2 className="text-xs font-bold text-[#F7F2E7]">
                우리 아이 · 비밀 산타 수첩
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {myMeta.isMember && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-300">
                  <Cloud className="w-3 h-3" />
                  <span>계정 동기화</span>
                </span>
              )}
              <span className="text-[11px] text-[#C9C1B0]">
                프로필 {profiles.length}명
              </span>
            </div>
          </div>

          {/* 다자녀 프로필 전환 칩 */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {profiles.map((p, idx) => {
              const active = p.id === activeProfileId;
              const label =
                p.note.childName && p.note.childName !== "우리 아이"
                  ? p.note.childName
                  : `아이 ${idx + 1}`;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => switchProfile(p.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                    active
                      ? "bg-[#DFBC68] text-[#0A1120]"
                      : "bg-[#0A1120] text-[#C9C1B0] border border-[#F6E8C6]/12 hover:border-[#DFBC68]/40"
                  }`}
                >
                  {label}
                </button>
              );
            })}
            {profiles.length < 5 && (
              <button
                type="button"
                onClick={() => {
                  addChildProfile();
                  router.push("/?setup=1");
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-dashed border-[#DFBC68]/40 text-[11px] font-semibold text-[#DFBC68] transition cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>아이 추가</span>
              </button>
            )}
          </div>

          {/* 현재 선택된 아이 수첩 요약 */}
          <div className="rounded-2xl bg-[#0A1120]/80 border border-[#F6E8C6]/10 p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/[0.07]">
              <span className="font-bold text-[#F7F2E7]">
                {childDisplayName} · {note.childAge}세
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-[#DFBC68]">
                <Star className="w-3 h-3 fill-current" />
                <span>
                  별 도장 {habitStamps.length}/5 · 통화 {callHistory.length}회
                </span>
              </span>
            </div>
            <div className="space-y-1 text-[11.5px] leading-relaxed">
              <p className="text-[#C9C1B0] line-clamp-1">
                <span className="text-[#EDD18B] font-semibold mr-1.5">칭찬</span>
                {note.praise}
              </p>
              <p className="text-[#C9C1B0] line-clamp-1">
                <span className="text-[#EDD18B] font-semibold mr-1.5">약속</span>
                {note.mission}
              </p>
              <p className="text-[#C9C1B0] line-clamp-1">
                <span className="text-[#EDD18B] font-semibold mr-1.5">선물</span>
                {note.giftHint}
              </p>
            </div>
          </div>

          <Link
            href="/?setup=1"
            className="w-full h-10 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-[#DFBC68]/30 text-xs font-semibold text-[#EDD18B] flex items-center justify-center gap-1.5 transition"
          >
            <PencilLine className="w-3.5 h-3.5" />
            <span>비밀 산타 수첩 수정하기</span>
          </Link>
        </section>

        {/* 3-b. 홈 화면에 앱처럼 추가 (PWA 풀스크린 모드: 주소창 없이 동심 몰입) */}
        {!isStandalonePwa && (
          <section className="rounded-[22px] bg-[#121C30]/92 border border-[#DFBC68]/25 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-2xl bg-[#DFBC68]/14 border border-[#DFBC68]/35 flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4 text-[#DFBC68]" />
                </span>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-bold text-[#F7F2E7]">
                    홈 화면에 산타링 앱 추가하기
                  </p>
                  <p className="text-[11px] text-[#C9C1B0] leading-snug break-keep">
                    주소창 없이 전체 화면으로 열려 아이가 진짜 산타 앱처럼 몰입해요
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleInstallPwa}
                className="px-3 py-1.5 rounded-full bg-[#DFBC68]/18 hover:bg-[#DFBC68]/28 border border-[#DFBC68]/45 text-[11px] font-bold text-[#EDD18B] shrink-0 cursor-pointer"
              >
                설치 방법
              </button>
            </div>
            {showIosPwaGuide && (
              <div className="rounded-xl bg-[#0A1120]/85 border border-white/10 p-3 text-[11px] text-[#C9C1B0] space-y-1 leading-relaxed break-keep">
                <p>
                  <strong className="text-[#EDD18B]">아이폰 (Safari):</strong> 화면 아래{" "}
                  <strong className="text-[#F7F2E7]">공유 버튼(□↑)</strong> →{" "}
                  <strong className="text-[#F7F2E7]">홈 화면에 추가</strong>
                </p>
                <p>
                  <strong className="text-[#EDD18B]">안드로이드 (Chrome):</strong> 우측 상단{" "}
                  <strong className="text-[#F7F2E7]">메뉴(⋮)</strong> →{" "}
                  <strong className="text-[#F7F2E7]">홈 화면에 추가 / 앱 설치</strong>
                </p>
              </div>
            )}
          </section>
        )}

        {/* 4. 빠른 메뉴 & 고객지원 */}
        <section className="rounded-[22px] bg-[#121C30]/92 border border-[#F6E8C6]/12 overflow-hidden divide-y divide-[#F6E8C6]/[0.08]">
          <Link
            href="/store/account"
            className="flex items-center justify-between px-4 py-3.5 hover:bg-white/[0.03] transition"
          >
            <span className="flex items-center gap-2.5 text-xs font-semibold text-[#F7F2E7]">
              <Receipt className="w-4 h-4 text-[#DFBC68]" />
              <span>
                {SHOW_SUBSCRIPTIONS
                  ? "보유 이용권 · 구독 · 구매 내역"
                  : `구매 내역 · 이용권 관리${myMeta.paidOrderCount > 0 ? ` (${myMeta.paidOrderCount})` : ""}`}
              </span>
            </span>
            <ChevronRight className="w-4 h-4 text-[#C9C1B0]" />
          </Link>

          <Link
            href="/?story=1"
            className="flex items-center justify-between px-4 py-3.5 hover:bg-white/[0.03] transition"
          >
            <span className="flex items-center gap-2.5 text-xs font-semibold text-[#F7F2E7]">
              <BookOpen className="w-4 h-4 text-[#DFBC68]" />
              <span>산타 마을 첫 이야기 다시 보기</span>
            </span>
            <ChevronRight className="w-4 h-4 text-[#C9C1B0]" />
          </Link>

          <Link
            href="/legal"
            className="flex items-center justify-between px-4 py-3.5 hover:bg-white/[0.03] transition"
          >
            <span className="flex items-center gap-2.5 text-xs font-semibold text-[#F7F2E7]">
              <FileText className="w-4 h-4 text-[#DFBC68]" />
              <span>이용약관 · 개인정보처리방침 · 환불정책</span>
            </span>
            <ChevronRight className="w-4 h-4 text-[#C9C1B0]" />
          </Link>

          {(businessInfo?.phone || businessInfo?.email) && (
            <div className="px-4 py-3.5 flex items-center justify-between gap-2 bg-[#0A1120]/40">
              <span className="flex items-center gap-2 text-xs text-[#C9C1B0]">
                <Headphones className="w-4 h-4 text-[#DFBC68]" />
                <span>고객센터</span>
              </span>
              <span className="text-[11px] text-[#F7F2E7]/85 truncate">
                {[businessInfo.phone, businessInfo.email].filter(Boolean).join(" · ")}
              </span>
            </div>
          )}
        </section>

        <BusinessFooter />
      </div>

      <BottomTabNav />
    </div>
  );
}
