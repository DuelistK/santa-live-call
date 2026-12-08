"use client";
// 하단 4개 탭 고정 내비게이션: 홈 · 산타 편지 · 산타 추적 · 추억
// (영상통화 탭과 결제/구독 탭은 넣지 않음 — 영상통화는 홈 메인 CTA, 결제는 홈 상단·보호자 메뉴에서 진입)

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Mail, Compass, Images } from "lucide-react";

const TABS = [
  { href: "/", label: "홈", icon: Home },
  { href: "/letters", label: "산타 편지", icon: Mail },
  { href: "/tracker", label: "산타 추적", icon: Compass },
  { href: "/memories", label: "추억", icon: Images },
] as const;

export function BottomTabNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="주요 메뉴"
      className="sticky bottom-0 z-30 w-full bg-[#0A1120]/95 backdrop-blur-xl border-t border-[#F6E8C6]/12 px-3 pt-2 pb-[max(0.65rem,env(safe-area-inset-bottom))]"
    >
      <div className="grid grid-cols-4 gap-1">
        {TABS.map((tab) => {
          const isActive =
            tab.href === "/"
              ? pathname === "/"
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
              <Icon
                className={`w-[18px] h-[18px] ${
                  isActive ? "text-[#DFBC68]" : "text-[#C9C1B0]/70"
                }`}
              />
              <span className="text-[11px] font-medium leading-none">
                {tab.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
