"use client";
// 하단 탭 3: 산타 추적 (북극 썰매 레이더 · 경로 단계 · 루돌프 상태 · 이브 준비 체크리스트 · 프리미엄 이브 스페셜)

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Compass, Sparkles, Check, MapPin, Wind, ThermometerSnowflake, Lock, Star, Timer } from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { BottomTabNav } from "@/components/BottomTabNav";
import { EveSpecialTracker, isEveWindow } from "@/components/EveSpecialTracker";
import { RudolphCarrotCard } from "@/components/RudolphCarrotCard";
import { SantaHabitTimerModal, HabitTimerMode } from "@/components/SantaHabitTimerModal";
import { useSantaSession } from "@/context/SantaSessionContext";
import { SHOW_SUBSCRIPTIONS } from "@/lib/features";
import { isEvePerkUsable } from "@/lib/season";

const SLEIGH_STOPS = [
  { id: 1, name: "북극 산타 마을 공방", status: "선물 포장 및 썰매 점검 중", progress: 25 },
  { id: 2, name: "핀란드 로바니에미", status: "루돌프 워밍업 비행 예정", progress: 50 },
  { id: 3, name: "시베리아 오로라 하늘길", status: "크리스마스 이브 야간 항로", progress: 75 },
  { id: 4, name: "대한민국 우리 집 상공", status: "12월 24일 밤 도착 예정", progress: 100 },
];

const EVE_CHECKLIST = [
  "잠자리에 들기 전 깨끗이 양치하기",
  "내일 입을 옷과 장난감 스스로 정리하기",
  "산타할아버지께 고마운 마음 떠올리기",
  "일찍 포근하게 잠들기",
];

