"use client";
// 앱 첫 진입 시 고객의 기대감과 감동을 끌어올리는 3막 시네마틱 스토리보드 + 3단계 부모님 비밀수첩 마법사 + 황금 봉인 트랜지션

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
  Sparkles,
  Square,
  Star,
  Volume2,
  VolumeX,
} from "lucide-react";
import { SecretSantaNote } from "@/types/santa";

const MIN_CHILD_AGE = 0;
const MAX_CHILD_AGE = 15;

function parseChildAgeNum(raw: string): number {
  const parsed = parseInt(raw, 10);
  if (Number.isNaN(parsed)) return 6;
  return Math.min(MAX_CHILD_AGE, Math.max(MIN_CHILD_AGE, parsed));
}

function getAgeToneLabel(raw: string): string {
  const n = parseChildAgeNum(raw);
  if (n <= 4) return "영유아 맞춤 · 아주 쉽고 다정한 말투";
  if (n <= 7) return "유치원 맞춤 · 따뜻한 동화 눈높이";
  return "초등 맞춤 · 존중하고 재치 있는 말투";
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
  { left: "9%", size: 3, duration: "11s", delay: "0s", opacity: 0.65 },
  { left: "21%", size: 2, duration: "14s", delay: "1.5s", opacity: 0.45 },
  { left: "34%", size: 3.5, duration: "10s", delay: "0.8s", opacity: 0.7 },
  { left: "48%", size: 2.5, duration: "13s", delay: "2.3s", opacity: 0.55 },
  { left: "61%", size: 3, duration: "12s", delay: "0.4s", opacity: 0.6 },
  { left: "74%", size: 2, duration: "15s", delay: "3.1s", opacity: 0.5 },
  { left: "86%", size: 3.5, duration: "11.5s", delay: "1.9s", opacity: 0.65 },
  { left: "15%", size: 2, duration: "16s", delay: "4.2s", opacity: 0.4 },
  { left: "54%", size: 2.5, duration: "13.5s", delay: "5.1s", opacity: 0.45 },
  { left: "92%", size: 2, duration: "14.5s", delay: "2.8s", opacity: 0.5 },
];

const STORY_CHAPTERS = [
  {
    id: "north-pole",
    chapterLabel: "CHAPTER 01 · NORTH POLE",
    headlineTop: "눈 내리는 오늘 밤,",
    headlineBottom: "북극 공방의 불이 켜졌어요",
    description:
      "오로라가 춤추는 멀리 북극 산타 마을에서, 지금 이 순간에도 착한 아이들의 이름이 불리고 있답니다.",
    ctaLabel: "다음 이야기 보기",
  },
  {
    id: "magic-book",
    chapterLabel: "CHAPTER 02 · MAGIC NOTEBOOK",
    headlineTop: "우리 아이의 작은 노력까지",
    headlineBottom: "산타는 모두 기억해요",
    description:
      "올 한 해 씩씩하게 자라온 순간과 꼭 칭찬해 주고 싶은 마음을 산타의 황금 마법 수첩에 몰래 적어둘 수 있어요.",
    ctaLabel: "산타할아버지 만나러 가기",
  },
  {
    id: "living-santa",
    chapterLabel: "CHAPTER 03 · JUST FOR YOU",
    headlineTop: "아이의 평생에 남을",
    headlineBottom: "마법 같은 1분이 시작됩니다",
    description:
      "산타할아버지가 아이의 이름을 직접 부르며 다정하게 말을 걸어줄 거예요. 먼저 부모님만 몰래 준비해 볼까요?",
    ctaLabel: "우리 아이 비밀 수첩 적고 시작하기",
  },
] as const;

interface SantaStoryIntroProps {
  initialNote: SecretSantaNote;
  onComplete: (savedNote: SecretSantaNote, startCallNow: boolean) => void;
  onSkip: () => void;
}

