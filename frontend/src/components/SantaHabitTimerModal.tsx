"use client";
// 산타 3분 양치 · 5분 정리정돈 습관 타이머 모달
// 기존 사전 녹음 산타 음성 + 산타 영상 루프 + 캐럴 BGM만 사용해 런타임 원가 0원

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Sparkles,
  Star,
  CheckCircle2,
  Music,
  Timer,
  Lock,
  Crown,
} from "lucide-react";

export type HabitTimerMode = "brush" | "cleanup";

interface TimerStage {
  minRemainingSec: number; // 이 값 이상 남았을 때 해당 단계 표시 (내림차순 배치)
  badge: string;
  guide: string;
}

interface TimerModeConfig {
  id: HabitTimerMode;
  label: string;
  shortLabel: string;
  emoji: string;
  durationSec: number;
  startVoiceSrc: string;
  startCaption: string;
  midVoiceSrc: string;
  midCaption: string;
  completeVoiceSrc: string;
  completeCaption: string;
  stages: TimerStage[];
}

const TIMER_MODES: Record<HabitTimerMode, TimerModeConfig> = {
  brush: {
    id: "brush",
    label: "3분 양치 타이머",
    shortLabel: "3분 양치",
    emoji: "🪥",
    durationSec: 180,
    startVoiceSrc: "/audio/santa-clips/brush-teeth.mp3",
    startCaption: "호호호! 산타할아버지가 지켜보고 있단다. 치카치카 시작해 볼까?",
    midVoiceSrc: "/audio/santa-clips/stamp-praise-1.mp3",
    midCaption: "절반이나 닦았구나! 정말 기특해, 조금만 더 힘내자!",
    completeVoiceSrc: "/audio/santa-clips/stamp-complete.mp3",
    completeCaption: "우와, 3분 양치 대성공! 반짝반짝 하얀 치아 최고야!",
    stages: [
      { minRemainingSec: 145, badge: "1단계 · 앞니", guide: "윗니·아랫니 앞쪽부터 쓱쓱 닦아볼까?" },
      { minRemainingSec: 105, badge: "2단계 · 왼쪽 어금니", guide: "왼쪽 어금니 숨어 있는 세균도 치카치카!" },
      { minRemainingSec: 65, badge: "3단계 · 오른쪽 어금니", guide: "오른쪽 어금니도 반짝반짝 깨끗하게!" },
      { minRemainingSec: 25, badge: "4단계 · 안쪽과 혀", guide: "치아 안쪽과 혀까지 꼼꼼하게 닦아줘요!" },
      { minRemainingSec: 0, badge: "5단계 · 입 헹구기", guide: "거의 다 끝났어! 물로 깨끗이 헹구고 마무리!" },
    ],
  },
  cleanup: {
    id: "cleanup",
    label: "5분 정리정돈 타이머",
    shortLabel: "5분 정리",
    emoji: "🧸",
    durationSec: 300,
    startVoiceSrc: "/audio/santa-clips/cleanup.mp3",
    startCaption: "허허허! 장난감 친구들을 집으로 데려다주자. 5분 정리 출발!",
    midVoiceSrc: "/audio/santa-clips/stamp-praise-2.mp3",
    midCaption: "벌써 절반 넘게 정리했구나! 우리 집이 반짝반짝해지고 있어!",
    completeVoiceSrc: "/audio/santa-clips/stamp-complete.mp3",
    completeCaption: "우와, 5분 정리정돈 완벽 성공! 산타할아버지가 크게 칭찬해!",
    stages: [
      { minRemainingSec: 235, badge: "1단계 · 큰 장난감", guide: "큰 장난감과 인형부터 제자리에 쏙!" },
      { minRemainingSec: 170, badge: "2단계 · 책과 그림책", guide: "책과 그림책을 책장에 가지런히 꽂아볼까?" },
      { minRemainingSec: 105, badge: "3단계 · 작은 조각", guide: "바닥에 떨어진 블록·작은 조각을 바구니에 쏙쏙!" },
      { minRemainingSec: 45, badge: "4단계 · 옷과 가방", guide: "내일 입을 옷과 가방도 예쁘게 정리해요!" },
      { minRemainingSec: 0, badge: "5단계 · 반짝 점검", guide: "산타할아버지가 깜짝 놀랄 만큼 마지막 점검!" },
    ],
  },
};

