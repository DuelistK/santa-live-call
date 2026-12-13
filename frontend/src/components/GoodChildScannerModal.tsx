"use client";
// 북극 착한 어린이 지문 스캐너 모달 (3초 꾹 누르면 진동·마법 사운드·개인화 칭찬 판정 + 산타 칭찬 음성 재생, 원가 0원)

import React, { useCallback, useEffect, useRef, useState } from "react";
import { X, Fingerprint, Sparkles, RotateCcw, Volume2, Star } from "lucide-react";

interface GoodChildScannerModalProps {
  open: boolean;
  childName: string;
  praise: string;
  mission: string;
  stampsCount: number;
  onClose: () => void;
}

const SCAN_DURATION_MS = 2400;

const BADGE_TITLES = [
  "북극 최우수 착한 어린이",
  "반짝이는 황금별 어린이",
  "루돌프가 인정한 착한 어린이",
  "산타 요정 명예 친구",
];

function computeDailyScore(childName: string, stampsCount: number): {
  score: number;
  badge: string;
} {
  const today = new Date();
  const seedStr = `${today.getFullYear()}-${today.getMonth()}-${today.getDate()}-${childName || "santa"}`;
  let hash = 0;
  for (let i = 0; i < seedStr.length; i += 1) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  const base = 95 + (hash % 5); // 95 ~ 99
  const score = Math.min(100, base + (stampsCount >= 5 ? 1 : 0));
  const badge = BADGE_TITLES[hash % BADGE_TITLES.length];
  return { score, badge };
}

let sharedScannerAudioCtx: AudioContext | null = null;

async function playMagicChime(kind: "tick" | "complete", step = 0) {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    if (!sharedScannerAudioCtx || sharedScannerAudioCtx.state === "closed") {
      sharedScannerAudioCtx = new AudioCtx();
    }
    const ctx = sharedScannerAudioCtx;
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    const now = ctx.currentTime + 0.015;
    if (kind === "tick") {
      const notes = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
      const freq = notes[Math.min(notes.length - 1, step)];
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.09, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.24);
    } else {
      const chord = [523.25, 659.25, 783.99, 1046.5];
      chord.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        const t = now + idx * 0.08;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.11, t + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.6);
      });
    }
  } catch {
    // ignore WebAudio restrictions
  }
}

