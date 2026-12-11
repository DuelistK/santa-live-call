"use client";
// 보호자 로그인·회원가입 화면 (카카오 · 구글 · 이메일), 결제 전 회원 확인용

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, Mail, AlertTriangle, CheckCircle2, Eye, EyeOff } from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { BusinessFooter } from "@/components/BusinessFooter";
import { TermsAgreementFields } from "@/components/TermsAgreementFields";
import { useSantaSession } from "@/context/SantaSessionContext";
import { safeNextPath } from "@/lib/safeNext";

type Mode = "signin" | "signup";

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshCommerceStatus } = useSantaSession();
  const next = safeNextPath(searchParams.get("next"));
  const emailConfirmed = searchParams.get("confirmed") === "1";

  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState<string | null>(searchParams.get("error"));
  const [notice, setNotice] = useState<string | null>(null);
  // 이메일 가입 때만 받는 동의 (소셜 가입은 로그인 후 약관 확인 화면에서 한 번 받음)
  const [agreement, setAgreement] = useState({ adultGuardian: false, agreeTerms: false });
  const signupAgreed = agreement.adultGuardian && agreement.agreeTerms;
  const [session, setSession] = useState<{
    isMember: boolean;
    email: string | null;
    authConfigured: boolean;
  } | null>(null);

  useEffect(() => {
    fetch("/api/auth/session")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => data && setSession(data))
      .catch(() => {});
  }, []);

  const oauthHref = (provider: "kakao" | "google") =>
    `/auth/oauth?provider=${provider}&next=${encodeURIComponent(next)}`;

  const submitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/auth/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, email, password, next, agreeTerms: mode === "signup" && signupAgreed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "로그인하지 못했어요.");
        return;
      }
      if (data.needsEmailConfirm) {
        setNotice(
          `${email} 주소로 인증 메일을 보냈어요. 메일의 인증 링크를 누른 뒤, 아래에서 바로 로그인하거나 열린 화면에서 이어서 진행해 주세요.`
        );
        setPassword("");
        setMode("signin");
        return;
      }
      void refreshCommerceStatus();
      router.replace(data.redirectTo || next);
    } catch {
      setError("네트워크 연결을 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/");
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setSession((prev) => (prev ? { ...prev, isMember: false, email: null } : null));
      setNotice("로그아웃했어요. 다른 계정으로 로그인할 수 있어요.");
    } catch {
      setError("로그아웃하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setLoggingOut(false);
    }
  };

  const authDisabled = session !== null && !session.authConfigured;

  return (
    <div className="relative flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] overflow-hidden">
      <NorthPoleBackdrop intensity="normal" />

      <div className="relative z-10 flex-1 overflow-y-auto px-5 pt-6 pb-8 space-y-6">
        <header className="flex items-center">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill text-xs font-medium text-[#F7F2E7]/90 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#DFBC68]" />
            <span>뒤로</span>
          </button>
        </header>

        <section className="space-y-1.5">
          <h1 className="font-story text-2xl font-bold text-[#F7F2E7]">보호자 로그인</h1>
          <p className="text-xs leading-relaxed text-[#C9C1B0]">
            로그인하면 구매한 통화 시간을 다른 기기에서도 그대로 이어서 쓸 수 있어요.
          </p>
        </section>

        {session?.isMember && (
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/35 p-4 text-xs text-emerald-200 space-y-3">
            <p className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{session.email || "회원"} 계정으로 로그인돼 있어요.</span>
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => router.replace(next)}
                className="py-2.5 rounded-full bg-[#DFBC68] text-[#0E1628] text-xs font-bold cursor-pointer"
              >
                이어서 하기
              </button>
              <button
                type="button"
                disabled={loggingOut}
                onClick={handleLogout}
                className="py-2.5 rounded-full bg-white/10 border border-white/15 text-[#F7F2E7] text-xs font-semibold cursor-pointer disabled:opacity-40"
              >
                {loggingOut ? "로그아웃 중..." : "다른 계정으로 로그인"}
              </button>
            </div>
          </div>
        )}

        {authDisabled && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-400/35 p-4 text-xs text-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>로그인 기능을 준비하고 있어요. 잠시 후 다시 시도해 주세요.</span>
          </div>
        )}

        {emailConfirmed && !session?.isMember && (
          <div role="status" className="rounded-2xl bg-emerald-500/10 border border-emerald-400/35 px-4 py-3 text-xs text-emerald-200 space-y-1">
            <p className="flex items-start gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>이메일 인증이 완료되었어요!</span>
            </p>
            <p className="text-[11px] leading-relaxed text-emerald-100/85 pl-6">
              방금 가입한 이메일과 비밀번호로 아래에서 로그인해 주세요. 원래 사용하던 브라우저로 돌아가서 로그인해도 돼요.
            </p>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-2xl bg-red-500/10 border border-red-400/35 px-4 py-3 text-xs text-red-200">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="rounded-2xl bg-[#DFBC68]/15 border border-[#DFBC68]/45 px-4 py-3 text-xs text-[#F7F2E7]">
            {notice}
          </div>
        )}

        <section className="space-y-2.5" aria-label="간편 로그인">
          <a
            href={authDisabled ? undefined : oauthHref("kakao")}
            aria-disabled={authDisabled}
            className={`flex items-center justify-center gap-2 w-full py-3.5 rounded-full bg-[#FEE500] text-[#191919] text-sm font-bold ${
              authDisabled ? "opacity-40 pointer-events-none" : ""
            }`}
          >
            카카오로 계속하기
          </a>
          <a
            href={authDisabled ? undefined : oauthHref("google")}
            aria-disabled={authDisabled}
            className={`flex items-center justify-center gap-2 w-full py-3.5 rounded-full bg-white text-[#1F1F1F] text-sm font-bold ${
              authDisabled ? "opacity-40 pointer-events-none" : ""
            }`}
          >
            Google로 계속하기
          </a>
        </section>

        <div className="flex items-center gap-3 text-[11px] text-[#C9C1B0]/80">
          <span className="h-px flex-1 bg-white/10" />
          <span>또는 이메일로</span>
          <span className="h-px flex-1 bg-white/10" />
        </div>

        <section className="rounded-[20px] bg-[#121C30]/95 border border-[#F6E8C6]/10 p-4 space-y-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-black/25" role="tablist">
            {(["signin", "signup"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => {
                  setMode(m);
                  setError(null);
                  setNotice(null);
                }}
                className={`py-2 rounded-full text-xs font-bold cursor-pointer transition ${
                  mode === m ? "bg-[#DFBC68] text-[#0E1628]" : "text-[#C9C1B0]"
                }`}
              >
                {m === "signin" ? "로그인" : "회원가입"}
              </button>
            ))}
          </div>

          <form onSubmit={submitEmail} className="space-y-3">
            <label className="block space-y-1.5">
              <span className="text-[11px] font-semibold text-[#EDD18B]">이메일</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-[#0A1120] border border-white/10 text-sm text-[#F7F2E7] placeholder:text-[#C9C1B0]/50 focus:outline-none focus:border-[#DFBC68]/60"
                placeholder="parent@example.com"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-[11px] font-semibold text-[#EDD18B]">비밀번호</span>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  maxLength={72}
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-4 pr-11 py-3 rounded-xl bg-[#0A1120] border border-white/10 text-sm text-[#F7F2E7] placeholder:text-[#C9C1B0]/50 focus:outline-none focus:border-[#DFBC68]/60"
                  placeholder="8자 이상"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "비밀번호 숨기기" : "비밀번호 보기"}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[#C9C1B0] hover:text-[#F7F2E7] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>
            {mode === "signup" && (
              <TermsAgreementFields
                adultGuardian={agreement.adultGuardian}
                agreeTerms={agreement.agreeTerms}
                onChange={setAgreement}
              />
            )}
            {mode === "signup" && !signupAgreed && (
              <p className="text-[11px] text-[#C9C1B0] text-center">
                위 필수 항목 2가지를 모두 체크하면 가입할 수 있어요.
              </p>
            )}
            <button
              type="submit"
              disabled={busy || authDisabled || (mode === "signup" && !signupAgreed)}
              className="w-full py-3.5 rounded-full btn-velvet-crimson disabled:opacity-40 disabled:cursor-not-allowed text-sm font-bold text-[#F7F2E7] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
              <span>{mode === "signin" ? "이메일로 로그인" : "이메일로 가입하기"}</span>
            </button>
          </form>
        </section>
        <BusinessFooter />
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="flex-1 bg-[#0A1120]" />}>
      <LoginContent />
    </Suspense>
  );
}
