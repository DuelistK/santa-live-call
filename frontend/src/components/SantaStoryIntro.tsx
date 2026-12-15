"use client";
// 북극 동화 3막 시네마틱 스토리보드 + 퍼블릭 도메인 크리스마스 캐롤 BGM + 3단계 부모님 비밀수첩 마법사 + 황금 봉인 의식

import Link from "next/link";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Gift,
  Heart,
  Minus,
  Music,
  Phone,
  Plus,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";
import { SecretSantaNote } from "@/types/santa";
import { DEFAULT_AVATAR_PROVIDER } from "@/lib/features";
import { WaxSealStamp } from "@/components/WaxSealStamp";

const MIN_CHILD_AGE = 0;
const MAX_CHILD_AGE = 15;

function parseChildAgeNum(raw: string): number {
  const parsed = parseInt(raw, 10);
  if (Number.isNaN(parsed)) return 6;
  return Math.min(MAX_CHILD_AGE, Math.max(MIN_CHILD_AGE, parsed));
}


const QUICK_PRAISES = [
  {
    label: "친구와 사이좋게 지냄",
    value: "올해도 건강하고 밝게 자라며 친구들과 사이좋게 지낸 일",
  },
  {
    label: "골고루 밥 잘 먹음",
    value: "편식하지 않고 반찬을 골고루 맛있게 먹은 일",
  },
  {
    label: "스스로 정리정돈",
    value: "가방과 장난감을 스스로 제자리에 잘 정리한 일",
  },
  {
    label: "씩씩한 등원",
    value: "아침마다 울지 않고 씩씩하게 인사하며 등원한 일",
  },
];

const QUICK_MISSIONS = [
  {
    label: "일찍 자고 양치하기",
    value: "밤에 일찍 잠자리에 들고 스스로 깨끗이 양치질하기",
  },
  {
    label: "9시 전 잠자리 들기",
    value: "밤 9시 전에 스스로 잠자리에 들기",
  },
  {
    label: "장난감 정리하기",
    value: "놀고 난 장난감은 스스로 정리하기",
  },
  {
    label: "약속 시간만 영상 보기",
    value: "유튜브와 영상은 부모님과 약속한 시간만 보기",
  },
];

const STORY_SNOWFLAKES = [
  { left: "11%", size: 2.5, duration: "13s", delay: "0s", opacity: 0.55 },
  { left: "26%", size: 2, duration: "16s", delay: "1.8s", opacity: 0.4 },
  { left: "43%", size: 3, duration: "12s", delay: "0.6s", opacity: 0.5 },
  { left: "61%", size: 2, duration: "15s", delay: "2.4s", opacity: 0.45 },
  { left: "77%", size: 2.5, duration: "14s", delay: "1.1s", opacity: 0.55 },
  { left: "89%", size: 2, duration: "17s", delay: "3.2s", opacity: 0.4 },
];

const STORY_CHAPTERS = [
  {
    id: "north-pole",
    headlineTop: "눈 내리는 오늘 밤,",
    headlineAccent: "북극 공방에 불이 켜졌어요",
    description:
      "오로라 아래 따뜻한 산타 마을에서 지금 이 순간에도 착한 아이들의 이름이 불리고 있답니다.",
    ctaLabel: "다음 이야기 보기",
  },
  {
    id: "magic-book",
    headlineTop: "우리 아이의 작은 노력까지",
    headlineAccent: "산타는 모두 기억해요",
    description:
      "올 한 해 씩씩하게 자라온 순간과 칭찬해 주고 싶은 마음을 산타의 비밀 수첩에 미리 적어둘 수 있어요.",
    ctaLabel: "산타할아버지 만나러 가기",
  },
  {
    id: "living-santa",
    headlineTop: "아이의 평생에 남을",
    headlineAccent: "마법 같은 시간이 시작됩니다",
    description:
      "산타할아버지가 아이의 이름을 직접 부르며 다정하게 말을 걸어줄 거예요. 먼저 부모님만 몰래 준비해 볼까요?",
    ctaLabel: "비밀 수첩 적고 시작하기",
  },
] as const;

interface SantaStoryIntroProps {
  initialNote: SecretSantaNote;
  preloadedCarolAudio?: HTMLAudioElement | null;
  onComplete: (savedNote: SecretSantaNote, startCallNow: boolean) => void;
  onSkip: () => void;
}