export default function TrackerPage() {
  const router = useRouter();
  const [now, setNow] = useState<Date | null>(null);
  const [checkedItems, setCheckedItems] = useState<string[]>([]);
  const [carrotsToday, setCarrotsToday] = useState<number>(0);
  const [timerModalMode, setTimerModalMode] = useState<HabitTimerMode | null>(null);
  const { note, activeProfileId, commerceStatus, habitStamps, toggleHabitStamp } = useSantaSession();
  const hasPremium = commerceStatus.hasPremiumContent;
  const premiumLoaded = commerceStatus.loaded;

  const getLocalTodayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  // 체크리스트 및 오늘 루돌프 당근 수를 기기에 저장해 탭을 오가도 초기화되지 않게 유지
  useEffect(() => {
    let loadedChecklist: string[] = [];
    try {
      const saved = window.localStorage.getItem(`santa_eve_checklist_${activeProfileId}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          loadedChecklist = parsed.filter((v): v is string => typeof v === "string");
        }
      }
    } catch {
      loadedChecklist = [];
    }
    setCheckedItems(loadedChecklist);

    try {
      const todayKey = getLocalTodayKey();
      const rawCarrots = window.localStorage.getItem(
        `santa_rudolph_carrots_${activeProfileId}_${todayKey}`
      );
      const parsed = rawCarrots ? parseInt(rawCarrots, 10) : 0;
      setCarrotsToday(Number.isFinite(parsed) ? Math.max(0, Math.min(5, parsed)) : 0);
    } catch {
      setCarrotsToday(0);
    }
  }, [activeProfileId]);

  const handleFeedCarrot = () => {
    setCarrotsToday((prev) => {
      const next = Math.min(5, prev + 1);
      try {
        const todayKey = getLocalTodayKey();
        window.localStorage.setItem(
          `santa_rudolph_carrots_${activeProfileId}_${todayKey}`,
          String(next)
        );
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    // 개발 환경 전용: ?eveAt=2026-12-24T21:30 으로 이브 시각을 미리 볼 수 있다 (운영 빌드에서는 제거됨)
    let offsetMs = 0;
    if (process.env.NODE_ENV !== "production") {
      const eveAt = new URLSearchParams(window.location.search).get("eveAt");
      const parsed = eveAt ? new Date(eveAt).getTime() : NaN;
      if (!Number.isNaN(parsed)) offsetMs = parsed - Date.now();
    }
    const tick = () => setNow(new Date(Date.now() + offsetMs));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  const eveSpecialOpen = Boolean(now && hasPremium && isEveWindow(now));
  // 이브 스페셜 예고는 지금 산 이용권으로 다가오는 이브를 볼 수 있을 때만 보인다 (지난 뒤나 한참 전에는 숨김)
  const eveNotOverYet = now ? isEvePerkUsable(now) : false;

  const isChristmasDay = Boolean(now && now.getMonth() === 11 && now.getDate() === 25);
  const currentYear = now ? now.getFullYear() : 2026;
  const target = new Date(currentYear, 11, 25, 0, 0, 0);
  if (now && !isChristmasDay && now > target) {
    target.setFullYear(currentYear + 1);
  }
  const diffMs = now && !isChristmasDay ? Math.max(0, target.getTime() - now.getTime()) : 0;
  const days = Math.floor(diffMs / 86_400_000);
  const hours = Math.floor((diffMs % 86_400_000) / 3_600_000);
  const mins = Math.floor((diffMs % 3_600_000) / 60_000);
  const secs = Math.floor((diffMs % 60_000) / 1000);

  const activeStageIndex = isChristmasDay || days <= 0 ? 3 : days <= 1 ? 2 : days <= 7 ? 1 : 0;

  const toggleCheck = (item: string) => {
    setCheckedItems((prev) => {
      const next = prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item];
      try {
        window.localStorage.setItem(`santa_eve_checklist_${activeProfileId}`, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  return (
    <div className="relative flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] overflow-hidden select-none">
      <NorthPoleBackdrop intensity="normal" />

      <div className="relative z-10 flex-1 overflow-y-auto px-5 pt-6 pb-6 space-y-5">
        <header className="space-y-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#DFBC68]">
            <Compass className="w-3.5 h-3.5" />
            <span>NORTH POLE RADAR</span>
          </span>
          <h1 className="font-story text-2xl font-bold text-[#F7F2E7]">
            실시간 산타 썰매 추적
          </h1>
          <p className="text-xs text-[#C9C1B0]">
            산타할아버지와 루돌프가 지금 어디서 무엇을 준비하고 있는지 확인해 보세요.
          </p>
        </header>

        {eveSpecialOpen && now && (
          <EveSpecialTracker now={now} childName={note.childName} giftHint={note.giftHint} />
        )}

        {!eveSpecialOpen && (
        <>
        {/* 실시간 레이더 맵 카드 */}
        <section className="rounded-[24px] bg-gradient-to-b from-[#13203A] to-[#0D1628] border border-[#DFBC68]/35 p-4 space-y-4 shadow-xl">
          <div className="relative h-44 rounded-2xl bg-[#080F1E] border border-white/10 overflow-hidden flex items-center justify-center">
            <svg viewBox="0 0 320 170" className="w-full h-full">
              <defs>
                <radialGradient id="radarGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#DFBC68" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#080F1E" stopOpacity="0" />
                </radialGradient>
              </defs>
              <rect width="320" height="170" fill="#080F1E" />
              <circle cx="160" cy="85" r="72" fill="url(#radarGlow)" />
              <circle cx="160" cy="85" r="65" fill="none" stroke="#DFBC68" strokeOpacity="0.18" strokeDasharray="3 3" />
              <circle cx="160" cy="85" r="38" fill="none" stroke="#DFBC68" strokeOpacity="0.25" />
              <path
                d="M 45 42 Q 120 25, 165 65 T 278 122"
                fill="none"
                stroke="#DFBC68"
                strokeWidth="2"
                strokeDasharray="5 4"
                strokeOpacity="0.7"
              />
              {/* 북극 기점 */}
              <circle cx="45" cy="42" r="5" fill="#EDD18B" />
              {/* 현재 산타 위치 펄스 */}
              <circle
                cx={activeStageIndex === 0 ? 60 : activeStageIndex === 1 ? 128 : activeStageIndex === 2 ? 205 : 274}
                cy={activeStageIndex === 0 ? 40 : activeStageIndex === 1 ? 48 : activeStageIndex === 2 ? 96 : 121}
                r="10"
                fill="#BF262E"
                fillOpacity="0.35"
              />
              <circle
                cx={activeStageIndex === 0 ? 60 : activeStageIndex === 1 ? 128 : activeStageIndex === 2 ? 205 : 274}
                cy={activeStageIndex === 0 ? 40 : activeStageIndex === 1 ? 48 : activeStageIndex === 2 ? 96 : 121}
                r="4.5"
                fill="#FF6B6B"
              />
              {/* 한국 도착지 */}
              <circle cx="278" cy="122" r="4.5" fill="#34D399" />
              <text x="24" y="28" fill="#C9C1B0" fontSize="9">북극 공방</text>
              <text x="242" y="144" fill="#A7F3D0" fontSize="9">우리 집</text>
            </svg>

            <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] bg-[#0A1120]/85 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/10">
              <span className="inline-flex items-center gap-1 text-[#EDD18B] font-semibold">
                <MapPin className="w-3 h-3" />
                <span>{SLEIGH_STOPS[activeStageIndex].name}</span>
              </span>
              <span className="font-mono text-[#F7F2E7] tabular-nums">
                {days}일 {String(hours).padStart(2, "0")}:{String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-[#0A1120]/80 border border-white/10 p-2.5">
              <ThermometerSnowflake className="w-4 h-4 text-sky-300 mx-auto mb-1" />
              <div className="text-[10px] text-[#C9C1B0]">북극 기온</div>
              <div className="text-xs font-bold text-[#F7F2E7] mt-0.5">-18°C</div>
            </div>
            <div className="rounded-xl bg-[#0A1120]/80 border border-white/10 p-2.5">
              <Sparkles className="w-4 h-4 text-[#DFBC68] mx-auto mb-1" />
              <div className="text-[10px] text-[#C9C1B0]">루돌프 코 밝기</div>
              <div className="text-xs font-bold text-[#EDD18B] mt-0.5 tabular-nums">
                {carrotsToday >= 5 ? "100% MAX" : `${Math.min(100, 95 + carrotsToday)}%`}
              </div>
            </div>
            <div className="rounded-xl bg-[#0A1120]/80 border border-white/10 p-2.5">
              <Wind className="w-4 h-4 text-emerald-300 mx-auto mb-1" />
              <div className="text-[10px] text-[#C9C1B0]">썰매 상태</div>
              <div className="text-xs font-bold text-emerald-300 mt-0.5">
                {carrotsToday >= 5 ? "초고속 준비" : "출발 준비"}
              </div>
            </div>
          </div>

          {hasPremium && (
            <div className="rounded-xl bg-[#DFBC68]/12 border border-[#DFBC68]/40 p-3 text-[11px] text-[#F2DA9A]">
              <strong>[프리미엄 관제탑 스페셜]</strong> 요정 관제사가 우리 집 굴뚝 좌표를 최우선 황금 항로에 등록했어요!
            </div>
          )}

          {premiumLoaded && eveNotOverYet && (
            <div className="rounded-xl bg-[#0A1120]/80 border border-white/10 p-3 text-[11px] text-[#C9C1B0] flex items-start gap-2">
              {hasPremium ? (
                <Star className="w-4 h-4 text-[#DFBC68] shrink-0" />
              ) : (
                <Lock className="w-4 h-4 text-[#9B9384] shrink-0" />
              )}
              <span>
                {hasPremium
                  ? "이브 스페셜 추적이 12월 24일에 열려요. 썰매가 지도 위를 실시간으로 날아가는 모습을 볼 수 있어요."
                  : SHOW_SUBSCRIPTIONS
                  ? "이브 스페셜 추적은 보호자 구독 또는 10분 이상 이용권 구매 시 12월 24일에 열려요."
                  : "이브 스페셜 추적은 10분 이상 이용권 구매 시 12월 24일에 열려요."}
              </span>
            </div>
          )}
        </section>

        {/* 이동 경로 타임라인 */}
        <section className="rounded-[20px] bg-[#121C30]/90 border border-[#F6E8C6]/10 p-4 space-y-2.5">
          <h2 className="text-xs font-bold text-[#F7F2E7]">산타 썰매 비행 일정</h2>
          <div className="space-y-2">
            {SLEIGH_STOPS.map((stop, idx) => {
              const active = idx === activeStageIndex;
              return (
                <div
                  key={stop.id}
                  className={`flex items-center justify-between gap-2 p-3 rounded-xl border text-xs ${
                    active
                      ? "bg-[#DFBC68]/15 border-[#DFBC68]/50"
                      : "bg-[#0A1120]/70 border-white/[0.07]"
                  }`}
                >
                  <div>
                    <div className="font-semibold text-[#F7F2E7]">{stop.name}</div>
                    <div className="text-[11px] text-[#C9C1B0] mt-0.5">{stop.status}</div>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                      active
                        ? "bg-[#DFBC68] text-[#0E1628]"
                        : "bg-white/10 text-[#C9C1B0]"
                    }`}
                  >
                    {active ? "현재 위치" : `${stop.progress}%`}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
        </>
        )}

        {/* 루돌프 당근 주기 미니게임 (매일 5회 · 코 밝기 & 썰매 에너지 연동 · 원가 0원) */}
        <RudolphCarrotCard
          carrotsToday={carrotsToday}
          maxCarrots={5}
          onFeedCarrot={handleFeedCarrot}
        />

        {/* 산타 맞이 체크리스트 */}
        <section className="rounded-[20px] bg-[#121C30]/90 border border-[#F6E8C6]/10 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold text-[#F7F2E7]">산타 맞이 준비 미션</h2>
            <span className="text-[11px] text-[#EDD18B] tabular-nums">
              {checkedItems.length}/{EVE_CHECKLIST.length} 완료
            </span>
          </div>
          <div className="space-y-1.5">
            {EVE_CHECKLIST.map((item) => {
              const done = checkedItems.includes(item);
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => toggleCheck(item)}
                  className={`w-full p-3 rounded-xl border text-left flex items-center gap-2.5 text-xs transition cursor-pointer ${
                    done
                      ? "bg-emerald-500/12 border-emerald-400/35 text-emerald-200"
                      : "bg-[#0A1120]/70 border-white/10 text-[#F7F2E7]/85"
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 ${
                      done
                        ? "bg-emerald-400 border-emerald-400 text-[#0A1120]"
                        : "border-white/25"
                    }`}
                  >
                    {done && <Check className="w-3 h-3" />}
                  </span>
                  <span>{item}</span>
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => setTimerModalMode("brush")}
              className="py-2.5 px-3 rounded-xl bg-[#DFBC68]/15 hover:bg-[#DFBC68]/25 border border-[#DFBC68]/40 text-[11px] font-bold text-[#EDD18B] flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
            >
              <Timer className="w-3.5 h-3.5 text-[#DFBC68]" />
              <span>🪥 3분 양치 타이머</span>
            </button>
            <button
              type="button"
              onClick={() => setTimerModalMode("cleanup")}
              className="py-2.5 px-3 rounded-xl bg-[#DFBC68]/15 hover:bg-[#DFBC68]/25 border border-[#DFBC68]/40 text-[11px] font-bold text-[#EDD18B] flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
            >
              <Timer className="w-3.5 h-3.5 text-[#DFBC68]" />
              <span>🧸 5분 정리 타이머</span>
            </button>
          </div>
        </section>
      </div>

      <SantaHabitTimerModal
        open={timerModalMode !== null}
        initialMode={timerModalMode || "brush"}
        childName={note.childName}
        stamps={habitStamps}
        unlocked={commerceStatus.hasPaidPass}
        passLoaded={commerceStatus.loaded}
        onUnlockClick={() => router.push("/store?pick=prod_time_5m")}
        onAwardStamp={toggleHabitStamp}
        onClose={() => setTimerModalMode(null)}
      />

      <BottomTabNav />
    </div>
  );
}
