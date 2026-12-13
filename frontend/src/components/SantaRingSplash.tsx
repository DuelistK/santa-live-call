"use client";
// 산타링(SantaRing) 첫 진입 시그니처 브랜딩 스플래시 모션 + 북극 첼레스타/은방울 사운드
// - 세션당 1회만 루트(/) 진입 시 표시되며, 통화·결제·인증·관리자 경로를 방해하지 않는다.
// - 브라우저 자동재생 정책으로 소리가 대기 중일 때는 우아한 탭 안내로 즉시 종소리를 울릴 수 있다.

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Volume2 } from "lucide-react";
import { playSantaRingSignatureChime } from "@/lib/santaChimeAudio";

const SPLASH_SEEN_KEY = "santaring_splash_seen_v1";

/** 별빛 가루 좌표 (중심에서 바깥으로 퍼지는 고정 궤적) */
const STAR_SPARKS: Array<{
  dx: string;
  dy: string;
  size: number;
  delay: string;
}> = [
  { dx: "-68px", dy: "-48px", size: 4, delay: "0.46s" },
  { dx: "66px", dy: "-52px", size: 3.5, delay: "0.52s" },
  { dx: "-82px", dy: "8px", size: 3, delay: "0.56s" },
  { dx: "84px", dy: "12px", size: 4, delay: "0.49s" },
  { dx: "-54px", dy: "58px", size: 3.5, delay: "0.6s" },
  { dx: "56px", dy: "56px", size: 3, delay: "0.54s" },
  { dx: "0px", dy: "-86px", size: 4.5, delay: "0.44s" },
  { dx: "-18px", dy: "78px", size: 2.5, delay: "0.62s" },
];

