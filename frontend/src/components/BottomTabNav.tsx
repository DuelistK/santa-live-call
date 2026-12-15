"use client";
// 하단 5개 탭 고정 내비게이션: 홈 · 편지 · 추적 · 추억 · 마이(보호자)
// (마이 탭은 부모 확인 게이트로 보호되어 아이가 실수로 눌러도 계정·결제 화면에 접근하지 않음)

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Mail, Compass, Images, User, Lock } from "lucide-react";
import { useSantaSession } from "@/context/SantaSessionContext";

const TABS = [
  { href: "/", label: "홈", icon: Home, guardianOnly: false },
  { href: "/letters", label: "편지", icon: Mail, guardianOnly: false },
  { href: "/tracker", label: "추적", icon: Compass, guardianOnly: false },
  { href: "/memories", label: "추억", icon: Images, guardianOnly: false },
  { href: "/my", label: "마이", icon: User, guardianOnly: true },
] as const;

export function BottomTabNav() {
  const pathname = usePathname();
  const { parentUnlocked } = useSantaSession();

  return (
    <>
      {/* 모바일에서 고정 하단 탭에 마지막 카드·푸터가 가려지지 않도록 높이만큼 여백 확보 */}
      <div
        aria-hidden="true"
        className="sm:hidden shrink-0 h-[calc(4.25rem+env(safe-area-inset-bottom))]"
      />
      <nav
        aria-label="주요 메뉴"
        className="fixed bottom-0 inset-x-0 mx-auto w-full max-w-[420px] sm:sticky sm:inset-x-auto sm:mx-0 sm:max-w-none z-30 bg-[#0A1120]/95 backdrop-blur-xl border-t border-[#F6E8C6]/12 shadow-[0_-8px_28px_rgba(0,0,0,0.45)] sm:shadow-none px-2 pt-2 pb-[max(0.65rem,env(safe-area-inset-bottom))]"
      >
        <div className="grid grid-cols-5 gap-0.5">
          {TABS.map((tab) => {
            const isActive =
              tab.href === "/"
                ? pathname === "/"
                : tab.href === "/my"
                ? pathname.startsWith("/my") || pathname.startsWith("/store/account")
                : pathname.startsWith(tab.href);
            const Icon = tab.icon;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={isActive ? "page" : undefined}
                className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-2xl transition ${
                  isActive
                    ? "text-[#EDD18B] bg-[#DFBC68]/12"
                    : "text-[#C9C1B0]/70 hover:text-[#F7F2E7]"
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon
                    className={`w-[18px] h-[18px] ${
                      isActive ? "text-[#DFBC68]" : "text-[#C9C1B0]/70"
                    }`}
                  />
                  {tab.guardianOnly && !parentUnlocked && (
                    <Lock
                      className={`w-2.5 h-2.5 absolute -top-0.5 -right-2 ${
                        isActive ? "text-[#DFBC68]" : "text-[#C9C1B0]/70"
                      }`}
                    />
                  )}
                </span>
                <span className="text-[10.5px] font-medium leading-none">
                  {tab.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