const STAMP_SLOT_IDS = ["day-1", "day-2", "day-3", "day-4", "day-5"];

let sharedTimerAudioCtx: AudioContext | null = null;

async function playTimerChime(kind: "stage" | "complete") {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    if (!sharedTimerAudioCtx || sharedTimerAudioCtx.state === "closed") {
      sharedTimerAudioCtx = new AudioCtx();
    }
    const ctx = sharedTimerAudioCtx;
    if (ctx.state === "suspended") await ctx.resume();
    const now = ctx.currentTime + 0.02;
    const notes =
      kind === "complete"
        ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
        : [659.25, 880];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + idx * 0.085;
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(kind === "complete" ? 0.12 : 0.08, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.36);
    });
  } catch {
    // ignore audio block
  }
}

interface SantaHabitTimerModalProps {
  open: boolean;
  initialMode?: HabitTimerMode;
  childName: string;
  stamps: string[];
  unlocked: boolean;
  passLoaded?: boolean;
  onUnlockClick: () => void;
  onAwardStamp?: (slotId: string) => void;
  onClose: () => void;
}

export function SantaHabitTimerModal({
  open,
  initialMode = "brush",
  childName,
  stamps,
  unlocked,
  passLoaded = true,
  onUnlockClick,
  onAwardStamp,
  onClose,
}: SantaHabitTimerModalProps) {
  const [mode, setMode] = useState<HabitTimerMode>(initialMode);
  const config = TIMER_MODES[mode];

  const [remainingSec, setRemainingSec] = useState<number>(TIMER_MODES[initialMode].durationSec);
  const [running, setRunning] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [bgmEnabled, setBgmEnabled] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [santaTalking, setSantaTalking] = useState(false);
  const [caption, setCaption] = useState<string>(TIMER_MODES[initialMode].startCaption);
  const [stampAwarded, setStampAwarded] = useState(false);

  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const talkVideoRef = useRef<HTMLVideoElement | null>(null);
  const idleVideoRef = useRef<HTMLVideoElement | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const midPlayedRef = useRef(false);
  const lastStageIdxRef = useRef(0);

  const displayName =
    childName && childName !== "우리 아이" ? childName : "우리 아이";

  const currentStageIndex = useMemo(() => {
    const idx = config.stages.findIndex((s) => remainingSec >= s.minRemainingSec);
    return idx === -1 ? config.stages.length - 1 : idx;
  }, [config.stages, remainingSec]);

  const currentStage = config.stages[currentStageIndex];

  const stopAllAudio = useCallback(() => {
    if (voiceAudioRef.current) {
      voiceAudioRef.current.pause();
      voiceAudioRef.current.currentTime = 0;
    }
    if (bgmAudioRef.current) {
      bgmAudioRef.current.pause();
    }
    setSantaTalking(false);
  }, []);

  const releaseWakeLock = useCallback(() => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  }, []);

  const playSantaVoice = useCallback(
    (src: string, nextCaption: string) => {
      setCaption(nextCaption);
      if (!voiceEnabled) return;
      try {
        if (voiceAudioRef.current) {
          voiceAudioRef.current.pause();
        }
        const audio = new window.Audio(src);
        audio.volume = 0.96;
        voiceAudioRef.current = audio;
        audio.onplay = () => {
          setSantaTalking(true);
          if (bgmAudioRef.current) bgmAudioRef.current.volume = 0.06;
        };
        const finish = () => {
          setSantaTalking(false);
          if (bgmAudioRef.current) bgmAudioRef.current.volume = 0.18;
        };
        audio.onended = finish;
        audio.onerror = finish;
        audio.play().catch(() => {
          finish();
        });
      } catch {
        setSantaTalking(false);
      }
    },
    [voiceEnabled]
  );

  // 모달 열릴 때 초기 모드 반영, 닫힐 때 모든 재생·화면잠금 해제
  useEffect(() => {
    if (open) {
      const nextCfg = TIMER_MODES[initialMode];
      setMode(initialMode);
      setRemainingSec(nextCfg.durationSec);
      setRunning(false);
      setCompleted(false);
      setStampAwarded(false);
      setCaption(nextCfg.startCaption);
      midPlayedRef.current = false;
      lastStageIdxRef.current = 0;
    } else {
      stopAllAudio();
      releaseWakeLock();
      setRunning(false);
    }
  }, [open, initialMode, stopAllAudio, releaseWakeLock]);

  useEffect(() => {
    return () => {
      stopAllAudio();
      releaseWakeLock();
    };
  }, [stopAllAudio, releaseWakeLock]);

  // 산타 영상 레이어(1개만 활성 재생해 모바일 배터리/GPU 보호)
  useEffect(() => {
    if (!open) {
      talkVideoRef.current?.pause();
      idleVideoRef.current?.pause();
      return;
    }
    if (santaTalking) {
      talkVideoRef.current?.play().catch(() => {});
      const t = setTimeout(() => idleVideoRef.current?.pause(), 360);
      return () => clearTimeout(t);
    }
    idleVideoRef.current?.play().catch(() => {});
    const t = setTimeout(() => talkVideoRef.current?.pause(), 360);
    return () => clearTimeout(t);
  }, [open, santaTalking]);

  // 실행 중 화면 꺼짐 방지 (Wake Lock) + 캐럴 BGM 동기화
  useEffect(() => {
    if (!open || !running) {
      releaseWakeLock();
      if (bgmAudioRef.current) bgmAudioRef.current.pause();
      return;
    }

    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock?.request) {
      nav.wakeLock
        .request("screen")
        .then((sentinel) => {
          wakeLockRef.current = sentinel;
        })
        .catch(() => {});
    }

    if (bgmEnabled) {
      if (!bgmAudioRef.current) {
        const bgm = new window.Audio("/audio/christmas-carol-bgm.mp3");
        bgm.loop = true;
        bgm.volume = santaTalking ? 0.06 : 0.18;
        bgmAudioRef.current = bgm;
      }
      bgmAudioRef.current.volume = santaTalking ? 0.06 : 0.18;
      bgmAudioRef.current.play().catch(() => {});
    } else if (bgmAudioRef.current) {
      bgmAudioRef.current.pause();
    }
  }, [open, running, bgmEnabled, santaTalking, releaseWakeLock]);

  // 카운트다운 틱
  useEffect(() => {
    if (!open || !running) return;
    const timer = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, running]);

  // 단계 변화·중간 응원·완료 축하 트리거
  useEffect(() => {
    if (!open || !running) return;

    if (remainingSec === 0) {
      setRunning(false);
      setCompleted(true);
      if (bgmAudioRef.current) bgmAudioRef.current.pause();
      playTimerChime("complete");
      playSantaVoice(config.completeVoiceSrc, config.completeCaption);
      return;
    }

    const halfSec = Math.floor(config.durationSec / 2);
    if (!midPlayedRef.current && remainingSec === halfSec) {
      midPlayedRef.current = true;
      playTimerChime("stage");
      playSantaVoice(config.midVoiceSrc, config.midCaption);
      return;
    }

    if (currentStageIndex > lastStageIdxRef.current) {
      lastStageIdxRef.current = currentStageIndex;
      playTimerChime("stage");
      setCaption(currentStage.guide);
    }
  }, [
    open,
    running,
    remainingSec,
    config,
    currentStageIndex,
    currentStage.guide,
    playSantaVoice,
  ]);

  if (!open) return null;

  const handleSelectMode = (nextMode: HabitTimerMode) => {
    stopAllAudio();
    const nextCfg = TIMER_MODES[nextMode];
    setMode(nextMode);
    setRemainingSec(nextCfg.durationSec);
    setRunning(false);
    setCompleted(false);
    setStampAwarded(false);
    setCaption(nextCfg.startCaption);
    midPlayedRef.current = false;
    lastStageIdxRef.current = 0;
  };

  const handleToggleStartPause = () => {
    if (!unlocked) {
      onClose();
      onUnlockClick();
      return;
    }
    if (completed) {
      handleReset();
      return;
    }
    if (!running) {
      const isFreshStart = remainingSec === config.durationSec;
      setRunning(true);
      if (isFreshStart) {
        playTimerChime("stage");
        playSantaVoice(config.startVoiceSrc, config.startCaption);
      }
    } else {
      setRunning(false);
      if (voiceAudioRef.current) voiceAudioRef.current.pause();
      setSantaTalking(false);
    }
  };

  const handlePreviewVoice = () => {
    if (santaTalking) {
      stopAllAudio();
      return;
    }
    playTimerChime("stage");
    playSantaVoice(config.startVoiceSrc, config.startCaption);
  };

  const handleReset = () => {
    stopAllAudio();
    setRunning(false);
    setCompleted(false);
    setStampAwarded(false);
    setRemainingSec(config.durationSec);
    setCaption(config.startCaption);
    midPlayedRef.current = false;
    lastStageIdxRef.current = 0;
  };

  const nextEmptySlot = STAMP_SLOT_IDS.find((id) => !stamps.includes(id));

  const handleClaimStamp = () => {
    if (stampAwarded || !onAwardStamp || !nextEmptySlot) return;
    onAwardStamp(nextEmptySlot);
    setStampAwarded(true);
    playTimerChime("complete");
  };

  const mm = String(Math.floor(remainingSec / 60)).padStart(2, "0");
  const ss = String(remainingSec % 60).padStart(2, "0");
  const progress = Math.max(0, Math.min(1, 1 - remainingSec / config.durationSec));
  const ringRadius = 86;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progress);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 select-none"
      role="dialog"
      aria-modal="true"
      aria-label="산타 습관 타이머"
    >
      <div className="relative w-full max-w-[390px] max-h-[92dvh] overflow-y-auto rounded-[28px] bg-gradient-to-b from-[#16233E] via-[#101A2F] to-[#0A1120] border border-[#DFBC68]/40 shadow-[0_24px_70px_rgba(0,0,0,0.65)] p-5 text-[#F7F2E7] space-y-4">
        {/* 헤더 */}
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold text-[#DFBC68] tracking-wide">
                <Timer className="w-3.5 h-3.5" />
                <span>SANTA HABIT TIMER</span>
              </span>
              {passLoaded && (
                <span
                  className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[9px] font-bold border ${
                    unlocked
                      ? "bg-emerald-500/15 border-emerald-400/35 text-emerald-300"
                      : "bg-[#DFBC68]/18 border-[#DFBC68]/45 text-[#EDD18B]"
                  }`}
                >
                  <Crown className="w-2.5 h-2.5" />
                  <span>{unlocked ? "무제한 열림" : "5분권~ 이용권 특전"}</span>
                </span>
              )}
            </div>
            <h2 className="font-story text-lg font-bold text-[#F7F2E7] leading-snug">
              산타와 함께 {config.shortLabel} 미션
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-[#C9C1B0] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 모드 전환 탭 (3분 양치 / 5분 정리정돈) */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#0A1120]/85 border border-white/10">
          {(["brush", "cleanup"] as HabitTimerMode[]).map((id) => {
            const m = TIMER_MODES[id];
            const active = mode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleSelectMode(id)}
                className={`py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  active
                    ? "bg-[#DFBC68] text-[#0A1120] shadow"
                    : "text-[#C9C1B0] hover:text-[#F7F2E7]"
                }`}
              >
                <span aria-hidden="true">{m.emoji}</span>
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>

        {/* 중앙 원형 산타 영상 + 금빛 프로그레스 링 */}
        <div className="flex flex-col items-center space-y-3 pt-1">
          <div className="relative w-48 h-48 flex items-center justify-center">
            <svg
              viewBox="0 0 192 192"
              className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
            >
              <circle
                cx="96"
                cy="96"
                r={ringRadius}
                fill="none"
                stroke="rgba(246,232,198,0.12)"
                strokeWidth="7"
              />
              <circle
                cx="96"
                cy="96"
                r={ringRadius}
                fill="none"
                stroke={completed ? "#34D399" : "#DFBC68"}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                className="transition-[stroke-dashoffset] duration-700 ease-linear"
              />
            </svg>

            {/* 원형 산타 라이브 영상 */}
            <div className="relative w-40 h-40 rounded-full overflow-hidden border-2 border-[#DFBC68]/50 bg-[#080F1E] shadow-[0_0_30px_rgba(223,188,104,0.22)]">
              <video
                ref={idleVideoRef}
                src="/videos/santa-nodding.mp4"
                poster="/images/santa-portal-portrait.webp"
                muted
                loop
                playsInline
                preload="auto"
                className="absolute inset-0 w-full h-full object-cover object-top"
              />
              <video
                ref={talkVideoRef}
                src="/videos/santa-talking-extended.mp4"
                muted
                loop
                playsInline
                preload="auto"
                className={`absolute inset-0 w-full h-full object-cover object-top transition-opacity duration-300 ${
                  santaTalking ? "opacity-100" : "opacity-0"
                }`}
              />
              {santaTalking && (
                <div className="absolute bottom-2 inset-x-0 flex justify-center">
                  <span className="px-2 py-0.5 rounded-full bg-[#0A1120]/80 border border-[#DFBC68]/50 text-[9.5px] font-bold text-[#EDD18B] inline-flex items-center gap-1">
                    <Sparkles className="w-2.5 h-2.5" />
                    산타 응원 중
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* 남은 시간 + 현재 단계 */}
          <div className="text-center space-y-1">
            <div className="font-mono text-4xl font-extrabold tracking-wider text-[#F7F2E7] tabular-nums">
              {mm}:{ss}
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#DFBC68]/15 border border-[#DFBC68]/35 text-[11px] font-bold text-[#EDD18B]">
              {completed ? "✨ 미션 완료!" : currentStage.badge}
            </span>
          </div>

          {/* 단계 점 인디케이터 */}
          <div className="flex items-center gap-1.5">
            {config.stages.map((st, idx) => {
              const done = completed || idx < currentStageIndex;
              const current = !completed && idx === currentStageIndex;
              return (
                <span
                  key={st.badge}
                  className={`h-1.5 rounded-full transition-all ${
                    done
                      ? "w-6 bg-emerald-400"
                      : current
                      ? "w-8 bg-[#DFBC68]"
                      : "w-4 bg-white/15"
                  }`}
                />
              );
            })}
          </div>

          {/* 산타 응원 말풍선 */}
          <div className="w-full rounded-2xl bg-[#0A1120]/80 border border-[#F6E8C6]/12 px-3.5 py-2.5 text-center">
            <p className="text-xs text-[#F7F2E7]/95 leading-relaxed break-keep">
              “{caption}”
            </p>
          </div>
        </div>

        {/* 완료 시 칭찬 별 도장 보상 카드 */}
        {completed && (
          <div className="rounded-2xl bg-gradient-to-r from-emerald-500/18 to-[#DFBC68]/18 border border-emerald-400/40 p-3.5 space-y-2.5 text-center">
            <p className="text-xs font-bold text-emerald-200 flex items-center justify-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-300" />
              <span>{displayName}, {config.shortLabel} 미션 대성공!</span>
            </p>
            {onAwardStamp && nextEmptySlot && !stampAwarded ? (
              <button
                type="button"
                onClick={handleClaimStamp}
                className="w-full h-10 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
              >
                <Star className="w-4 h-4 fill-[#0A1120]" />
                <span>칭찬 별 도장 1개 바로 찍기 ({stamps.length + 1}/5)</span>
              </button>
            ) : stampAwarded ? (
              <p className="text-[11px] font-semibold text-[#EDD18B]">
                ★ 반짝이는 칭찬 별 도장 1개를 적립했어요! ({stamps.length}/5)
              </p>
            ) : (
              <p className="text-[11px] text-[#C9C1B0]">
                이미 별 도장 5개를 모두 모았어요! 정말 최고예요 ★
              </p>
            )}
          </div>
        )}

        {/* 메인 제어 버튼 (5분권 이상 모든 이용권 구매자 무제한, 미구매자는 10초 응원 미리듣기 + 잠금 해제 유도) */}
        {!passLoaded ? (
          <div className="h-12 rounded-full bg-white/[0.06] animate-pulse" />
        ) : unlocked ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleStartPause}
              className="flex-1 h-12 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] text-sm font-bold flex items-center justify-center gap-2 shadow-[0_10px_24px_rgba(223,188,104,0.28)] transition cursor-pointer active:scale-[0.98]"
            >
              {completed ? (
                <>
                  <RotateCcw className="w-4 h-4" />
                  <span>다시 도전하기</span>
                </>
              ) : running ? (
                <>
                  <Pause className="w-4 h-4 fill-current" />
                  <span>잠시 멈추기</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                  <span>
                    {remainingSec === config.durationSec ? "미션 시작하기" : "이어서 계속하기"}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleReset}
              aria-label="초기화"
              className="w-12 h-12 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 flex items-center justify-center text-[#C9C1B0] hover:text-[#F7F2E7] transition cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#DFBC68]/10 border border-[#DFBC68]/35 p-3 space-y-2.5">
            <div className="flex items-start gap-2">
              <Lock className="w-3.5 h-3.5 text-[#DFBC68] shrink-0 mt-0.5" />
              <p className="text-[11px] text-[#F7F2E7]/90 leading-snug break-keep">
                <strong className="text-[#EDD18B]">5분권(5,900원) 이상</strong> 이용권을 1장만
                구매해도 3분 양치·5분 정리정돈 타이머와 칭찬 도장 연동이 90일 내내 무제한 열려요.
              </p>
            </div>
            <div className="grid grid-cols-[auto_1fr] gap-2">
              <button
                type="button"
                onClick={handlePreviewVoice}
                className="h-11 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-[#F7F2E7] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>{santaTalking ? "멈추기" : "응원 미리듣기"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onUnlockClick();
                }}
                className="h-11 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] text-xs font-bold flex items-center justify-center gap-1.5 shadow-[0_8px_20px_rgba(223,188,104,0.28)] transition cursor-pointer active:scale-[0.98]"
              >
                <Crown className="w-3.5 h-3.5" />
                <span>이용권으로 무제한 열기</span>
              </button>
            </div>
          </div>
        )}

        {/* 하단 오디오 토글 + 안내 */}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setVoiceEnabled((v) => !v)}
              className={`px-2.5 py-1.5 rounded-full text-[10.5px] font-semibold border inline-flex items-center gap-1 transition cursor-pointer ${
                voiceEnabled
                  ? "bg-[#DFBC68]/15 border-[#DFBC68]/40 text-[#EDD18B]"
                  : "bg-white/[0.04] border-white/10 text-[#C9C1B0]"
              }`}
            >
              {voiceEnabled ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
              <span>산타 응원 {voiceEnabled ? "ON" : "OFF"}</span>
            </button>

            <button
              type="button"
              onClick={() => setBgmEnabled((v) => !v)}
              className={`px-2.5 py-1.5 rounded-full text-[10.5px] font-semibold border inline-flex items-center gap-1 transition cursor-pointer ${
                bgmEnabled
                  ? "bg-[#DFBC68]/15 border-[#DFBC68]/40 text-[#EDD18B]"
                  : "bg-white/[0.04] border-white/10 text-[#C9C1B0]"
              }`}
            >
              <Music className="w-3 h-3" />
              <span>캐럴 {bgmEnabled ? "ON" : "OFF"}</span>
            </button>
          </div>
          <span className="text-[10px] text-[#C9C1B0]/80">화면 꺼짐 방지 적용</span>
        </div>
      </div>
    </div>
  );
}