export function SantaRingSplash() {
  const pathname = usePathname() || "/";
  const [phase, setPhase] = useState<"idle" | "playing" | "exiting" | "done">("idle");
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [soundPlayed, setSoundPlayed] = useState(false);
  const [ringPulseKey, setRingPulseKey] = useState(0);

  const exitTimerRef = useRef<number | null>(null);
  const doneTimerRef = useRef<number | null>(null);
  const dismissedRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (doneTimerRef.current !== null) {
      window.clearTimeout(doneTimerRef.current);
      doneTimerRef.current = null;
    }
  }, []);

  const finishSplash = useCallback(
    (exitDurationMs = 460) => {
      if (dismissedRef.current) return;
      dismissedRef.current = true;
      clearTimers();
      setPhase("exiting");
      doneTimerRef.current = window.setTimeout(() => {
        setPhase("done");
      }, exitDurationMs);
    },
    [clearTimers]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    // 루트(/) 진입에서만 재생한다 (결제, 통화, 로그인 콜백, 관리자 등은 즉시 표시)
    if (pathname !== "/") {
      setPhase("done");
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const forceSplash = params.get("splash") === "1";

    let alreadySeen = false;
    try {
      alreadySeen = window.sessionStorage.getItem(SPLASH_SEEN_KEY) === "1";
    } catch {
      alreadySeen = false;
    }

    if (alreadySeen && !forceSplash) {
      setPhase("done");
      return;
    }

    try {
      window.sessionStorage.setItem(SPLASH_SEEN_KEY, "1");
    } catch {
      // ignore storage errors
    }

    if (forceSplash) {
      params.delete("splash");
      const nextSearch = params.toString();
      window.history.replaceState(null, "", nextSearch ? `/?${nextSearch}` : "/");
    }

    dismissedRef.current = false;
    setPhase("playing");

    const prefersReduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let cancelled = false;
    // 기본 타이머: 동작 줄이기 시 짧게, 일반 환경은 2.2초 (오디오 대기 중이면 탭 여유를 0.6초 더 둠)
    const baseHoldMs = prefersReduced ? 1050 : 2200;
    exitTimerRef.current = window.setTimeout(() => {
      finishSplash(prefersReduced ? 260 : 480);
    }, baseHoldMs);

    void playSantaRingSignatureChime().then((played) => {
      if (cancelled || dismissedRef.current) return;
      if (played) {
        setSoundPlayed(true);
        setAudioBlocked(false);
      } else {
        setAudioBlocked(true);
        if (!prefersReduced) {
          clearTimers();
          exitTimerRef.current = window.setTimeout(() => {
            finishSplash(480);
          }, 2800);
        }
      }
    });

    return () => {
      cancelled = true;
      clearTimers();
    };
  }, [pathname, clearTimers, finishSplash]);

  // Escape / Enter / Space 키보드 건너뛰기 지원
  useEffect(() => {
    if (phase !== "playing") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        finishSplash(320);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, finishSplash]);

  // 브라우저 자동재생 차단 상태에서 사용자가 화면을 탭하면:
  // 즉시 북극 종소리 재생 + 황금 파동 한 번 더 피어오르게 한 뒤 부드럽게 입장
  const handleSurfaceTap = async () => {
    if (phase !== "playing") return;

    if (audioBlocked && !soundPlayed) {
      const played = await playSantaRingSignatureChime();
      if (played) {
        setSoundPlayed(true);
        setAudioBlocked(false);
        setRingPulseKey((k) => k + 1);
        clearTimers();
        // 5음 첼레스타 모티프의 절정과 여운을 감상할 수 있게 1.35초 뒤 부드럽게 열림
        exitTimerRef.current = window.setTimeout(() => {
          finishSplash(500);
        }, 1350);
        return;
      }
    }

    finishSplash(320);
  };

  if (phase === "idle" || phase === "done") {
    return null;
  }

  return (
    <div
      role="presentation"
      onClick={handleSurfaceTap}
      className={`absolute inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#060B18] select-none cursor-pointer transition-all duration-500 ease-out ${
        phase === "exiting"
          ? "opacity-0 scale-[1.035] pointer-events-none"
          : "opacity-100 scale-100"
      }`}
    >
      {/* 깊은 북극 밤하늘 + 절제된 오로라 글로우 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[380px] h-[260px] rounded-full bg-[#1C4D43]/28 blur-[95px] animate-splash-aurora"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[260px] h-[260px] rounded-full bg-[#DFBC68]/14 blur-[80px] animate-splash-glow"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 left-1/2 -translate-x-1/2 w-[320px] h-[200px] rounded-full bg-[#7C141A]/20 blur-[95px]"
      />

      {/* 중앙 시그니처 엠블럼 & 워드마크 */}
      <div className="relative z-10 flex flex-col items-center text-center px-8">
        {/* 황금 방울 + 공명 파동 링 + 별빛 가루 */}
        <div className="relative w-36 h-36 flex items-center justify-center">
          {/* 황금 파동 링 (소리가 울릴 때 key가 바뀌며 한 번 더 공명) */}
          <div
            key={`ripple-a-${ringPulseKey}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-4 rounded-full border border-[#DFBC68]/55 animate-splash-ring-1"
          />
          <div
            key={`ripple-b-${ringPulseKey}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-4 rounded-full border border-[#F8E7B4]/35 animate-splash-ring-2"
          />

          {/* 사방으로 은은하게 퍼지는 별빛 가루 8개 */}
          {STAR_SPARKS.map((spark, idx) => (
            <span
              key={`spark-${idx}-${ringPulseKey}`}
              aria-hidden="true"
              style={
                {
                  width: `${spark.size}px`,
                  height: `${spark.size}px`,
                  "--spark-x": spark.dx,
                  "--spark-y": spark.dy,
                  animationDelay: spark.delay,
                } as React.CSSProperties
              }
              className="pointer-events-none absolute rounded-full bg-[#F8E7B4] shadow-[0_0_8px_rgba(248,231,180,0.9)] animate-splash-spark"
            />
          ))}

          {/* 정교한 기하학 SVG: 북극 궤도 링 + 황금 썰매 방울 + 북극성 */}
          <svg
            viewBox="0 0 160 160"
            className="w-32 h-32 drop-shadow-[0_14px_28px_rgba(0,0,0,0.65)]"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="sr-brass-ring" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FAF0CE" />
                <stop offset="48%" stopColor="#DFBC68" />
                <stop offset="100%" stopColor="#9D7724" />
              </linearGradient>
              <radialGradient id="sr-bell-body" cx="38%" cy="30%" r="72%">
                <stop offset="0%" stopColor="#FFF6D6" />
                <stop offset="38%" stopColor="#E6C26B" />
                <stop offset="78%" stopColor="#B88E34" />
                <stop offset="100%" stopColor="#7C5B18" />
              </radialGradient>
              <radialGradient id="sr-medallion" cx="50%" cy="35%" r="70%">
                <stop offset="0%" stopColor="#1A2847" />
                <stop offset="100%" stopColor="#091020" />
              </radialGradient>
            </defs>

            {/* 안쪽 깊은 야간 메달리온 */}
            <circle
              cx="80"
              cy="80"
              r="54"
              fill="url(#sr-medallion)"
              stroke="#DFBC68"
              strokeOpacity="0.22"
              strokeWidth="1"
            />

            {/* 그려지는 바깥 황금 링 (Santa'Ring' 시그니처) */}
            <circle
              cx="80"
              cy="80"
              r="62"
              fill="none"
              stroke="url(#sr-brass-ring)"
              strokeWidth="1.6"
              strokeLinecap="round"
              transform="rotate(-90 80 80)"
              className="animate-splash-orbit-draw"
            />

            {/* 미세한 내측 점선 궤도 */}
            <circle
              cx="80"
              cy="80"
              r="57"
              fill="none"
              stroke="#EDD18B"
              strokeOpacity="0.32"
              strokeWidth="0.75"
              strokeDasharray="1.5 5"
            />

            {/* 상단 12시 북극성 4각 별 */}
            <path
              d="M80 11 L82.4 17.6 L89 20 L82.4 22.4 L80 29 L77.6 22.4 L71 20 L77.6 17.6 Z"
              fill="#FAF0CE"
              className="animate-splash-star"
            />

            {/* 중앙 황금 썰매 방울 (살짝 흔들리며 울리는 중심축 80, 48) */}
            <g
              key={`bell-${ringPulseKey}`}
              style={{ transformOrigin: "80px 46px" }}
              className="animate-splash-bell-ring"
            >
              {/* 상단 걸이 고리 */}
              <circle
                cx="80"
                cy="49"
                r="5.5"
                fill="none"
                stroke="url(#sr-brass-ring)"
                strokeWidth="2.4"
              />
              {/* 방울 몸체 (고전적 벨 실루엣) */}
              <path
                d="M80 54 C66 54 57 65 56 80 L54 92 C53.4 95.8 56.2 98.5 60 98.5 L100 98.5 C103.8 98.5 106.6 95.8 106 92 L104 80 C103 65 94 54 80 54 Z"
                fill="url(#sr-bell-body)"
              />
              {/* 방울 하단 림 하이라이트 */}
              <path
                d="M57 93.5 Q80 97.5 103 93.5"
                fill="none"
                stroke="#FFF6D6"
                strokeOpacity="0.65"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
              {/* 방울 상단 빛 반사선 */}
              <path
                d="M66 66 C69 61 74 58.5 79 58.5"
                fill="none"
                stroke="#FFFBF0"
                strokeOpacity="0.6"
                strokeWidth="2"
                strokeLinecap="round"
              />
              {/* 방울 추(Clapper) */}
              <circle cx="80" cy="102.5" r="5.2" fill="#DFBC68" />
              <circle cx="78.5" cy="101.2" r="1.6" fill="#FFF8E2" fillOpacity="0.8" />
            </g>
          </svg>
        </div>

        {/* SantaRing 브랜드 워드마크 (단색 아이보리 + 앤틱 브라스 악센트, 그라데이션 텍스트 미사용) */}
        <div className="mt-5 space-y-2 animate-splash-wordmark">
          <h1 className="font-story text-[32px] font-bold tracking-[-0.02em] leading-none text-[#F7F2E7]">
            Santa<span className="text-[#EDD18B]">Ring</span>
          </h1>
          <p className="text-[12.5px] font-medium tracking-[0.06em] text-[#D8C9A3]">
            북극에서 울리는 첫 번째 전화
          </p>
        </div>
      </div>

      {/* 하단 사운드/건너뛰기 힌트: 자동재생 차단 시 탭하면 종소리 즉시 재생 */}
      <div className="absolute bottom-11 inset-x-0 z-10 flex flex-col items-center gap-2 px-6 animate-splash-hint">
        {audioBlocked && !soundPlayed ? (
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#121C30]/85 border border-[#DFBC68]/40 text-[11.5px] font-medium text-[#EDD18B] shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
            <Volume2 className="w-3.5 h-3.5 text-[#DFBC68] shrink-0" />
            <span>화면을 탭하면 북극의 종소리가 울려요</span>
          </div>
        ) : (
          <p className="text-[11px] tracking-[0.04em] text-[#A9A391]/70">
            {soundPlayed ? "북극과 연결 중이에요" : "화면을 탭해 바로 입장"}
          </p>
        )}
      </div>
    </div>
  );
}
