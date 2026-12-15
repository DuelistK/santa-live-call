"use client";
// 경로별 반응형 앱 프레임: 고객 앱은 9:16 모바일 프레임(420px), 관리자(/admin)는 PC 와이드 대시보드로 표시

import React from "react";
import { usePathname } from "next/navigation";
import { SantaRingSplash } from "@/components/SantaRingSplash";
import { SignupCouponPopup } from "@/components/SignupCouponPopup";
import { DesktopBusinessFooter } from "@/components/BusinessFooter";

export function AppViewportShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const isAdmin = pathname.startsWith("/admin");

  if (isAdmin) {
    return (
      <div className="min-h-dvh w-full bg-[#070D19] text-[#F7F2E7] flex flex-col">
        {children}
      </div>
    );
  }

  return (
    <div className="relative min-h-dvh w-full flex flex-col items-center justify-center bg-[#050912] sm:py-5 overflow-hidden">
      {/* 데스크톱 뷰에서 모바일 프레임을 감싸는 절제된 야간 분위기 조명 */}
      <div
        aria-hidden="true"
        className="pointer-events-none hidden sm:block absolute -top-40 left-1/3 w-[440px] h-[440px] rounded-full bg-[#1C4D43]/12 blur-[140px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none hidden sm:block absolute -bottom-40 right-1/3 w-[440px] h-[440px] rounded-full bg-[#8F1E24]/10 blur-[140px]"
      />

      <main className="relative z-10 w-full max-w-[420px] min-h-dvh sm:min-h-[852px] sm:max-h-[900px] bg-[#0A1120] sm:rounded-[44px] sm:border border-[#F6E8C6]/[0.12] shadow-[0_32px_90px_-12px_rgba(0,0,0,0.88)] overflow-hidden flex flex-col">
        <SantaRingSplash />
        <SignupCouponPopup />
        {children}
      </main>

      {/* PC: 앱 프레임 바깥 아래에 사업자 정보·정책 링크 (모바일은 각 화면 콘텐츠 맨 아래) */}
      <DesktopBusinessFooter />
    </div>
  );
}
