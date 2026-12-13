"use client";
// 산타 추적 탭 인터랙션: '루돌프에게 당근 주기' 미니게임 (하루 5회, 코 밝기·썰매 에너지 연동, 원가 0원)

import React, { useState } from "react";
import { Sparkles, Check } from "lucide-react";

interface RudolphCarrotCardProps {
  carrotsToday: number;
  maxCarrots?: number;
  onFeedCarrot: () => void;
}

const RUDOLPH_REACTIONS = [
  "아삭아삭! 당근을 먹고 코가 더 밝게 빛나요!",
  "냠냠! 오늘 밤 썰매 비행 속도가 쑥 올라갔어요!",
  "와아 맛있다! 우리 집 굴뚝까지 1초 만에 날아갈래요!",
  "당근 파워 충전! 산타할아버지가 아주 흐뭇해하세요!",
  "에너지 100% 완충! 내일도 또 당근 주러 놀러 와요!",
];

function playCarrotCrunchSound(isMax: boolean) {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const notes = isMax ? [587.33, 739.99, 880, 1174.66] : [440, 587.33, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = ctx.currentTime + i * 0.065;
      osc.type = i === 0 ? "square" : "triangle";
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.exponentialRampToValueAtTime(i === 0 ? 0.035 : 0.065, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.22);
    });
    setTimeout(() => ctx.close().catch(() => {}), 650);
  } catch {
    // ignore
  }
}

export function RudolphCarrotCard({
  carrotsToday,
  maxCarrots = 5,
  onFeedCarrot,
}: RudolphCarrotCardProps) {
  const [popping, setPopping] = useState(false);
  const [reaction, setReaction] = useState<string>(
    "당근을 눌러 먹이면 루돌프 코가 더 반짝이고 썰매 에너지가 올라가요!"
  );

  const isFull = carrotsToday >= maxCarrots;
  const energyPct = Math.min(100, Math.round((carrotsToday / maxCarrots) * 100));
  const noseGlowRadius = 11 + carrotsToday * 2.4;

  const handleFeed = () => {
    if (isFull) return;
    const nextCount = carrotsToday + 1;
    onFeedCarrot();
    playCarrotCrunchSound(nextCount >= maxCarrots);
    setReaction(RUDOLPH_REACTIONS[Math.min(RUDOLPH_REACTIONS.length - 1, nextCount - 1)]);
    setPopping(true);
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(nextCount >= maxCarrots ? [30, 30, 60] : 20);
    }
    setTimeout(() => setPopping(false), 420);
  };

  return (
    <section className="rounded-[22px] bg-gradient-to-b from-[#16233E] to-[#10192D] border border-[#DFBC68]/30 p-4 space-y-3.5 shadow-lg">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-[#DFBC68]" />
          <h2 className="font-story text-sm font-bold text-[#F7F2E7]">
            루돌프 마구간 · 당근 주기
          </h2>
        </div>
        <span className="text-[11px] font-bold text-[#EDD18B] tabular-nums">
          오늘 {carrotsToday}/{maxCarrots}개
        </span>
      </div>

      <div className="flex items-center gap-3.5">
        {/* 귀여운 루돌프 SVG (당근 먹을수록 빨간 코 글로우 확대) */}
        <div
          className={`relative w-20 h-20 rounded-2xl bg-[#0A1120] border border-white/10 flex items-center justify-center shrink-0 transition-transform duration-300 ${
            popping ? "scale-105" : "scale-100"
          }`}
        >
          <svg viewBox="0 0 96 96" className="w-18 h-18">
            <defs>
              <radialGradient id="rudolphNoseGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FF4D4F" stopOpacity="0.95" />
                <stop offset="55%" stopColor="#FF4D4F" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#FF4D4F" stopOpacity="0" />
              </radialGradient>
            </defs>
            {/* 뿔 */}
            <path
              d="M32 30 L24 14 M28 22 L19 20 M64 30 L72 14 M68 22 L77 20"
              stroke="#C49A6C"
              strokeWidth="4"
              strokeLinecap="round"
            />
            {/* 귀 */}
            <ellipse cx="26" cy="40" rx="8" ry="5" fill="#8B5A2B" transform="rotate(-20 26 40)" />
            <ellipse cx="70" cy="40" rx="8" ry="5" fill="#8B5A2B" transform="rotate(20 70 40)" />
            {/* 얼굴 */}
            <ellipse cx="48" cy="54" rx="22" ry="20" fill="#9E6B3B" />
            <ellipse cx="48" cy="61" rx="14" ry="11" fill="#D9B38C" />
            {/* 눈 */}
            <circle cx="39" cy="48" r="2.8" fill="#0A1120" />
            <circle cx="57" cy="48" r="2.8" fill="#0A1120" />
            <circle cx="40" cy="47" r="0.9" fill="#FFFFFF" />
            <circle cx="58" cy="47" r="0.9" fill="#FFFFFF" />
            {/* 미소 */}
            <path
              d={popping || isFull ? "M42 66 Q48 72 54 66" : "M43 66 Q48 69 53 66"}
              fill="none"
              stroke="#5A371A"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            {/* 빛나는 빨간 코 */}
            <circle cx="48" cy="58" r={noseGlowRadius} fill="url(#rudolphNoseGlow)" />
            <circle cx="48" cy="58" r="6" fill="#EF233C" />
            <circle cx="46" cy="56" r="1.8" fill="#FFCCD5" />
          </svg>
          {popping && (
            <span className="pointer-events-none absolute -top-1 right-1 text-xs font-extrabold text-[#EDD18B] animate-bounce">
              +1
            </span>
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-2">
          <p className="text-xs text-[#F7F2E7]/90 leading-snug break-keep min-h-[34px]">
            {reaction}
          </p>

          {/* 썰매 비행 에너지 바 */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] text-[#C9C1B0]">
              <span>썰매 비행 에너지</span>
              <span className="font-bold text-[#EDD18B] tabular-nums">{energyPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-[#0A1120] border border-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#DFBC68] via-[#F2DA9A] to-emerald-400 transition-all duration-300"
                style={{ width: `${Math.max(8, energyPct)}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      <button
        type="button"
        disabled={isFull}
        onClick={handleFeed}
        className={`w-full h-10 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98] ${
          isFull
            ? "bg-emerald-500/18 border border-emerald-400/40 text-emerald-200 cursor-default"
            : "bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120]"
        }`}
      >
        {isFull ? (
          <>
            <Check className="w-4 h-4" />
            <span>오늘 루돌프 에너지 완충 완료! 내일 또 만나요</span>
          </>
        ) : (
          <>
            <span>🥕</span>
            <span>루돌프에게 아삭아삭 당근 먹이기</span>
          </>
        )}
      </button>
    </section>
  );
}
