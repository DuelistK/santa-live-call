"use client";
// 산타 추적 탭 인터랙션: '루돌프에게 당근 주기' 미니게임
// (하루 5회 · 첫 탭부터 선명한 효과음 · 5개 완충 시 오로라 부스터 & 산타 응원 음성 해금 · 원가 0원)

import React, { useEffect, useRef, useState } from "react";
import { Sparkles, Volume2, Award } from "lucide-react";

interface RudolphCarrotCardProps {
  carrotsToday: number;
  maxCarrots?: number;
  onFeedCarrot: () => void;
}

const RUDOLPH_REACTIONS = [
  "아삭아삭! 당근을 먹고 코가 더 밝게 빛나요!",
  "냠냠! 오늘 밤 썰매 비행 속도가 쑥 올라갔어요!",
  "와아 맛있다! 우리 집 굴뚝까지 1초 만에 날아갈래요!",
  "당근 파워 충전! 이제 1개만 더 주면 황금 부스터가 열려요!",
  "황금 오로라 부스터 발동! 산타할아버지가 특별 응원 음성을 보냈어요!",
];

export function RudolphCarrotCard({
  carrotsToday,
  maxCarrots = 5,
  onFeedCarrot,
}: RudolphCarrotCardProps) {
  const [popping, setPopping] = useState(false);
  const [voicePlaying, setVoicePlaying] = useState(false);
  const [reaction, setReaction] = useState<string>(() =>
    carrotsToday >= maxCarrots
      ? RUDOLPH_REACTIONS[4]
      : "당근 5개를 다 먹이면 황금 오로라 부스터와 산타 특별 응원 음성이 열려요!"
  );

  const audioCtxRef = useRef<AudioContext | null>(null);
  const santaAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (carrotsToday >= maxCarrots) {
      setReaction(RUDOLPH_REACTIONS[4]);
    } else if (carrotsToday === 0) {
      setReaction("당근 5개를 다 먹이면 황금 오로라 부스터와 산타 특별 응원 음성이 열려요!");
    }
  }, [carrotsToday, maxCarrots]);

  useEffect(() => {
    return () => {
      if (santaAudioRef.current) {
        santaAudioRef.current.pause();
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  const playCarrotCrunchSound = async (isMax: boolean) => {
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    try {
      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      // 모바일/데스크톱 첫 탭에서도 소리가 끊기지 않도록 resume 완료 후 오실레이터를 예약한다
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
      const base = ctx.currentTime + 0.015;
      const notes = isMax
        ? [523.25, 659.25, 783.99, 1046.5]
        : [392.0, 523.25, 659.25];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t = base + i * 0.075;
        osc.type = i === 0 ? "triangle" : "sine";
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.13, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.26);
      });
    } catch {
      // ignore WebAudio restrictions
    }
  };

  const toggleRewardVoice = () => {
    if (voicePlaying && santaAudioRef.current) {
      santaAudioRef.current.pause();
      santaAudioRef.current.currentTime = 0;
      setVoicePlaying(false);
      return;
    }
    try {
      if (!santaAudioRef.current) {
        santaAudioRef.current = new Audio("/audio/santa-clips/big-praise.mp3");
        santaAudioRef.current.onended = () => setVoicePlaying(false);
      }
      santaAudioRef.current.currentTime = 0;
      santaAudioRef.current
        .play()
        .then(() => setVoicePlaying(true))
        .catch(() => setVoicePlaying(false));
    } catch {
      setVoicePlaying(false);
    }
  };

  const isFull = carrotsToday >= maxCarrots;
  const energyPct = Math.min(100, Math.round((carrotsToday / maxCarrots) * 100));
  const noseGlowRadius = 11 + carrotsToday * 2.6;

  const handleFeed = () => {
    if (isFull) return;
    const nextCount = carrotsToday + 1;
    const reachedMax = nextCount >= maxCarrots;
    onFeedCarrot();
    void playCarrotCrunchSound(reachedMax);
    setReaction(RUDOLPH_REACTIONS[Math.min(RUDOLPH_REACTIONS.length - 1, nextCount - 1)]);
    setPopping(true);
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(reachedMax ? [35, 35, 70] : 22);
    }
    setTimeout(() => setPopping(false), 420);

    // 5개 완충 달성 시 산타의 특별 칭찬 응원 음성 자동 재생
    if (reachedMax) {
      setTimeout(() => {
        try {
          if (!santaAudioRef.current) {
            santaAudioRef.current = new Audio("/audio/santa-clips/big-praise.mp3");
            santaAudioRef.current.onended = () => setVoicePlaying(false);
          }
          santaAudioRef.current.currentTime = 0;
          santaAudioRef.current
            .play()
            .then(() => setVoicePlaying(true))
            .catch(() => setVoicePlaying(false));
        } catch {
          // ignore
        }
      }, 360);
    }
  };

  return (
    <section
      className={`rounded-[22px] p-4 space-y-3.5 shadow-lg border transition-colors ${
        isFull
          ? "bg-gradient-to-b from-[#1D2B4C] to-[#111B31] border-[#DFBC68]/65 shadow-[0_0_24px_rgba(223,188,104,0.18)]"
          : "bg-gradient-to-b from-[#16233E] to-[#10192D] border-[#DFBC68]/30"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-[#DFBC68]" />
          <h2 className="font-story text-sm font-bold text-[#F7F2E7]">
            루돌프 마구간 · 당근 주기
          </h2>
        </div>
        {isFull ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#DFBC68]/20 border border-[#DFBC68]/50 text-[10px] font-bold text-[#EDD18B]">
            <Award className="w-3 h-3" />
            <span>오로라 부스터 ON</span>
          </span>
        ) : (
          <span className="text-[11px] font-bold text-[#EDD18B] tabular-nums">
            오늘 {carrotsToday}/{maxCarrots}개
          </span>
        )}
      </div>

      <div className="flex items-center gap-3.5">
        {/* 귀여운 루돌프 SVG (당근 먹을수록 빨간 코 글로우 확대 + 완충 시 황금 오로라 링) */}
        <div
          className={`relative w-20 h-20 rounded-2xl bg-[#0A1120] border flex items-center justify-center shrink-0 transition-all duration-300 ${
            isFull
              ? "border-[#DFBC68]/70 shadow-[0_0_20px_rgba(223,188,104,0.35)]"
              : "border-white/10"
          } ${popping ? "scale-105" : "scale-100"}`}
        >
          <svg viewBox="0 0 96 96" className="w-18 h-18">
            <defs>
              <radialGradient id="rudolphNoseGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FF4D4F" stopOpacity="0.95" />
                <stop offset="55%" stopColor="#FF4D4F" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#FF4D4F" stopOpacity="0" />
              </radialGradient>
            </defs>
            {isFull && (
              <circle
                cx="48"
                cy="48"
                r="42"
                fill="none"
                stroke="#DFBC68"
                strokeOpacity="0.45"
                strokeWidth="2"
                strokeDasharray="4 4"
              />
            )}
            <path
              d="M32 30 L24 14 M28 22 L19 20 M64 30 L72 14 M68 22 L77 20"
              stroke="#C49A6C"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <ellipse cx="26" cy="40" rx="8" ry="5" fill="#8B5A2B" transform="rotate(-20 26 40)" />
            <ellipse cx="70" cy="40" rx="8" ry="5" fill="#8B5A2B" transform="rotate(20 70 40)" />
            <ellipse cx="48" cy="54" rx="22" ry="20" fill="#9E6B3B" />
            <ellipse cx="48" cy="61" rx="14" ry="11" fill="#D9B38C" />
            <circle cx="39" cy="48" r="2.8" fill="#0A1120" />
            <circle cx="57" cy="48" r="2.8" fill="#0A1120" />
            <circle cx="40" cy="47" r="0.9" fill="#FFFFFF" />
            <circle cx="58" cy="47" r="0.9" fill="#FFFFFF" />
            <path
              d={popping || isFull ? "M42 66 Q48 72 54 66" : "M43 66 Q48 69 53 66"}
              fill="none"
              stroke="#5A371A"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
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

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] text-[#C9C1B0]">
              <span>썰매 비행 에너지</span>
              <span className="font-bold text-[#EDD18B] tabular-nums">
                {isFull ? "100% MAX" : `${energyPct}%`}
              </span>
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

      {isFull ? (
        <div className="space-y-2">
          <button
            type="button"
            onClick={toggleRewardVoice}
            className="w-full h-10 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
          >
            <Volume2 className={`w-4 h-4 ${voicePlaying ? "animate-pulse" : ""}`} />
            <span>
              {voicePlaying ? "산타 응원 음성 멈춤" : "보상 해금 · 산타 특별 응원 듣기"}
            </span>
          </button>
          <p className="text-center text-[10.5px] text-emerald-300/90 font-medium">
            오늘의 루돌프 최고 친구 달성 ★ · 레이더 코 밝기 100% MAX 적용됨
          </p>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleFeed}
          className="w-full h-10 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
        >
          <span>🥕</span>
          <span>루돌프에게 아삭아삭 당근 먹이기 ({maxCarrots - carrotsToday}개 남음)</span>
        </button>
      )}
    </section>
  );
}