export function SantaStoryIntro({
  initialNote,
  preloadedCarolAudio = null,
  onComplete,
  onSkip,
}: SantaStoryIntroProps) {
  const [phase, setPhase] = useState<"story" | "wizard" | "sealing">("story");
  const [chapterIdx, setChapterIdx] = useState(0);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [draft, setDraft] = useState<SecretSantaNote>(initialNote);
  const [carolPlaying, setCarolPlaying] = useState(false);
  const [carolBlockedByBrowser, setCarolBlockedByBrowser] = useState(false);
  const [userMutedCarol, setUserMutedCarol] = useState(false);
  const [playingTeaser, setPlayingTeaser] = useState(false);
  const [sealReady, setSealReady] = useState(false);

  const carolAudioRef = useRef<HTMLAudioElement | null>(preloadedCarolAudio);
  const userMutedRef = useRef(false);
  const playingTeaserRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const teaserAudioRef = useRef<HTMLAudioElement | null>(null);
  const santaPreviewVideoRef = useRef<HTMLVideoElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    userMutedRef.current = userMutedCarol;
  }, [userMutedCarol]);

  useEffect(() => {
    playingTeaserRef.current = playingTeaser;
  }, [playingTeaser]);

  // 퍼블릭 도메인 크리스마스 캐롤 BGM (Silent Night + We Wish You a Merry Christmas)
  const startCarolPlayback = useCallback(() => {
    if (typeof window === "undefined") return;
    if (userMutedRef.current || playingTeaserRef.current) return;
    if (!carolAudioRef.current) {
      const audio = new window.Audio("/audio/christmas-carol-bgm.mp3");
      audio.loop = true;
      audio.volume = 0.34;
      carolAudioRef.current = audio;
    }
    const audio = carolAudioRef.current;
    audio.loop = true;
    audio.volume = 0.34;
    if (!audio.paused) {
      setCarolPlaying(true);
      setCarolBlockedByBrowser(false);
      return;
    }
    audio
      .play()
      .then(() => {
        setCarolPlaying(true);
        setCarolBlockedByBrowser(false);
      })
      .catch(() => {
        setCarolPlaying(false);
        setCarolBlockedByBrowser(true);
      });
  }, []);

  const pauseCarolPlayback = useCallback(() => {
    if (carolAudioRef.current && !carolAudioRef.current.paused) {
      carolAudioRef.current.pause();
    }
    setCarolPlaying(false);
  }, []);

  useEffect(() => {
    startCarolPlayback();

    // 브라우저 자동재생 정책으로 대기 중일 때, 화면의 첫 click/touchend 시 자동으로 캐롤 시작
    // (캐롤 토글 버튼 자체를 누른 경우는 중복 토글 방지를 위해 제외)
    const handleUnlockGesture = (ev: Event) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest("[data-carol-toggle='true']")) return;
      if (userMutedRef.current || playingTeaserRef.current) return;
      if (carolAudioRef.current && !carolAudioRef.current.paused) {
        setCarolPlaying(true);
        setCarolBlockedByBrowser(false);
        return;
      }
      startCarolPlayback();
    };

    window.addEventListener("click", handleUnlockGesture, true);
    window.addEventListener("touchend", handleUnlockGesture, true);
    window.addEventListener("keydown", handleUnlockGesture, true);

    return () => {
      window.removeEventListener("click", handleUnlockGesture, true);
      window.removeEventListener("touchend", handleUnlockGesture, true);
      window.removeEventListener("keydown", handleUnlockGesture, true);
      if (carolAudioRef.current) {
        carolAudioRef.current.pause();
        carolAudioRef.current = null;
      }
      if (teaserAudioRef.current) {
        teaserAudioRef.current.pause();
        teaserAudioRef.current = null;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [startCarolPlayback]);

  // 황금 왁스실 봉인 시 '쿵' 찍히는 소리와 은은한 차임 효과음
  const playSealChime = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      // 도장이 닿는 순간(봉인 동작의 약 0.4초)에 낮고 짧은 '쿵'
      const thudAt = now + 0.38;
      const thud = ctx.createOscillator();
      const thudGain = ctx.createGain();
      thud.type = "sine";
      thud.frequency.setValueAtTime(120, thudAt);
      thud.frequency.exponentialRampToValueAtTime(42, thudAt + 0.18);
      thudGain.gain.setValueAtTime(0.0001, thudAt);
      thudGain.gain.exponentialRampToValueAtTime(0.32, thudAt + 0.008);
      thudGain.gain.exponentialRampToValueAtTime(0.0001, thudAt + 0.24);
      thud.connect(thudGain);
      thudGain.connect(ctx.destination);
      thud.start(thudAt);
      thud.stop(thudAt + 0.26);

      // 쿵 뒤에 반짝이는 차임
      const chimeAt = now + 0.5;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, chimeAt + idx * 0.09);
        gain.gain.setValueAtTime(0.0001, chimeAt + idx * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.055, chimeAt + idx * 0.09 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, chimeAt + idx * 0.09 + 0.9);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(chimeAt + idx * 0.09);
        osc.stop(chimeAt + idx * 0.09 + 0.95);
      });
    } catch {
      // ignore
    }
  }, []);

  // 3막 도달 시 실시간 산타 비디오 재생 보장
  useEffect(() => {
    if (phase === "story" && chapterIdx === 2) {
      santaPreviewVideoRef.current?.play().catch(() => {});
    }
  }, [phase, chapterIdx]);

  const stopTeaserAudio = () => {
    if (teaserAudioRef.current) {
      teaserAudioRef.current.pause();
      teaserAudioRef.current = null;
    }
    setPlayingTeaser(false);
  };

  const toggleCarolButton = () => {
    if (carolPlaying) {
      setUserMutedCarol(true);
      userMutedRef.current = true;
      setCarolBlockedByBrowser(false);
      pauseCarolPlayback();
    } else {
      stopTeaserAudio();
      setUserMutedCarol(false);
      userMutedRef.current = false;
      playingTeaserRef.current = false;
      startCarolPlayback();
    }
  };

  const toggleSantaVoiceTeaser = () => {
    if (typeof window === "undefined") return;
    if (playingTeaser) {
      stopTeaserAudio();
      if (!userMutedRef.current) {
        playingTeaserRef.current = false;
        startCarolPlayback();
      }
      return;
    }
    stopTeaserAudio();
    pauseCarolPlayback();
    const audio = new window.Audio("/audio/santa-tuning-after.mp3?v=2");
    teaserAudioRef.current = audio;
    setPlayingTeaser(true);
    audio.onended = () => {
      setPlayingTeaser(false);
      playingTeaserRef.current = false;
      if (!userMutedRef.current) {
        startCarolPlayback();
      }
    };
    audio.onerror = () => setPlayingTeaser(false);
    audio.play().catch(() => setPlayingTeaser(false));
  };

  const goNextChapter = () => {
    stopTeaserAudio();
    if (chapterIdx < STORY_CHAPTERS.length - 1) {
      setChapterIdx((prev) => prev + 1);
    } else {
      setPhase("wizard");
      setWizardStep(1);
    }
  };

  const goPrevChapter = () => {
    stopTeaserAudio();
    if (chapterIdx > 0) {
      setChapterIdx((prev) => prev - 1);
    }
  };

  const handleFinishWizard = () => {
    const cleanedAge =
      draft.childAge.trim() === ""
        ? "6"
        : String(parseChildAgeNum(draft.childAge));
    const cleaned: SecretSantaNote = {
      ...draft,
      childName: draft.childName.trim(),
      childAge: cleanedAge,
      praise:
        draft.praise.trim() ||
        "올해도 건강하고 밝게 자라며 친구들과 사이좋게 지낸 일",
      mission:
        draft.mission.trim() ||
        "밤에 일찍 잠자리에 들고 스스로 깨끗이 양치질하기",
      giftHint: draft.giftHint.trim() || "크리스마스 깜짝 선물",
      avatarProvider: draft.avatarProvider || DEFAULT_AVATAR_PROVIDER,
    };
    setDraft(cleaned);
    setPhase("sealing");
    setSealReady(false);
    playSealChime();
    // 도장이 닿는 순간 휴대폰을 짧게 '툭' 울린다 (진동을 지원하는 기기만)
    setTimeout(() => {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(35);
      }
    }, 380);
    setTimeout(() => {
      setSealReady(true);
    }, 850);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (phase !== "story") return;
    touchStartXRef.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (phase !== "story" || touchStartXRef.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (dx < -45) {
      goNextChapter();
    } else if (dx > 45) {
      goPrevChapter();
    }
  };

  const currentChapter = STORY_CHAPTERS[chapterIdx];
  const displayChildName = draft.childName.trim() || "우리 아이";
  // 인사 미리보기는 산타가 아이를 부르는 말이라 "우리 우리 아이"처럼 겹치지 않게 이름이 없으면 "친구"로 부른다
  const hasChildName = draft.childName.trim().length > 0;
  const greetingName = hasChildName ? draft.childName.trim() : "친구";
  const currentAgeNum = parseChildAgeNum(draft.childAge);

  return (
    <div
      className="relative flex-1 flex flex-col justify-between bg-[#0A1120] text-[#F7F2E7] select-none overflow-hidden"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* 배경 시네마틱 미디어 레이어 */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden z-0">
        {/* 1막: 북극 산타 공방 */}
        <div
          className={`absolute inset-0 transition-opacity duration-1000 ${
            phase === "story" && chapterIdx === 0 ? "opacity-100" : "opacity-0"
          }`}
        >
          <img
            key={`np-${chapterIdx === 0 ? "active" : "idle"}`}
            src="/images/story-north-pole.webp"
            alt="오로라 아래 빛나는 북극 산타 공방"
            className="w-full h-full object-cover animate-ken-burns"
          />
        </div>

        {/* 2막 및 마법사: 황금 마법 수첩 */}
        <div
          className={`absolute inset-0 transition-opacity duration-1000 ${
            (phase === "story" && chapterIdx === 1) ||
            phase === "wizard" ||
            phase === "sealing"
              ? "opacity-100"
              : "opacity-0"
          }`}
        >
          <img
            key={`mb-${chapterIdx === 1 || phase !== "story" ? "active" : "idle"}`}
            src="/images/story-magic-book.webp"
            alt="벽난로 옆 산타의 마법 수첩"
            className={`w-full h-full object-cover transition-transform duration-1000 ${
              phase === "story"
                ? "animate-ken-burns"
                : "scale-105 brightness-[0.55] blur-[3px]"
            }`}
          />
        </div>

        {/* 3막: 살아 숨 쉬는 산타할아버지 */}
        <div
          className={`absolute inset-0 transition-opacity duration-1000 ${
            phase === "story" && chapterIdx === 2 ? "opacity-100" : "opacity-0"
          }`}
        >
          <video
            ref={santaPreviewVideoRef}
            src="/videos/santa-listening.mp4"
            poster="/images/santa-live-stage.webp"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            className="w-full h-full object-cover scale-[1.03]"
          />
        </div>

        {/* 가독성을 확보하는 차분한 상·하단 비네팅 */}
        <div className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#070C17]/85 via-[#070C17]/35 to-transparent" />
        <div
          className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#070C17] via-[#070C17]/92 to-transparent transition-all duration-700 ${
            phase === "story" ? "h-[58%]" : "h-[90%]"
          }`}
        />

        {/* 절제된 눈송이 */}
        {STORY_SNOWFLAKES.map((flake, i) => (
          <span
            key={i}
            className="absolute top-0 rounded-full bg-[#F7F2E7] animate-snow-drift"
            style={{
              left: flake.left,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              opacity: flake.opacity,
              animationDuration: flake.duration,
              animationDelay: flake.delay,
            }}
          />
        ))}
      </div>

      {/* 상단 내비게이션: 미니멀 진행 바 + 캐롤 음악 토글 + 건너뛰기 */}
      <header className="relative z-20 px-6 pt-5 space-y-3.5">
        {phase === "story" && (
          <div className="grid grid-cols-3 gap-1.5">
            {STORY_CHAPTERS.map((chap, idx) => (
              <button
                key={chap.id}
                type="button"
                aria-label={`${idx + 1}번째 장면으로 이동`}
                onClick={() => {
                  stopTeaserAudio();
                  setChapterIdx(idx);
                }}
                className="h-[3px] rounded-full bg-[#F7F2E7]/20 overflow-hidden cursor-pointer"
              >
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    idx <= chapterIdx ? "w-full bg-[#DFBC68]" : "w-0"
                  }`}
                />
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between">
          {phase === "wizard" ? (
            <button
              type="button"
              onClick={() => {
                if (wizardStep > 1) {
                  setWizardStep((s) => (s - 1) as 1 | 2 | 3);
                } else {
                  setPhase("story");
                  setChapterIdx(2);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill text-xs font-medium text-[#F7F2E7]/85 hover:text-[#F7F2E7] transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#DFBC68]" />
              <span>이전</span>
            </button>
          ) : (
            <button
              type="button"
              data-carol-toggle="true"
              onClick={toggleCarolButton}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill text-[11px] font-medium transition cursor-pointer ${
                carolPlaying
                  ? "border-[#DFBC68]/55 text-[#F2DA9A]"
                  : carolBlockedByBrowser && !userMutedCarol
                  ? "border-[#DFBC68]/45 text-[#EDD18B]"
                  : "text-[#C9C1B0] hover:text-[#F7F2E7]"
              }`}
            >
              {carolPlaying ? (
                <>
                  <Music className="w-3.5 h-3.5 text-[#DFBC68]" />
                  <span>캐롤 재생 중</span>
                </>
              ) : carolBlockedByBrowser && !userMutedCarol ? (
                <>
                  <Music className="w-3.5 h-3.5 text-[#DFBC68]" />
                  <span>터치하면 캐롤 시작</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-3.5 h-3.5 text-[#C9C1B0]" />
                  <span>캐롤 꺼짐</span>
                </>
              )}
            </button>
          )}

          {phase !== "sealing" && (
            <button
              type="button"
              onClick={() => {
                stopTeaserAudio();
                pauseCarolPlayback();
                onSkip();
              }}
              className="px-3 py-1.5 rounded-full text-xs font-medium text-[#C9C1B0] hover:text-[#F7F2E7] transition cursor-pointer"
            >
              건너뛰기
            </button>
          )}
        </div>
      </header>

      {/* PHASE 1: 3막 시네마틱 스토리 */}
      {phase === "story" && (
        <section
          key={currentChapter.id}
          className="relative z-20 mt-auto px-7 pb-9 pt-6 space-y-6 animate-story-fade-up"
        >
          <div className="space-y-3 text-center">
            <h1 className="font-story text-[26px] sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.36] text-[#F7F2E7]">
              {currentChapter.headlineTop}
              <br />
              <span className="text-[#EDD18B]">
                {currentChapter.headlineAccent}
              </span>
            </h1>

            <p className="text-[13.5px] text-[#C9C1B0] leading-[1.65] max-w-[315px] mx-auto">
              {currentChapter.description}
            </p>
          </div>

          {/* 3막 전용: 실제 한국어 산타 목소리 미리듣기 */}
          {chapterIdx === 2 && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={toggleSantaVoiceTeaser}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full border text-xs font-semibold transition cursor-pointer active:scale-[0.98] ${
                  playingTeaser
                    ? "bg-[#DFBC68] text-[#0E1628] border-[#F2DA9A]"
                    : "bg-[#121C30]/85 hover:bg-[#192640] text-[#F2DA9A] border-[#F6E8C6]/20"
                }`}
              >
                {playingTeaser ? (
                  <>
                    <Square className="w-3 h-3 fill-current" />
                    <span>산타 목소리 정지</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-[#DFBC68]" />
                    <span>산타할아버지 목소리 미리 듣기</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* 메인 액션 */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={goNextChapter}
              className="w-full h-14 rounded-full btn-velvet-crimson text-[#F7F2E7] font-semibold text-[15px] tracking-[-0.01em] flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98]"
            >
              <span>{currentChapter.ctaLabel}</span>
              {chapterIdx < 2 && <ArrowRight className="w-4 h-4 shrink-0" />}
            </button>

            {chapterIdx === 2 ? (
              <button
                type="button"
                onClick={() => {
                  stopTeaserAudio();
                  pauseCarolPlayback();
                  onSkip();
                }}
                className="w-full py-2 text-xs font-medium text-[#C9C1B0]/80 hover:text-[#F7F2E7] transition cursor-pointer"
              >
                먼저 메인 화면 둘러보기
              </button>
            ) : (
              <div className="flex items-center justify-center gap-3 min-h-5 text-[11px] text-[#C9C1B0]/65 pt-0.5">
                {chapterIdx > 0 && (
                  <button
                    type="button"
                    onClick={goPrevChapter}
                    className="hover:text-[#F2DA9A] transition cursor-pointer"
                  >
                    이전 장면
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* PHASE 2: 3단계 부모님 비밀 수첩 마법사 */}
      {phase === "wizard" && (
        <section
          key={`wiz-${wizardStep}`}
          className="relative z-20 my-auto px-5 pb-7 pt-2 animate-story-fade-up"
        >
          <div className="glass-card rounded-[24px] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#DFBC68]">
                <Heart className="w-3.5 h-3.5" />
                <span>부모님 비밀 수첩</span>
              </span>
              <span className="text-xs font-semibold tabular-nums text-[#C9C1B0]">
                {wizardStep} / 3
              </span>
            </div>

            {/* Step 1: 아이 이름 & 나이 */}
            {wizardStep === 1 && (
              <div className="space-y-4">
                <div>
                  <h2 className="font-story text-[22px] font-bold text-[#F7F2E7] leading-snug tracking-[-0.02em]">
                    산타할아버지가 불러줄
                    <br />
                    <span className="text-[#EDD18B]">우리 아이 이름</span>을
                    알려주세요
                  </h2>
                </div>

                <div className="space-y-3.5">
                  <input
                    type="text"
                    value={draft.childName}
                    onChange={(e) =>
                      setDraft({ ...draft, childName: e.target.value })
                    }
                    placeholder="예: 연아, 지우, 서준"
                    autoFocus
                    className="w-full h-12 px-4 rounded-xl bg-[#0A1120] border border-[#F6E8C6]/20 text-[15px] font-semibold text-center text-[#F7F2E7] placeholder-[#C9C1B0]/45 focus:outline-none focus:border-[#DFBC68]"
                  />
                  <p className="text-[11px] leading-relaxed text-center text-[#C9C1B0]/75">
                    별명으로 적어도 괜찮아요.
                  </p>

                  <div className="space-y-1.5">
                    <div className="px-0.5">
                      <span className="text-xs font-medium text-[#C9C1B0]">
                        아이 나이 (0~15세)
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="나이 1살 줄이기"
                        disabled={currentAgeNum <= MIN_CHILD_AGE}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            childAge: String(
                              Math.max(MIN_CHILD_AGE, currentAgeNum - 1)
                            ),
                          })
                        }
                        className="w-11 h-11 rounded-xl bg-[#0A1120] border border-[#F6E8C6]/15 hover:border-[#DFBC68]/50 disabled:opacity-35 text-[#F2DA9A] flex items-center justify-center transition cursor-pointer active:scale-95 shrink-0"
                      >
                        <Minus className="w-4 h-4" />
                      </button>

                      <div className="relative flex-1">
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={2}
                          value={draft.childAge}
                          onChange={(e) => {
                            const digits = e.target.value.replace(/[^0-9]/g, "");
                            if (digits === "") {
                              setDraft({ ...draft, childAge: "" });
                              return;
                            }
                            const clamped = Math.min(
                              MAX_CHILD_AGE,
                              parseInt(digits, 10)
                            );
                            setDraft({ ...draft, childAge: String(clamped) });
                          }}
                          onBlur={() => {
                            if (draft.childAge.trim() === "") {
                              setDraft({ ...draft, childAge: "6" });
                            }
                          }}
                          placeholder="0~15"
                          aria-label="아이 나이 숫자 입력"
                          className="w-full h-11 pl-4 pr-9 rounded-xl bg-[#0A1120] border border-[#F6E8C6]/20 text-center text-base font-bold tabular-nums text-[#F7F2E7] placeholder-[#C9C1B0]/40 focus:outline-none focus:border-[#DFBC68]"
                        />
                        <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-[#C9C1B0]">
                          세
                        </span>
                      </div>

                      <button
                        type="button"
                        aria-label="나이 1살 늘리기"
                        disabled={currentAgeNum >= MAX_CHILD_AGE}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            childAge: String(
                              Math.min(MAX_CHILD_AGE, currentAgeNum + 1)
                            ),
                          })
                        }
                        className="w-11 h-11 rounded-xl bg-[#0A1120] border border-[#F6E8C6]/15 hover:border-[#DFBC68]/50 disabled:opacity-35 text-[#F2DA9A] flex items-center justify-center transition cursor-pointer active:scale-95 shrink-0"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* 실시간 산타 첫인사 미리보기 */}
                <div className="p-3.5 rounded-2xl bg-[#0A1120]/80 border border-[#F6E8C6]/10 flex items-start gap-3">
                  <img
                    src="/images/santa-portal-portrait.webp?v=2"
                    alt="산타할아버지"
                    className="w-9 h-9 rounded-full object-cover border border-[#DFBC68]/50 shrink-0 mt-0.5"
                  />
                  <div className="text-xs leading-[1.6] text-[#F7F2E7]/90">
                    <span className="text-[11px] font-medium text-[#DFBC68] block mb-0.5">
                      {currentAgeNum}세 맞춤 첫인사 미리보기
                    </span>
                    {currentAgeNum <= 4 ? (
                      <>
                        &ldquo;까꿍, 우리 귀여운{" "}
                        <strong className="text-[#EDD18B] font-semibold">
                          {greetingName}
                        </strong>{" "}
                        안녕. 반짝반짝 산타할아버지가 전화했단다.&rdquo;
                      </>
                    ) : currentAgeNum >= 8 ? (
                      <>
                        &ldquo;호호호, 반갑구나{" "}
                        <strong className="text-[#EDD18B] font-semibold">
                          {greetingName}
                        </strong>
                        {hasChildName ? "" : "야"}. 올해도 훌쩍 자라서 정말 멋지게 지냈다고 들었단다.&rdquo;
                      </>
                    ) : (
                      <>
                        &ldquo;호호호, 우리{" "}
                        <strong className="text-[#EDD18B] font-semibold">
                          {greetingName}
                        </strong>{" "}
                        {hasChildName ? "어린이 " : ""}안녕. 북극 산타 마을에서 할아버지가 전화했단다.&rdquo;
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setWizardStep(2)}
                  className="w-full h-12 rounded-full btn-velvet-crimson text-sm font-semibold text-[#F7F2E7] flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
                >
                  <span>칭찬해 줄 일 고르기</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Step 2: 올해 칭찬할 일 */}
            {wizardStep === 2 && (
              <div className="space-y-4">
                <div>
                  <h2 className="font-story text-[22px] font-bold text-[#F7F2E7] leading-snug tracking-[-0.02em]">
                    올 한 해{" "}
                    <span className="text-[#EDD18B]">{displayChildName}</span>
                    의
                    <br />
                    어떤 모습을 칭찬해 줄까요?
                  </h2>
                  <p className="text-xs text-[#C9C1B0] mt-1.5">
                    산타가 마법 수첩에서 봤다며 아이에게 직접 칭찬해 줍니다.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {QUICK_PRAISES.map((item) => {
                    const active = draft.praise === item.value;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() =>
                          setDraft({ ...draft, praise: item.value })
                        }
                        className={`p-3 rounded-xl text-left text-xs font-semibold transition cursor-pointer active:scale-95 flex items-center justify-between gap-1 ${
                          active
                            ? "chip-gold-active"
                            : "bg-[#0A1120] text-[#F7F2E7]/80 border border-[#F6E8C6]/12 hover:border-[#F6E8C6]/25"
                        }`}
                      >
                        <span className="leading-snug">{item.label}</span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="text"
                  value={draft.praise}
                  onChange={(e) =>
                    setDraft({ ...draft, praise: e.target.value })
                  }
                  placeholder="직접 입력해도 좋아요 (예: 동생을 잘 돌봐준 일)"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#0A1120] border border-[#F6E8C6]/15 text-xs text-[#F7F2E7] placeholder-[#C9C1B0]/45 focus:outline-none focus:border-[#DFBC68]"
                />

                <button
                  type="button"
                  onClick={() => setWizardStep(3)}
                  className="w-full h-12 rounded-full btn-velvet-crimson text-sm font-semibold text-[#F7F2E7] flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
                >
                  <span>약속과 선물 힌트 적기</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Step 3: 당부할 약속 + 선물 힌트 */}
            {wizardStep === 3 && (
              <div className="space-y-4">
                <div>
                  <h2 className="font-story text-[22px] font-bold text-[#F7F2E7] leading-snug tracking-[-0.02em]">
                    산타와 손가락 걸고 할
                    <br />
                    <span className="text-[#EDD18B]">소중한 약속</span>을
                    골라주세요
                  </h2>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {QUICK_MISSIONS.map((item) => {
                    const active = draft.mission === item.value;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() =>
                          setDraft({ ...draft, mission: item.value })
                        }
                        className={`p-3 rounded-xl text-left text-xs font-semibold transition cursor-pointer active:scale-95 flex items-center justify-between gap-1 ${
                          active
                            ? "chip-gold-active"
                            : "bg-[#0A1120] text-[#F7F2E7]/80 border border-[#F6E8C6]/12 hover:border-[#F6E8C6]/25"
                        }`}
                      >
                        <span className="leading-snug">{item.label}</span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-medium text-[#C9C1B0]">
                    <Gift className="w-3.5 h-3.5 text-[#DFBC68]" />
                    <span>아이가 받고 싶어 하는 선물 힌트 (선택)</span>
                  </label>
                  <input
                    type="text"
                    value={
                      draft.giftHint === "크리스마스 깜짝 선물"
                        ? ""
                        : draft.giftHint
                    }
                    onChange={(e) =>
                      setDraft({ ...draft, giftHint: e.target.value })
                    }
                    placeholder="비워두면 산타가 직접 물어봅니다"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#0A1120] border border-[#F6E8C6]/15 text-xs text-[#F7F2E7] placeholder-[#C9C1B0]/45 focus:outline-none focus:border-[#DFBC68]"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleFinishWizard}
                  className="w-full h-13 py-3.5 rounded-full btn-velvet-crimson text-sm font-semibold text-[#F7F2E7] flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98]"
                >
                  <span>북극 마법 수첩 봉인하기</span>
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* PHASE 3: 황금 왁스실 봉인 의식 (단일 시그니처 모션) */}
      {phase === "sealing" && (
        <section className="relative z-20 my-auto px-7 pb-8 text-center space-y-6 animate-story-fade-up">
          <WaxSealStamp childName={draft.childName} />

          <div className="space-y-2.5">
            <h2 className="font-story text-[24px] font-bold text-[#F7F2E7] leading-[1.36] tracking-[-0.02em]">
              북극 산타 마을로
              <br />
              <span className="text-[#EDD18B]">{displayChildName}</span>의
              수첩이 도착했어요
            </h2>
            <p className="text-[13px] text-[#C9C1B0] leading-[1.65] max-w-[295px] mx-auto">
              이제 아이에게 스마트폰을 건네주세요.
            </p>
          </div>

          <div
            className={`space-y-2.5 pt-2 transition-all duration-500 ${
              sealReady
                ? "opacity-100 translate-y-0"
                : "opacity-0 translate-y-2 pointer-events-none"
            }`}
          >
            <button
              type="button"
              onClick={() => {
                pauseCarolPlayback();
                onComplete(draft, true);
              }}
              className="w-full h-14 rounded-full btn-velvet-crimson text-[15px] font-semibold text-[#F7F2E7] flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98]"
            >
              <Phone className="w-4 h-4 fill-current" />
              <span>지금 바로 산타와 영상통화 시작하기</span>
            </button>

            <button
              type="button"
              onClick={() => {
                pauseCarolPlayback();
                onComplete(draft, false);
              }}
              className="w-full h-12 rounded-full glass-pill hover:border-[#DFBC68]/45 text-xs font-semibold text-[#F2DA9A] transition cursor-pointer active:scale-[0.98]"
            >
              메인 화면으로 이동하기
            </button>
          </div>
        </section>
      )}

      {/* 모바일 인트로에서도 사업자 정보·약관에 닿을 수 있게 아주 작은 링크만 둔다 (PC는 프레임 바깥 하단 정보) */}
      {phase === "story" && (
        <nav
          aria-label="사업자 정보 및 약관"
          className="sm:hidden relative z-20 flex justify-center gap-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1 text-[10px] text-[#A9A391]/80"
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          <Link href="/legal?tab=terms" onClick={() => pauseCarolPlayback()} className="hover:text-[#F7F2E7]">
            사업자 정보 · 이용약관
          </Link>
          <Link href="/legal?tab=privacy" onClick={() => pauseCarolPlayback()} className="font-semibold hover:text-[#F7F2E7]">
            개인정보처리방침
          </Link>
          <Link href="/legal?tab=refund" onClick={() => pauseCarolPlayback()} className="hover:text-[#F7F2E7]">
            환불정책
          </Link>
        </nav>
      )}
    </div>
  );
}