export function GoodChildScannerModal({
  open,
  childName,
  praise,
  mission,
  stampsCount,
  onClose,
}: GoodChildScannerModalProps) {
  const [phase, setPhase] = useState<"ready" | "scanning" | "result">("ready");
  const [progress, setProgress] = useState(0);
  const [hint, setHint] = useState("황금 원에 손가락을 3초간 꾹 눌러주세요");
  const [voicePlaying, setVoicePlaying] = useState(false);

  const rafRef = useRef<number | null>(null);
  const startAtRef = useRef<number>(0);
  const lastStepRef = useRef<number>(-1);
  const praiseAudioRef = useRef<HTMLAudioElement | null>(null);

  const stopPraiseAudio = useCallback(() => {
    if (praiseAudioRef.current) {
      praiseAudioRef.current.pause();
      praiseAudioRef.current.currentTime = 0;
    }
    setVoicePlaying(false);
  }, []);

  const cancelScan = useCallback((showEarlyHint: boolean) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setPhase((prev) => (prev === "result" ? "result" : "ready"));
    setProgress(0);
    if (showEarlyHint) {
      setHint("조금만 더 끝까지 꾹 눌러주세요!");
    }
  }, []);

  useEffect(() => {
    if (!open) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      stopPraiseAudio();
      setPhase("ready");
      setProgress(0);
      setHint("황금 원에 손가락을 3초간 꾹 눌러주세요");
    }
  }, [open, stopPraiseAudio]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (praiseAudioRef.current) {
        praiseAudioRef.current.pause();
      }
    };
  }, []);

  const startScan = (e: React.PointerEvent) => {
    e.preventDefault();
    if (phase === "result" || phase === "scanning") return;
    setPhase("scanning");
    startAtRef.current = performance.now();
    lastStepRef.current = -1;
    setHint("북극 요정이 착한 마음을 읽고 있어요...");

    const tick = (now: number) => {
      const elapsed = now - startAtRef.current;
      const pct = Math.min(100, (elapsed / SCAN_DURATION_MS) * 100);
      setProgress(pct);

      const step = Math.floor((pct / 100) * 6);
      if (step > lastStepRef.current && step < 6) {
        lastStepRef.current = step;
        playMagicChime("tick", step);
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate(20);
        }
      }

      if (pct >= 35 && pct < 72) {
        setHint("산타할아버지 마법 수첩과 대조하는 중...");
      } else if (pct >= 72 && pct < 100) {
        setHint("반짝이는 별빛 측정 완료 직전!");
      }

      if (pct >= 100) {
        rafRef.current = null;
        setPhase("result");
        playMagicChime("complete");
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate([40, 40, 80]);
        }
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  };

  const handlePlaySantaPraise = () => {
    if (voicePlaying) {
      stopPraiseAudio();
      return;
    }
    if (!praiseAudioRef.current) {
      praiseAudioRef.current = new Audio("/audio/santa-clips/big-praise.mp3");
      praiseAudioRef.current.onended = () => setVoicePlaying(false);
    }
    praiseAudioRef.current.currentTime = 0;
    praiseAudioRef.current
      .play()
      .then(() => setVoicePlaying(true))
      .catch(() => setVoicePlaying(false));
  };

  if (!open) return null;

  const displayName = childName && childName !== "우리 아이" ? childName : "우리 친구";
  const { score, badge } = computeDailyScore(displayName, stampsCount);
  const ringRadius = 62;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const dashOffset = ringCircumference * (1 - progress / 100);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#040812]/88 backdrop-blur-md p-4 select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[380px] rounded-[28px] bg-gradient-to-b from-[#14223D] via-[#0F192E] to-[#0A1120] border border-[#DFBC68]/40 p-5 space-y-5 shadow-[0_24px_70px_rgba(0,0,0,0.85)]"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1 text-[10.5px] font-bold tracking-wider uppercase text-[#DFBC68]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>NORTH POLE SCANNER</span>
            </span>
            <h2 className="font-story text-xl font-bold text-[#F7F2E7] mt-0.5">
              북극 착한 어린이 스캐너
            </h2>
          </div>
          <button
            type="button"
            aria-label="닫기"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#C9C1B0] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {phase !== "result" ? (
          <div className="flex flex-col items-center py-3 space-y-5">
            <div className="relative flex items-center justify-center">
              {/* 외곽 맥동 링 */}
              <div
                className={`absolute w-44 h-44 rounded-full border border-[#DFBC68]/25 transition-transform duration-300 ${
                  phase === "scanning" ? "scale-105 animate-pulse border-[#DFBC68]/55" : "scale-100"
                }`}
              />

              {/* SVG 프로그레스 링 */}
              <svg className="w-40 h-40 -rotate-90" viewBox="0 0 144 144">
                <circle
                  cx="72"
                  cy="72"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(246,232,198,0.12)"
                  strokeWidth="6"
                />
                <circle
                  cx="72"
                  cy="72"
                  r={ringRadius}
                  fill="none"
                  stroke="#DFBC68"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={dashOffset}
                />
              </svg>

              {/* 지문 터치 패드 */}
              <button
                type="button"
                aria-label="착한 어린이 지문 스캔 시작"
                onPointerDown={startScan}
                onPointerUp={() => {
                  if (phase === "scanning") cancelScan(true);
                }}
                onPointerLeave={() => {
                  if (phase === "scanning") cancelScan(true);
                }}
                onPointerCancel={() => {
                  if (phase === "scanning") cancelScan(true);
                }}
                onContextMenu={(e) => e.preventDefault()}
                className={`absolute w-28 h-28 rounded-full flex flex-col items-center justify-center overflow-hidden border-2 touch-none transition cursor-pointer ${
                  phase === "scanning"
                    ? "bg-[#DFBC68]/25 border-[#EDD18B] scale-95 shadow-[0_0_32px_rgba(223,188,104,0.5)]"
                    : "bg-[#0A1120] border-[#DFBC68]/50 hover:border-[#EDD18B] shadow-[0_0_24px_rgba(223,188,104,0.2)]"
                }`}
              >
                <Fingerprint
                  className={`w-12 h-12 transition-colors ${
                    phase === "scanning" ? "text-[#F7F2E7]" : "text-[#DFBC68]"
                  }`}
                />
                {phase === "scanning" && (
                  <div
                    className="pointer-events-none absolute inset-x-2 h-1 rounded-full bg-[#EDD18B] shadow-[0_0_12px_#EDD18B]"
                    style={{
                      top: `${15 + ((progress * 2.5) % 70)}%`,
                    }}
                  />
                )}
              </button>
            </div>

            <div className="text-center space-y-1.5 min-h-[48px]">
              <p className="text-sm font-bold text-[#EDD18B] tabular-nums">
                {phase === "scanning" ? `스캔 중... ${Math.round(progress)}%` : "손가락을 대고 꾹 눌러주세요"}
              </p>
              <p className="text-xs text-[#C9C1B0] break-keep">{hint}</p>
            </div>
          </div>
        ) : (
          <div className="space-y-4 text-center py-1">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/18 border border-emerald-400/40 text-emerald-300 text-xs font-bold">
              <Star className="w-3.5 h-3.5 fill-current" />
              <span>{badge}</span>
            </div>

            <div>
              <p className="text-xs text-[#C9C1B0]">
                <strong className="text-[#F7F2E7]">{displayName}</strong>의 오늘 착한 어린이 지수
              </p>
              <p className="font-story text-5xl font-extrabold text-[#EDD18B] mt-1 tabular-nums drop-shadow-[0_4px_18px_rgba(223,188,104,0.45)]">
                {score}%
              </p>
            </div>

            <div className="rounded-2xl bg-[#0A1120]/85 border border-[#DFBC68]/25 p-3.5 text-left space-y-2 text-xs">
              <p className="text-[#F7F2E7]/95 leading-relaxed break-keep">
                <span className="text-[#DFBC68] font-bold">산타 수첩 기록:</span>{" "}
                &ldquo;{praise}&rdquo; 모습이 북극에 반짝반짝 빛나고 있단다!
              </p>
              <p className="text-[11px] text-[#C9C1B0] pt-1.5 border-t border-white/[0.07] break-keep">
                오늘의 응원 약속: <span className="text-[#EDD18B] font-semibold">{mission}</span>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handlePlaySantaPraise}
                className="h-11 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
              >
                <Volume2 className="w-4 h-4" />
                <span>{voicePlaying ? "칭찬 멈춤" : "산타 칭찬 듣기"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  stopPraiseAudio();
                  setPhase("ready");
                  setProgress(0);
                  setHint("황금 원에 손가락을 3초간 꾹 눌러주세요");
                }}
                className="h-11 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-[#F7F2E7] font-semibold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>다시 스캔</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
