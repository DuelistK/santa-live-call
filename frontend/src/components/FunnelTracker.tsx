"use client";
// 화면 이동을 보고 가입·결제 흐름 단계를 브라우저당 하루 한 번만 서버에 알리는 보이지 않는 컴포넌트

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { FUNNEL_PAGE_STEPS, FunnelClientStep, kstDay } from "@/lib/funnel";

const STORAGE_KEY = "santa_funnel_sent";

function sendOncePerDay(step: FunnelClientStep) {
  try {
    const today = kstDay();
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") as {
      day?: string;
      steps?: string[];
    };
    const steps = saved.day === today && Array.isArray(saved.steps) ? saved.steps : [];
    if (steps.includes(step)) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ day: today, steps: [...steps, step] }));
    const payload = JSON.stringify({ step });
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const sent = navigator.sendBeacon(
        "/api/funnel",
        new Blob([payload], { type: "application/json" })
      );
      if (sent) return;
    }
    void fetch("/api/funnel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // 저장소를 쓸 수 없는 브라우저에서는 측정하지 않는다
  }
}

export function FunnelTracker() {
  const pathname = usePathname() || "/";

  useEffect(() => {
    // 관리자 화면은 손님 흐름이 아니므로 세지 않는다
    if (pathname.startsWith("/admin")) return;
    sendOncePerDay("visit");
    const page = FUNNEL_PAGE_STEPS.find((s) => s.match(pathname));
    if (page) sendOncePerDay(page.step);
  }, [pathname]);

  return null;
}
