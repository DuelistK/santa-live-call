"use client";
// 소셜 가입 직후나 동의 기록이 없는 기존 회원이 한 번만 거치는 약관 확인 화면 (만 19세 이상 보호자 확인 · 이용약관 동의)

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { TermsAgreementFields } from "@/components/TermsAgreementFields";

function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return "/store/account";
  }
  return next;
}

function TermsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNext(searchParams.get("next"));

  const [ready, setReady] = useState(false);
  const [agreement, setAgreement] = useState({ adultGuardian: false, agreeTerms: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 비회원은 로그인 화면으로, 이미 동의한 회원은 바로 원래 화면으로 보낸다
  useEffect(() => {
    fetch("/api/auth/session")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.isMember) {
          router.replace(`/login?next=${encodeURIComponent(next)}`);
        } else if (data.termsAgreed) {
          router.replace(next);
        } else {
          setReady(true);
        }
      })
      .catch(() => setReady(true));
  }, [next, router]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/terms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(agreement),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "동의를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
        return;
      }
      router.replace(next);
    } catch {
      setError("네트워크 연결을 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  const agreed = agreement.adultGuardian && agreement.agreeTerms;

  return (
    <div className="relative flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] overflow-hidden">
      <NorthPoleBackdrop intensity="normal" />
      <div className="relative z-10 flex-1 overflow-y-auto px-5 pt-10 pb-8 space-y-6">
        <section className="space-y-1.5">
          <h1 className="font-story text-2xl font-bold text-[#F7F2E7]">이용약관 확인</h1>
          <p className="text-xs leading-relaxed text-[#C9C1B0]">처음 한 번만 확인하면 돼요.</p>
        </section>

        {error && (
          <div role="alert" className="rounded-2xl bg-red-500/10 border border-red-400/35 px-4 py-3 text-xs text-red-200">
            {error}
          </div>
        )}

        <section className="rounded-[20px] bg-[#121C30]/95 border border-[#F6E8C6]/10 p-4 space-y-4">
          {ready ? (
            <>
              <TermsAgreementFields
                adultGuardian={agreement.adultGuardian}
                agreeTerms={agreement.agreeTerms}
                onChange={setAgreement}
              />
              <button
                type="button"
                onClick={submit}
                disabled={!agreed || busy}
                className="w-full py-3.5 rounded-full btn-velvet-crimson disabled:opacity-40 text-sm font-bold text-[#F7F2E7] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>동의하고 계속하기</span>
              </button>
            </>
          ) : (
            <div className="flex justify-center py-6">
              <Loader2 className="w-5 h-5 animate-spin text-[#DFBC68]" />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function TermsAgreementPage() {
  return (
    <Suspense fallback={<div className="flex-1 bg-[#0A1120]" />}>
      <TermsContent />
    </Suspense>
  );
}