export function SantaStoryIntro({
  initialNote,
  onComplete,
  onSkip,
}: SantaStoryIntroProps) {
  const [phase, setPhase] = useState<"story" | "wizard" | "sealing">("story");
  const [chapterIdx, setChapterIdx] = useState(0);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [draft, setDraft] = useState<SecretSantaNote>(initialNote);
  const [musicEnabled, setMusicEnabled] = useState(false);
  const [playingTeaser, setPlayingTeaser] = useState(false);
  const [sealReady, setSealReady] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const musicTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const teaserAudioRef = useRef<HTMLAudioElement | null>(null);
  const santaPreviewVideoRef = useRef<HTMLVideoElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  // 부드러운 크리스마스 오르골/차임벨 신디사이저 (외부 파일 없이 Web Audio API로 구현)
  const ensureAudioCtx = useCallback((): AudioContext | null => {
    if (typeof window === "undefined") return null;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === "suspended") {
        audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  }, []);

  const playMagicChime = useCallback(
    (kind: "page" | "seal") => {
      const ctx = ensureAudioCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes =
        kind === "seal"
          ? [523.25, 659.25, 783.99, 1046.5, 1318.51]
          : [659.25, 987.77, 1318.51];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.085);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.085);
        gain.gain.exponentialRampToValueAtTime(
          kind === "seal" ? 0.065 : 0.035,
          now + idx * 0.085 + 0.02
        );
        gain.gain.exponentialRampToValueAtTime(
          0.0001,
          now + idx * 0.085 + (kind === "seal" ? 0.95 : 0.45)
        );
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.085);
        osc.stop(now + idx * 0.085 + 1.0);
      });
    },
    [ensureAudioCtx]
  );

  // 오르골 크리스마스 배경 멜로디 루프 (사용자가 음악 아이콘을 켰을 때)
  useEffect(() => {
    if (!musicEnabled) {
      if (musicTimerRef.current) {
        clearInterval(musicTimerRef.current);
        musicTimerRef.current = null;
      }
      return;
    }
    const ctx = ensureAudioCtx();
    if (!ctx) return;

    // 따뜻하고 몽환적인 북극 오르골 아르페지오 패턴 (C Maj9 -> Am9 -> F Maj7 -> G6)
    const melody = [
      523.25, 659.25, 783.99, 987.77, 880.0, 659.25, 783.99, 1046.5,
      698.46, 880.0, 1046.5, 987.77, 783.99, 587.33, 659.25, 783.99,
    ];
    let step = 0;

    const playNote = () => {
      if (!audioCtxRef.current || audioCtxRef.current.state !== "running") return;
      const freq = melody[step % melody.length];
      step += 1;
      const now = audioCtxRef.current.currentTime;
      const osc = audioCtxRef.current.createOscillator();
      const gain = audioCtxRef.current.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.028, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
      osc.connect(gain);
      gain.connect(audioCtxRef.current.destination);
      osc.start(now);
      osc.stop(now + 0.75);
    };

    playNote();
    musicTimerRef.current = setInterval(playNote, 560);

    return () => {
      if (musicTimerRef.current) {
        clearInterval(musicTimerRef.current);
        musicTimerRef.current = null;
      }
    };
  }, [musicEnabled, ensureAudioCtx]);

  // 3막(살아 숨 쉬는 산타) 도달 시 비디오 자동 재생 보장
  useEffect(() => {
    if (phase === "story" && chapterIdx === 2) {
      santaPreviewVideoRef.current?.play().catch(() => {});
    }
  }, [phase, chapterIdx]);

  // 언마운트 시 오디오 자원 정리
  useEffect(() => {
    return () => {
      if (musicTimerRef.current) clearInterval(musicTimerRef.current);
      teaserAudioRef.current?.pause();
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  const stopTeaserAudio = () => {
    if (teaserAudioRef.current) {
      teaserAudioRef.current.pause();
      teaserAudioRef.current = null;
    }
    setPlayingTeaser(false);
  };

  const toggleSantaVoiceTeaser = () => {
    if (typeof window === "undefined") return;
    if (playingTeaser) {
      stopTeaserAudio();
      return;
    }
    stopTeaserAudio();
    setMusicEnabled(false);
    const audio = new window.Audio("/audio/santa-tuning-after.mp3?v=2");
    teaserAudioRef.current = audio;
    setPlayingTeaser(true);
    audio.onended = () => setPlayingTeaser(false);
    audio.onerror = () => setPlayingTeaser(false);
    audio.play().catch(() => setPlayingTeaser(false));
  };

  const goNextChapter = () => {
    stopTeaserAudio();
    if (chapterIdx < STORY_CHAPTERS.length - 1) {
      playMagicChime("page");
      setChapterIdx((prev) => prev + 1);
    } else {
      playMagicChime("page");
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
        draft.praise.trim() || "올해도 건강하고 밝게 자라며 친구들과 사이좋게 지낸 일",
      mission:
        draft.mission.trim() || "밤에 일찍 잠자리에 들고 스스로 깨끗이 양치질하기",
      giftHint: draft.giftHint.trim() || "크리스마스 깜짝 선물",
      avatarProvider: draft.avatarProvider || "anam",
    };
    setDraft(cleaned);
    setPhase("sealing");
    setSealReady(false);
    playMagicChime("seal");
    setTimeout(() => {
      setSealReady(true);
    }, 950);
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

  return (
    <div
      className="relative flex-1 flex flex-col justify-between bg-[#080E1E] text-[#FAF7F2] select-none overflow-hidden"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* ============================================================
          배경 시네마틱 미디어 레이어 (챕터별 부드러운 크로스페이드 + 켄번즈)
      ============================================================ */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden z-0">
        {/* Act 1: 북극 산타 마을 공방 */}
        <div
          className={`absolute inset-0 transition-opacity duration-1000 ${
            phase === "story" && chapterIdx === 0 ? "opacity-100" : "opacity-0"
          }`}
        >
          <img
            key={`np-${chapterIdx === 0 ? "active" : "idle"}`}
            src="/images/story-north-pole.png"
            alt="오로라 아래 빛나는 북극 산타 공방"
            className="w-full h-full object-cover animate-ken-burns"
          />
        </div>

        {/* Act 2 & Wizard & Sealing: 빛나는 황금 마법 수첩 */}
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
            src="/images/story-magic-book.png"
            alt="황금빛 별가루가 피어오르는 산타의 비밀 마법 수첩"
            className={`w-full h-full object-cover transition-transform duration-1000 ${
              phase === "story" ? "animate-ken-burns" : "scale-105 brightness-[0.65] blur-[2px]"
            }`}
          />
        </div>

        {/* Act 3: 살아 숨 쉬며 미소 짓는 실시간 산타할아버지 영상 */}
        <div
          className={`absolute inset-0 transition-opacity duration-1000 ${
            phase === "story" && chapterIdx === 2 ? "opacity-100" : "opacity-0"
          }`}
        >
          <video
            ref={santaPreviewVideoRef}
            src="/videos/santa-listening.mp4"
            poster="/images/santa-live-stage.png"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            className="w-full h-full object-cover scale-[1.03]"
          />
        </div>

        {/* 상·하단 시네마틱 가독성 비네팅 그라데이션 */}
        <div className="absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-[#060B18]/85 via-[#060B18]/40 to-transparent" />
        <div
          className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#060B18] via-[#060B18]/90 to-transparent transition-all duration-700 ${
            phase === "story" ? "h-[60%]" : "h-[88%]"
          }`}
        />

        {/* 흩날리는 북극 눈송이 파티클 */}
        {STORY_SNOWFLAKES.map((flake, i) => (
          <span
            key={i}
            className="absolute top-0 rounded-full bg-white animate-snow-drift"
            style={{
              left: flake.left,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              opacity: flake.opacity,
              animationDuration: flake.duration,
              animationDelay: flake.delay,
              boxShadow: "0 0 8px rgba(255, 255, 255, 0.85)",
            }}
          />
        ))}
      </div>

      {/* ============================================================
          상단 스토리 인디케이터 바 + 배경음 토글 + 건너뛰기
      ============================================================ */}
      <header className="relative z-20 px-5 pt-5 space-y-3">
        {phase === "story" && (
          <div className="grid grid-cols-3 gap-1.5">
            {STORY_CHAPTERS.map((chap, idx) => (
              <button
                key={chap.id}
                type="button"
                aria-label={`${idx + 1}번째 이야기`}
                onClick={() => {
                  stopTeaserAudio();
                  setChapterIdx(idx);
                }}
                className="h-1 rounded-full bg-white/20 overflow-hidden"
              >
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    idx <= chapterIdx
                      ? "w-full bg-gradient-to-r from-[#F3DC99] to-[#E5C158] shadow-[0_0_8px_rgba(229,193,88,0.8)]"
                      : "w-0 bg-transparent"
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill text-xs font-semibold text-[#FAF7F2]/85 hover:text-white transition active:scale-95"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#E5C158]" />
              <span>이전</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                stopTeaserAudio();
                setMusicEnabled((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill text-[11px] font-semibold transition active:scale-95 ${
                musicEnabled
                  ? "border-[#E5C158]/60 text-[#F3DC99]"
                  : "text-[#FAF7F2]/75 hover:text-white"
              }`}
            >
              {musicEnabled ? (
                <>
                  <Music className="w-3.5 h-3.5 text-[#E5C158] animate-pulse" />
                  <span>오르골 켜짐</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-3.5 h-3.5 text-[#FAF7F2]/60" />
                  <span>오르골 배경음</span>
                </>
              )}
            </button>
          )}

          {phase !== "sealing" && (
            <button
              type="button"
              onClick={() => {
                stopTeaserAudio();
                onSkip();
              }}
              className="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-semibold text-[#FAF7F2]/75 hover:text-white transition active:scale-95"
            >
              건너뛰기
            </button>
          )}
        </div>
      </header>

      {/* ============================================================
          PHASE 1: 3막 시네마틱 스토리보드 콘텐츠
      ============================================================ */}
      {phase === "story" && (
        <section
          key={currentChapter.id}
          className="relative z-20 mt-auto px-6 pb-8 pt-6 space-y-5 animate-story-fade-up"
        >
          <div className="space-y-3 text-center">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E5C158]/16 border border-[#E5C158]/40 text-[10px] font-bold tracking-[0.2em] uppercase text-[#F3DC99]">
              <Sparkles className="w-3 h-3 text-[#E5C158]" />
              <span>{currentChapter.chapterLabel}</span>
            </div>

            <h1 className="text-[26px] sm:text-[28px] font-extrabold tracking-tight leading-[1.32] text-[#FAF7F2] drop-shadow-[0_4px_18px_rgba(0,0,0,0.65)]">
              {currentChapter.headlineTop}
              <br />
              <span className="bg-gradient-to-r from-[#FFF4CC] via-[#E5C158] to-[#F3DC99] bg-clip-text text-transparent">
                {currentChapter.headlineBottom}
              </span>
            </h1>

            <p className="text-[13.5px] text-[#FAF7F2]/80 leading-relaxed max-w-[330px] mx-auto font-normal">
              {currentChapter.description}
            </p>
          </div>

          {/* 3막 전용: 실제 한국어 산타 목소리 미리듣기 감동 티저 */}
          {chapterIdx === 2 && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={toggleSantaVoiceTeaser}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full border text-xs font-bold transition active:scale-95 ${
                  playingTeaser
                    ? "bg-[#E5C158] text-[#080E1E] border-[#FFF3C4] shadow-[0_0_20px_rgba(229,193,88,0.45)]"
                    : "bg-[#121C33]/85 hover:bg-[#192645] text-[#F3DC99] border-[#E5C158]/45"
                }`}
              >
                {playingTeaser ? (
                  <>
                    <Square className="w-3 h-3 fill-current" />
                    <span>산타 목소리 정지</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-[#E5C158]" />
                    <span>산타할아버지 목소리 살짝 들어보기</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* 메인 진행 CTA */}
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={goNextChapter}
              className="relative w-full h-14 rounded-full btn-velvet-crimson overflow-hidden text-[#FAF7F2] font-bold text-[15px] tracking-tight flex items-center justify-center gap-2 transition active:scale-[0.98]"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 w-24 bg-gradient-to-r from-transparent via-white/20 to-transparent animate-gold-shimmer"
              />
              {chapterIdx === 2 && (
                <Sparkles className="w-4 h-4 text-[#F3DC99] shrink-0" />
              )}
              <span>{currentChapter.ctaLabel}</span>
              {chapterIdx < 2 && <ArrowRight className="w-4 h-4 shrink-0" />}
            </button>

            {chapterIdx === 2 ? (
              <button
                type="button"
                onClick={() => {
                  stopTeaserAudio();
                  onSkip();
                }}
                className="w-full py-2 text-xs font-medium text-[#FAF7F2]/60 hover:text-[#F3DC99] transition"
              >
                설정 없이 메인 화면으로 바로 가기
              </button>
            ) : (
              <div className="flex items-center justify-center gap-2 text-[11px] text-[#FAF7F2]/45 pt-0.5">
                {chapterIdx > 0 && (
                  <button
                    type="button"
                    onClick={goPrevChapter}
                    className="hover:text-[#F3DC99] transition px-2 py-0.5"
                  >
                    ← 이전 장면
                  </button>
                )}
                <span>좌우로 밀어서 넘길 수도 있어요</span>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ============================================================
          PHASE 2: 3단계 부모님 비밀 수첩 마법사 (감동 개인화 온보딩)
      ============================================================ */}
      {phase === "wizard" && (
        <section
          key={`wiz-${wizardStep}`}
          className="relative z-20 my-auto px-5 pb-7 pt-2 animate-story-fade-up"
        >
          <div className="glass-card rounded-[30px] p-5 border border-[#E5C158]/30 space-y-5">
            {/* 스텝 인디케이터 */}
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#E5C158]">
                <Heart className="w-3.5 h-3.5 fill-[#E5C158]/30" />
                <span>부모님만 몰래 적는 비밀 수첩</span>
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-[#E5C158]/15 border border-[#E5C158]/40 text-[10px] font-extrabold text-[#F3DC99]">
                {wizardStep} / 3
              </span>
            </div>

            {/* Step 1: 아이 이름 & 나이 */}
            {wizardStep === 1 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-xl font-extrabold text-[#FAF7F2] leading-snug">
                    산타할아버지가 불러줄
                    <br />
                    <span className="text-[#F3DC99]">우리 아이 이름</span>을 알려주세요
                  </h2>
                  <p className="text-xs text-[#FAF7F2]/65 mt-1">
                    첫 통화 순간, 산타가 아이의 이름을 다정하게 불러줍니다.
                  </p>
                </div>

                <div className="space-y-3">
                  <input
                    type="text"
                    value={draft.childName}
                    onChange={(e) =>
                      setDraft({ ...draft, childName: e.target.value })
                    }
                    placeholder="예: 연아, 지우, 서준"
                    autoFocus
                    className="w-full h-13 px-4 py-3 rounded-2xl bg-[#0A1020]/90 border border-[#E5C158]/45 text-base font-bold text-center text-[#FAF7F2] placeholder-[#FAF7F2]/30 focus:outline-none focus:border-[#E5C158] focus:ring-2 focus:ring-[#E5C158]/25"
                  />

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[11px] font-semibold text-[#FAF7F2]/75">
                        아이 나이 (0~15세 직접 입력)
                      </span>
                      <span className="text-[10px] font-semibold text-[#E5C158]">
                        {getAgeToneLabel(draft.childAge)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="나이 1살 줄이기"
                        disabled={parseChildAgeNum(draft.childAge) <= MIN_CHILD_AGE}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            childAge: String(
                              Math.max(
                                MIN_CHILD_AGE,
                                parseChildAgeNum(draft.childAge) - 1
                              )
                            ),
                          })
                        }
                        className="w-11 h-11 rounded-xl bg-[#0A1020]/85 border border-white/15 hover:border-[#E5C158]/50 disabled:opacity-35 text-[#F3DC99] flex items-center justify-center transition active:scale-95 shrink-0"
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
                          className="w-full h-11 pl-4 pr-9 rounded-xl bg-[#0A1020]/90 border border-[#E5C158]/40 text-center text-base font-extrabold text-[#FAF7F2] placeholder-[#FAF7F2]/30 focus:outline-none focus:border-[#E5C158]"
                        />
                        <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#E5C158]">
                          세
                        </span>
                      </div>

                      <button
                        type="button"
                        aria-label="나이 1살 늘리기"
                        disabled={parseChildAgeNum(draft.childAge) >= MAX_CHILD_AGE}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            childAge: String(
                              Math.min(
                                MAX_CHILD_AGE,
                                parseChildAgeNum(draft.childAge) + 1
                              )
                            ),
                          })
                        }
                        className="w-11 h-11 rounded-xl bg-[#0A1020]/85 border border-white/15 hover:border-[#E5C158]/50 disabled:opacity-35 text-[#F3DC99] flex items-center justify-center transition active:scale-95 shrink-0"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* 실시간 산타 첫인사 미리보기 카드 (연령대별 말투 실시간 반영) */}
                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-[#1B2642]/90 to-[#10182C]/90 border border-[#E5C158]/25 flex items-start gap-3">
                  <img
                    src="/images/santa-portal-portrait.png?v=2"
                    alt="산타 미리보기"
                    className="w-10 h-10 rounded-full object-cover border border-[#E5C158]/60 shrink-0"
                  />
                  <div className="text-xs leading-relaxed text-[#FAF7F2]/85">
                    <span className="text-[10px] font-bold text-[#E5C158] block mb-0.5">
                      산타의 첫인사 미리보기 ({parseChildAgeNum(draft.childAge)}세 맞춤)
                    </span>
                    {parseChildAgeNum(draft.childAge) <= 4 ? (
                      <>
                        &ldquo;까꿍, 우리 귀여운{" "}
                        <strong className="text-[#F3DC99] font-extrabold">
                          {displayChildName}
                        </strong>{" "}
                        안녕. 반짝반짝 산타할아버지가 전화했단다.&rdquo;
                      </>
                    ) : parseChildAgeNum(draft.childAge) >= 8 ? (
                      <>
                        &ldquo;호호호, 반갑구나{" "}
                        <strong className="text-[#F3DC99] font-extrabold">
                          {displayChildName}
                        </strong>
                        . 올해도 훌쩍 자라서 정말 멋지게 지냈다고 들었단다.&rdquo;
                      </>
                    ) : (
                      <>
                        &ldquo;호호호, 우리{" "}
                        <strong className="text-[#F3DC99] font-extrabold">
                          {displayChildName}
                        </strong>{" "}
                        어린이 안녕. 북극 산타 마을에서 할아버지가 전화했단다.&rdquo;
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    playMagicChime("page");
                    setWizardStep(2);
                  }}
                  className="w-full h-13 py-3.5 rounded-full btn-velvet-crimson text-sm font-bold text-[#FAF7F2] flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
                >
                  <span>다음: 칭찬해 줄 일 고르기</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Step 2: 올해 칭찬할 일 */}
            {wizardStep === 2 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-xl font-extrabold text-[#FAF7F2] leading-snug">
                    올 한 해{" "}
                    <span className="text-[#F3DC99]">{displayChildName}</span>
                    의
                    <br />
                    어떤 모습을 칭찬해 줄까요?
                  </h2>
                  <p className="text-xs text-[#FAF7F2]/65 mt-1">
                    &ldquo;마법 수첩에 다 적혀 있더구나!&rdquo;라며 산타가 직접 칭찬해요.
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
                        className={`p-2.5 rounded-2xl text-left text-xs font-bold transition active:scale-95 flex items-center justify-between gap-1 ${
                          active
                            ? "chip-gold-active"
                            : "bg-[#0A1020]/80 text-[#FAF7F2]/75 border border-white/10 hover:border-white/25"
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
                  className="w-full h-11 px-3.5 rounded-xl bg-[#0A1020]/90 border border-white/15 text-xs text-[#FAF7F2] placeholder-[#FAF7F2]/35 focus:outline-none focus:border-[#E5C158]"
                />

                <button
                  type="button"
                  onClick={() => {
                    playMagicChime("page");
                    setWizardStep(3);
                  }}
                  className="w-full h-13 py-3.5 rounded-full btn-velvet-crimson text-sm font-bold text-[#FAF7F2] flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
                >
                  <span>마지막: 약속 & 선물 힌트 적기</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Step 3: 당부할 약속 + 선물 힌트 */}
            {wizardStep === 3 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-xl font-extrabold text-[#FAF7F2] leading-snug">
                    산타와 손가락 걸고 할
                    <br />
                    <span className="text-[#F3DC99]">소중한 약속</span>을 골라주세요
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
                        className={`p-2.5 rounded-2xl text-left text-xs font-bold transition active:scale-95 flex items-center justify-between gap-1 ${
                          active
                            ? "chip-gold-active"
                            : "bg-[#0A1020]/80 text-[#FAF7F2]/75 border border-white/10 hover:border-white/25"
                        }`}
                      >
                        <span className="leading-snug">{item.label}</span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1.5">
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#F3DC99]">
                    <Gift className="w-3.5 h-3.5 text-[#E5C158]" />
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
                    placeholder="예: 레고, 하츄핑 인형, 킥보드 (비워두면 산타가 직접 물어봐요)"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#0A1020]/90 border border-white/15 text-xs text-[#FAF7F2] placeholder-[#FAF7F2]/35 focus:outline-none focus:border-[#E5C158]"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleFinishWizard}
                  className="relative w-full h-14 rounded-full btn-velvet-crimson overflow-hidden text-sm font-bold text-[#FAF7F2] flex items-center justify-center gap-2 transition active:scale-[0.98]"
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 w-24 bg-gradient-to-r from-transparent via-white/25 to-transparent animate-gold-shimmer"
                  />
                  <Sparkles className="w-4 h-4 text-[#F3DC99]" />
                  <span>북극 마법 수첩에 황금 봉인하기</span>
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ============================================================
          PHASE 3: 황금 왁스실 봉인 완료 & 통화 진입 선택
      ============================================================ */}
      {phase === "sealing" && (
        <section className="relative z-20 my-auto px-6 pb-8 text-center space-y-6 animate-story-fade-up">
          {/* 황금 왁스실 봉인 엠블럼 */}
          <div className="relative mx-auto w-32 h-32 flex items-center justify-center">
            <div className="absolute inset-0 rounded-full bg-[#E5C158]/25 blur-[32px] animate-pulse" />
            <div className="absolute -top-2 -right-1 text-[#F3DC99] animate-twinkle">
              <Star className="w-5 h-5 fill-[#E5C158] text-[#E5C158]" />
            </div>
            <div
              className="absolute bottom-1 -left-2 text-[#F3DC99] animate-twinkle"
              style={{ animationDelay: "0.8s" }}
            >
              <Sparkles className="w-4 h-4 text-[#F3DC99]" />
            </div>
            <div className="relative w-24 h-24 rounded-full bg-gradient-to-b from-[#D62B34] via-[#A6171E] to-[#740E14] border-4 border-[#F3DC99] shadow-[0_18px_45px_rgba(184,29,36,0.65),0_0_28px_rgba(229,193,88,0.45)] flex items-center justify-center animate-wax-seal">
              <span className="text-4xl font-serif font-extrabold text-[#FFF1C2] drop-shadow">
                S
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-[#E5C158]">
              NORTH POLE SEAL CONFIRMED
            </p>
            <h2 className="text-2xl font-extrabold text-[#FAF7F2] leading-snug">
              북극 산타 마을로
              <br />
              <span className="text-[#F3DC99]">{displayChildName}</span>의
              수첩이 도착했어요
            </h2>
            <p className="text-xs text-[#FAF7F2]/75 leading-relaxed max-w-[300px] mx-auto">
              이제 아이에게 스마트폰을 건네주시거나, 메인 화면에서 원하는 타이밍에
              산타 전화를 시작해 보세요.
            </p>
          </div>

          {/* 준비 완료 액션 버튼 */}
          <div
            className={`space-y-2.5 pt-2 transition-all duration-500 ${
              sealReady
                ? "opacity-100 translate-y-0"
                : "opacity-0 translate-y-3 pointer-events-none"
            }`}
          >
            <button
              type="button"
              onClick={() => onComplete(draft, true)}
              className="relative w-full h-14 rounded-full btn-velvet-crimson overflow-hidden text-[15px] font-bold text-[#FAF7F2] flex items-center justify-center gap-2 transition active:scale-[0.98]"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 w-24 bg-gradient-to-r from-transparent via-white/25 to-transparent animate-gold-shimmer"
              />
              <Phone className="w-4 h-4 fill-current" />
              <span>지금 바로 산타와 영상통화 시작하기</span>
            </button>

            <button
              type="button"
              onClick={() => onComplete(draft, false)}
              className="w-full h-12 rounded-full glass-pill hover:border-[#E5C158]/50 text-xs font-bold text-[#F3DC99] transition active:scale-[0.98]"
            >
              메인 화면에서 천천히 준비하기
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
