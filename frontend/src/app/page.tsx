"use client";
// Step 1: 북극 직통 메인 홈 화면 & Step 2: 다자녀·기억 연동 '부모님 비밀 산타 수첩' + 수신 전화 예약 + 칭찬 도장판

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Phone,
  PhoneIncoming,
  Video,
  Lock,
  Sparkles,
  X,
  Check,
  ChevronRight,
  Gift,
  Star,
  Minus,
  Plus,
  Trash2,
  BrainCircuit,
  PencilLine,
  Volume2,
  Square,
  SlidersHorizontal,
  BookOpen,
} from "lucide-react";
import { useSantaSession } from "@/context/SantaSessionContext";
import { SantaAvatarMode, SecretSantaNote } from "@/types/santa";
import {
  NorthPoleBackdrop,
  SantaSnowglobePortal,
} from "@/components/NorthPoleBackdrop";
import { ParentGateModal } from "@/components/ParentGateModal";
import { HabitStampModal } from "@/components/HabitStampModal";
import { SantaStoryIntro } from "@/components/SantaStoryIntro";

const STORY_SEEN_STORAGE_KEY = "santa_story_intro_seen_v1";

const MIN_CHILD_AGE = 0;
const MAX_CHILD_AGE = 15;

function parseChildAgeNum(raw: string): number {
  const parsed = parseInt(raw, 10);
  if (Number.isNaN(parsed)) return 6;
  return Math.min(MAX_CHILD_AGE, Math.max(MIN_CHILD_AGE, parsed));
}

function getAgeToneHint(raw: string): string {
  const n = parseChildAgeNum(raw);
  if (n <= 4) return "영유아 맞춤 말투";
  if (n <= 7) return "유치원 동화 눈높이";
  return "초등 존중 말투";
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

const INCOMING_DELAY_OPTIONS = [
  { label: "즉시 벨 울리기", sec: 0 },
  { label: "5초 뒤 걸려오기", sec: 5 },
  { label: "15초 뒤 걸려오기", sec: 15 },
  { label: "30초 뒤 걸려오기", sec: 30 },
];

const AVATAR_MODE_OPTIONS: Array<{
  mode: SantaAvatarMode;
  shortLabel: string;
  title: string;
  desc: string;
  costBadge: string;
}> = [
  {
    mode: "anam",
    shortLabel: "기존 (Anam)",
    title: "기존 모드 · Anam HD",
    desc: "고화질 실시간 아바타 단독 (준비 완료 시 연결)",
    costBadge: "고화질",
  },
  {
    mode: "simli",
    shortLabel: "대안 A (Simli)",
    title: "대안 A · Simli 단독",
    desc: "초저가 실시간 립싱크 아바타 단독 (준비 완료 시 연결)",
    costBadge: "14원/분",
  },
  {
    mode: "loop",
    shortLabel: "대안 B (0원 멀티모션)",
    title: "대안 B · 음성반응 멀티모션",
    desc: "음절 파형 동기화 4종 모션 · 무제한 장시간 통화",
    costBadge: "0원/분 ⭐",
  },
  {
    mode: "hybrid",
    shortLabel: "하이브리드",
    title: "하이브리드 · 루프→아바타",
    desc: "대기 없이 모션 루프로 즉시 시작 후 아바타 전환",
    costBadge: "즉시연결",
  },
];

// 오늘(로컬 날짜)부터 다가오는 크리스마스(12/25)까지 남은 일수. 당일은 0
function getDaysUntilChristmas(now: Date): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let christmas = new Date(now.getFullYear(), 11, 25);
  if (today > christmas) {
    christmas = new Date(now.getFullYear() + 1, 11, 25);
  }
  return Math.round((christmas.getTime() - today.getTime()) / 86_400_000);
}

type VoiceTuningSampleKey = "before" | "after";

const VOICE_TUNING_SAMPLES: Array<{
  key: VoiceTuningSampleKey;
  label: string;
  sublabel: string;
  sampleUrl: string;
}> = [
  {
    key: "before",
    label: "튜닝 전 (원본)",
    sublabel: "Eleven v3 원음 그대로",
    sampleUrl: "/audio/santa-tuning-before.mp3?v=2",
  },
  {
    key: "after",
    label: "튜닝 후 (현재 적용)",
    sublabel: "Eleven v3 + 중저음 EQ",
    sampleUrl: "/audio/santa-tuning-after.mp3?v=2",
  },
];

// 북극 황금 왁스실(Wax Seal) 비밀 편지 봉투 그래픽 아이콘
function GoldWaxEnvelopeBadge() {
  return (
    <div className="relative mx-auto w-14 h-11 rounded-xl bg-gradient-to-b from-[#F6E3AA] via-[#DFB95B] to-[#AD8428] p-[1px] shadow-[0_8px_22px_rgba(229,193,88,0.32)]">
      <div className="relative w-full h-full rounded-[11px] bg-gradient-to-b from-[#F5DF9E] to-[#C89E3B] overflow-hidden flex items-center justify-center">
        <svg
          viewBox="0 0 56 44"
          className="absolute inset-0 w-full h-full"
          fill="none"
        >
          <path
            d="M2 3L28 23L54 3"
            stroke="#8B6516"
            strokeOpacity="0.45"
            strokeWidth="1.5"
          />
          <path
            d="M2 41L20 24M54 41L36 24"
            stroke="#8B6516"
            strokeOpacity="0.28"
            strokeWidth="1.2"
          />
        </svg>
        <div className="relative z-10 w-6 h-6 rounded-full bg-gradient-to-b from-[#B47E1E] to-[#7B520E] border border-[#FFF2C2]/70 shadow-md flex items-center justify-center">
          <span className="text-[11px] font-serif font-bold text-[#FBE9B2] leading-none">
            S
          </span>
        </div>
      </div>
    </div>
  );
}

export default function HomePage() {
  const router = useRouter();
  const {
    note,
    setNote,
    profiles,
    activeProfileId,
    switchProfile,
    addChildProfile,
    removeChildProfile,
    habitStamps,
    toggleHabitStamp,
    resetHabitStamps,
    callHistory,
    parentUnlocked,
    unlockParentGate,
    lockParentGate,
  } = useSantaSession();

  const [entryView, setEntryView] = useState<"checking" | "story" | "home">(
    "checking"
  );
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [showParentGate, setShowParentGate] = useState(false);
  const [pendingParentAction, setPendingParentAction] = useState<
    "sheet" | "incoming" | null
  >(null);
  const [showStampModal, setShowStampModal] = useState(false);
  const [showIncomingPicker, setShowIncomingPicker] = useState(false);
  const [showLabSheet, setShowLabSheet] = useState(false);
  const [daysToChristmas, setDaysToChristmas] = useState<number | null>(null);
  const [draft, setDraft] = useState<SecretSantaNote>(note);
  const [playingTuningSample, setPlayingTuningSample] =
    useState<VoiceTuningSampleKey | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const storyCarolAudioRef = useRef<HTMLAudioElement | null>(null);
  const praiseInputRef = useRef<HTMLInputElement | null>(null);
  const missionInputRef = useRef<HTMLInputElement | null>(null);

  const toggleTuningSample = (
    sampleKey: VoiceTuningSampleKey,
    sampleUrl: string
  ) => {
    if (typeof window === "undefined") return;
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
    if (playingTuningSample === sampleKey) {
      setPlayingTuningSample(null);
      return;
    }
    const audio = new window.Audio(sampleUrl);
    previewAudioRef.current = audio;
    setPlayingTuningSample(sampleKey);
    audio.onended = () => setPlayingTuningSample(null);
    audio.onerror = () => setPlayingTuningSample(null);
    audio.play().catch(() => setPlayingTuningSample(null));
  };

  useEffect(() => {
    return () => {
      previewAudioRef.current?.pause();
    };
  }, []);

  // 서버 렌더와 날짜가 어긋나지 않도록 마운트 후 브라우저 시간으로 계산
  useEffect(() => {
    setDaysToChristmas(getDaysUntilChristmas(new Date()));
  }, []);

  const isCustomPraise = Boolean(
    draft.praise.trim() &&
      !QUICK_PRAISES.some((item) => item.value === draft.praise)
  );
  const isCustomMission = Boolean(
    draft.mission.trim() &&
      !QUICK_MISSIONS.some((item) => item.value === draft.mission)
  );

  useEffect(() => {
    setDraft(note);
  }, [note, activeProfileId]);

  // 첫 진입 시 시네마틱 스토리 온보딩 노출 여부 및 ?setup=1 / ?story=1 딥링크 처리
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("setup") === "1") {
      setEntryView("home");
      setIsSheetOpen(true);
      window.history.replaceState(null, "", "/");
      return;
    }
    if (params.get("story") === "1") {
      setEntryView("story");
      window.history.replaceState(null, "", "/");
      return;
    }
    if (params.get("view") === "home") {
      setEntryView("home");
      window.history.replaceState(null, "", "/");
      return;
    }
    try {
      const seen = window.localStorage.getItem(STORY_SEEN_STORAGE_KEY) === "1";
      setEntryView(seen ? "home" : "story");
    } catch {
      setEntryView("story");
    }
  }, []);

  const markStorySeen = () => {
    try {
      window.localStorage.setItem(STORY_SEEN_STORAGE_KEY, "1");
    } catch {
      // ignore
    }
  };

  const handleStoryComplete = (
    savedNote: SecretSantaNote,
    startCallNow: boolean
  ) => {
    setNote(savedNote);
    unlockParentGate();
    markStorySeen();
    if (startCallNow) {
      router.push("/call");
    } else {
      setEntryView("home");
    }
  };

  const handleStorySkip = () => {
    markStorySeen();
    setEntryView("home");
  };

  const hasCustomName = Boolean(
    note.childName && note.childName.trim() && note.childName !== "우리 아이"
  );

  const handleImmediateCall = () => {
    router.push("/call");
  };

  const requestOpenParentFeature = (target: "sheet" | "incoming") => {
    if (parentUnlocked) {
      if (target === "sheet") {
        setDraft(note);
        setIsSheetOpen(true);
      } else {
        setShowIncomingPicker(true);
      }
      return;
    }
    setPendingParentAction(target);
    setShowParentGate(true);
  };

  const handleParentVerified = () => {
    unlockParentGate();
    setShowParentGate(false);
    if (pendingParentAction === "incoming") {
      setShowIncomingPicker(true);
    } else {
      setDraft(note);
      setIsSheetOpen(true);
    }
    setPendingParentAction(null);
  };

  const handleSaveAndClose = (startCallAfterSave: boolean) => {
    const cleanedAge =
      draft.childAge.trim() === ""
        ? "6"
        : String(parseChildAgeNum(draft.childAge));
    const cleaned: SecretSantaNote = {
      ...draft,
      childName: draft.childName.trim(),
      childAge: cleanedAge,
      praise:
        draft.praise.trim() || "친구들과 사이좋게 지내고 양보도 잘한 일",
      mission: draft.mission.trim() || "밤 9시 전에 스스로 잠자리에 들기",
      giftHint: draft.giftHint.trim() || "크리스마스 깜짝 선물",
      avatarProvider: draft.avatarProvider || "anam",
    };
    setNote(cleaned);
    setIsSheetOpen(false);
    if (startCallAfterSave) {
      router.push("/call");
    }
  };

  const handleStartIncomingCall = (delaySec: number) => {
    setShowIncomingPicker(false);
    router.push(`/call?incoming=${delaySec}`);
  };

  if (entryView === "checking") {
    return (
      <div className="relative flex-1 flex items-center justify-center bg-[#080E1E] text-[#FAF7F2]">
        <NorthPoleBackdrop intensity="normal" />
      </div>
    );
  }

  if (entryView === "story") {
    return (
      <SantaStoryIntro
        initialNote={note}
        preloadedCarolAudio={storyCarolAudioRef.current}
        onComplete={(savedNote, startCallNow) => {
          storyCarolAudioRef.current = null;
          handleStoryComplete(savedNote, startCallNow);
        }}
        onSkip={() => {
          storyCarolAudioRef.current = null;
          handleStorySkip();
        }}
      />
    );
  }

  return (
    <div className="relative flex-1 flex flex-col justify-between bg-[#0A1120] text-[#F7F2E7] px-6 pt-7 pb-8 select-none overflow-hidden">
      {/* 북극 밤하늘 배경 */}
      <NorthPoleBackdrop intensity="normal" />

      {/* 상단 헤더: 차분한 연결 상태 & 부모님 수첩 */}
      <header className="relative z-10 flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full glass-pill">
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
          <span className="text-xs font-medium text-[#F7F2E7]/90">
            북극 공방 연결됨
          </span>
        </div>

        <button
          type="button"
          onClick={() => requestOpenParentFeature("sheet")}
          aria-label="부모님 비밀 산타 수첩 열기"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full glass-pill hover:border-[#DFBC68]/45 text-xs font-medium text-[#F7F2E7]/90 transition cursor-pointer active:scale-95"
        >
          <Lock className="w-3.5 h-3.5 text-[#DFBC68]" />
          <span>부모님 수첩</span>
        </button>
      </header>

      {/* 중앙 히어로: 산타 초상화 포털 & 고운바탕 세리프 헤드라인 */}
      <section className="relative z-10 flex flex-col items-center text-center my-auto py-4">
        <div className="mb-7">
          <SantaSnowglobePortal mode="home" size="lg" />
        </div>

        <h1 className="font-story text-[27px] sm:text-[29px] font-bold tracking-[-0.02em] text-[#F7F2E7] leading-[1.36]">
          {hasCustomName ? (
            <>
              <span className="text-[#EDD18B]">{note.childName}</span>의 전화를
              <br />
              산타가 기다리고 있어요
            </>
          ) : (
            <>
              산타할아버지가 전화를
              <br />
              기다리고 있어요
            </>
          )}
        </h1>

        <p className="mt-2.5 text-[13px] text-[#C9C1B0] leading-relaxed max-w-[300px]">
          {hasCustomName
            ? `${note.childAge || "6"}세 맞춤 비밀 수첩이 준비되어 있어요`
            : "아이 이름을 적어두면 산타가 직접 불러줘요"}
        </p>

        {/* 크리스마스 카운트다운 */}
        {daysToChristmas !== null && (
          <div
            className="mt-4 inline-flex items-center gap-2.5 pl-3.5 pr-4 py-2 rounded-2xl bg-[#121C30]/70 border border-[#DFBC68]/25 shadow-[0_6px_18px_rgba(223,188,104,0.12)]"
            aria-live="polite"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#DFBC68] shrink-0" />
            {daysToChristmas === 0 ? (
              <span className="font-story text-[15px] font-bold text-[#EDD18B]">
                오늘은 크리스마스예요
              </span>
            ) : (
              <>
                <span className="text-xs font-medium text-[#C9C1B0]">
                  크리스마스까지
                </span>
                <span className="font-story text-[20px] font-bold leading-none text-[#EDD18B] tabular-nums">
                  D-{daysToChristmas}
                </span>
              </>
            )}
          </div>
        )}

        {/* 맞춤 상태 & 칭찬 도장판 */}
        <div className="mt-5 flex items-center justify-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => requestOpenParentFeature("sheet")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#121C30]/85 hover:bg-[#192640] border border-[#F6E8C6]/15 text-xs font-medium text-[#F2DA9A] transition cursor-pointer active:scale-95"
          >
            <PencilLine className="w-3.5 h-3.5 text-[#DFBC68] shrink-0" />
            <span>
              {hasCustomName ? "비밀 수첩 수정" : "아이 이름·칭찬 적기"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowStampModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#121C30]/85 hover:bg-[#192640] border border-[#F6E8C6]/15 text-xs font-medium text-[#F7F2E7]/90 transition cursor-pointer active:scale-95"
          >
            <Star className="w-3.5 h-3.5 text-[#DFBC68] fill-[#DFBC68]" />
            <span className="tabular-nums">칭찬 도장 {habitStamps.length}/5</span>
          </button>
        </div>

        {/* 다자녀 프로필이 2명 이상일 때 빠른 전환 */}
        {profiles.length > 1 && (
          <div className="mt-3 flex items-center justify-center gap-1.5 flex-wrap">
            {profiles.map((prof, idx) => {
              const active = prof.id === activeProfileId;
              const label =
                prof.note.childName && prof.note.childName !== "우리 아이"
                  ? prof.note.childName
                  : `아이 ${idx + 1}`;
              return (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => switchProfile(prof.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                    active
                      ? "bg-[#DFBC68] text-[#0E1628]"
                      : "bg-[#121C30]/75 text-[#C9C1B0] hover:text-[#F7F2E7] border border-[#F6E8C6]/10"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 하단 액션 독: 1차 메인 통화 + 2차 수신 예약 + 절제된 3종 유틸리티 */}
      <footer className="relative z-10 flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={handleImmediateCall}
          className="w-full h-15 py-4 rounded-full btn-velvet-crimson active:scale-[0.98] text-[#F7F2E7] font-semibold text-[16px] tracking-[-0.01em] flex items-center justify-center gap-2.5 transition cursor-pointer"
        >
          <Video className="w-4 h-4 fill-current" />
          <span>산타와 영상통화 시작하기</span>
        </button>

        <button
          type="button"
          onClick={() => requestOpenParentFeature("incoming")}
          className="w-full h-12 rounded-full glass-pill hover:border-[#DFBC68]/40 text-xs font-medium text-[#F2DA9A] flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.99]"
        >
          <PhoneIncoming className="w-3.5 h-3.5 text-[#DFBC68]" />
          <span>산타에게서 먼저 전화 걸려오기</span>
        </button>

        <div className="flex items-center justify-between w-full px-1 pt-1 text-xs font-medium text-[#C9C1B0]">
          <button
            type="button"
            onClick={() => {
              previewAudioRef.current?.pause();
              setPlayingTuningSample(null);
              // 사용자 클릭 제스처 안에서 동기적으로 캐롤 Audio를 미리 시작해 즉시 재생 보장
              if (typeof window !== "undefined") {
                const carol = new window.Audio("/audio/christmas-carol-bgm.mp3");
                carol.loop = true;
                carol.volume = 0.34;
                carol.play().catch(() => {});
                storyCarolAudioRef.current = carol;
              }
              setEntryView("story");
            }}
            className="inline-flex items-center gap-1 hover:text-[#F2DA9A] transition py-1 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#DFBC68]/85" />
            <span>스토리 보기</span>
          </button>

          <button
            type="button"
            onClick={() => setShowLabSheet(true)}
            className="inline-flex items-center gap-1 hover:text-[#F2DA9A] transition py-1 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#DFBC68]/85" />
            <span>영상·음성 설정</span>
          </button>

          <button
            type="button"
            onClick={() => router.push("/report")}
            className="inline-flex items-center gap-0.5 hover:text-[#F2DA9A] transition py-1 cursor-pointer"
          >
            <span>통화 기록</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </footer>

      {/* 모달 0: 영상 모드 4종 & 목소리 튜닝 비교 시트 (점진적 공개) */}
      {showLabSheet && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#050912]/80 backdrop-blur-sm p-3"
          onClick={() => {
            previewAudioRef.current?.pause();
            setPlayingTuningSample(null);
            setShowLabSheet(false);
          }}
        >
          <div
            className="w-full max-w-[392px] rounded-[24px] bg-[#121C30] border border-[#F6E8C6]/15 p-5 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-story text-lg font-bold text-[#F7F2E7]">
                  영상 · 음성 설정
                </h2>
                <p className="text-xs text-[#C9C1B0] mt-0.5">
                  아바타 영상 방식과 산타 목소리 튜닝을 비교해 볼 수 있어요.
                </p>
              </div>
              <button
                type="button"
                aria-label="닫기"
                onClick={() => {
                  previewAudioRef.current?.pause();
                  setPlayingTuningSample(null);
                  setShowLabSheet(false);
                }}
                className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#C9C1B0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 4종 아바타 모드 선택 */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#F7F2E7]">
                  산타 영상 모드
                </span>
                <span className="text-[11px] text-[#DFBC68]">
                  {
                    AVATAR_MODE_OPTIONS.find(
                      (m) => m.mode === (note.avatarProvider || "anam")
                    )?.shortLabel
                  }
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {AVATAR_MODE_OPTIONS.map((item) => {
                  const active = (note.avatarProvider || "anam") === item.mode;
                  return (
                    <button
                      key={item.mode}
                      type="button"
                      onClick={() =>
                        setNote({ ...note, avatarProvider: item.mode })
                      }
                      className={`p-3 rounded-xl text-left border transition cursor-pointer active:scale-[0.98] ${
                        active
                          ? "bg-[#DFBC68]/15 border-[#DFBC68] text-[#F7F2E7]"
                          : "bg-[#0A1120] border-[#F6E8C6]/10 text-[#C9C1B0] hover:border-[#F6E8C6]/25"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-[#F7F2E7] truncate">
                          {item.shortLabel}
                        </span>
                        <span className="text-[10px] font-medium text-[#DFBC68] shrink-0">
                          {item.costBadge.replace(" ⭐", "")}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#C9C1B0]/85 mt-1 leading-snug line-clamp-2">
                        {item.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 현재 산타 목소리 튜닝 전/후 비교 */}
            <div className="space-y-2 pt-1 border-t border-[#F6E8C6]/10">
              <div className="flex items-center justify-between pt-2">
                <span className="text-xs font-semibold text-[#F7F2E7]">
                  산타 목소리 튜닝 비교
                </span>
                <span className="text-[11px] text-[#C9C1B0]">
                  탭해서 전/후 비교
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {VOICE_TUNING_SAMPLES.map((sample) => {
                  const isPlaying = playingTuningSample === sample.key;
                  const isApplied = sample.key === "after";
                  return (
                    <button
                      key={sample.key}
                      type="button"
                      onClick={() =>
                        toggleTuningSample(sample.key, sample.sampleUrl)
                      }
                      className={`p-3 rounded-xl flex items-center justify-between gap-2 text-left border transition cursor-pointer active:scale-[0.98] ${
                        isPlaying
                          ? "bg-[#DFBC68] text-[#0E1628] border-[#F2DA9A]"
                          : isApplied
                          ? "bg-[#DFBC68]/12 text-[#F7F2E7] border-[#DFBC68]/45 hover:bg-[#DFBC68]/18"
                          : "bg-[#0A1120] text-[#F7F2E7]/85 border-[#F6E8C6]/12 hover:border-[#F6E8C6]/25"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold leading-tight truncate">
                          {sample.label}
                        </div>
                        <div
                          className={`text-[10px] mt-0.5 truncate ${
                            isPlaying ? "text-[#0E1628]/80" : "text-[#C9C1B0]"
                          }`}
                        >
                          {sample.sublabel}
                        </div>
                      </div>
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                          isPlaying
                            ? "bg-[#0E1628]/15 text-[#0E1628]"
                            : "bg-white/10 text-[#DFBC68]"
                        }`}
                      >
                        {isPlaying ? (
                          <Square className="w-3 h-3 fill-current" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                previewAudioRef.current?.pause();
                setPlayingTuningSample(null);
                setShowLabSheet(false);
              }}
              className="w-full h-11 rounded-full bg-[#0A1120] hover:bg-[#17233B] border border-[#F6E8C6]/15 text-xs font-semibold text-[#F7F2E7] transition cursor-pointer"
            >
              완료
            </button>
          </div>
        </div>
      )}

      {/* ============================================================
          모달 1: 어른 확인 잠금 게이트 (Parent Gate)
      ============================================================ */}
      <ParentGateModal
        open={showParentGate}
        onClose={() => {
          setShowParentGate(false);
          setPendingParentAction(null);
        }}
        onVerified={handleParentVerified}
      />

      {/* ============================================================
          모달 2: 착한 어린이 칭찬 습관 도장판
      ============================================================ */}
      <HabitStampModal
        open={showStampModal}
        childName={note.childName}
        mission={note.mission}
        stamps={habitStamps}
        onToggleStamp={toggleHabitStamp}
        onResetStamps={resetHabitStamps}
        onStartPraiseCall={() => {
          setShowStampModal(false);
          router.push("/call");
        }}
        onClose={() => setShowStampModal(false)}
      />

      {/* ============================================================
          모달 3: 산타 수신 전화 타이머 선택 모달 (Incoming Call Reservation)
      ============================================================ */}
      {showIncomingPicker && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md px-6"
          onClick={() => setShowIncomingPicker(false)}
        >
          <div
            className="relative w-full max-w-[355px] rounded-[30px] bg-gradient-to-b from-[#141F3A] to-[#0A1122] border border-[#E5C158]/50 p-6 space-y-4 shadow-[0_24px_70px_rgba(0,0,0,0.9)]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowIncomingPicker(false)}
              aria-label="닫기"
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#FAF7F2]/75"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="text-center space-y-1">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-[#E5C158]/15 border border-[#E5C158]/40 flex items-center justify-center text-[#F3DC99] mb-2">
                <PhoneIncoming className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-extrabold text-[#FAF7F2]">
                산타 수신 전화 예약
              </h3>
              <p className="text-xs text-[#FAF7F2]/65 leading-relaxed">
                시간을 고른 뒤 아이 옆에 스마트폰을 놓아두면
                <br />
                북극 산타할아버지에게서 실제로 벨이 울리며 전화가 와요!
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              {INCOMING_DELAY_OPTIONS.map((opt) => (
                <button
                  key={opt.sec}
                  type="button"
                  onClick={() => handleStartIncomingCall(opt.sec)}
                  className="h-12 rounded-2xl bg-[#18233E] hover:bg-[#223257] border border-[#E5C158]/40 text-xs font-bold text-[#FFF2BF] transition active:scale-95"
                >
                  🔔 {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          Step 2. 부모님 비밀 산타 수첩 바텀시트 (다자녀 프로필 + 에피소드 기억)
      ============================================================ */}
      {isSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-md transition-opacity"
          onClick={() => setIsSheetOpen(false)}
        >
          <div
            className="relative w-full max-w-[420px] max-h-[92dvh] overflow-y-auto rounded-t-[34px] bg-gradient-to-b from-[#131E38] via-[#0E162B] to-[#090F1E] border-t-[1.5px] border-[#E5C158]/55 px-6 pt-4 pb-8 space-y-4 shadow-[0_-24px_70px_rgba(0,0,0,0.85)]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 상단 드래그 핸들 & 다시 잠그기 / 닫기 버튼 */}
            <div className="w-11 h-1 rounded-full bg-white/20 mx-auto mb-1" />

            <button
              type="button"
              onClick={() => {
                lockParentGate();
                setIsSheetOpen(false);
              }}
              className="absolute top-5 left-5 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-semibold text-[#F3DC99]"
            >
              <Lock className="w-3 h-3" />
              <span>다시 잠그기</span>
            </button>

            <button
              type="button"
              onClick={() => setIsSheetOpen(false)}
              aria-label="닫기"
              className="absolute top-5 right-5 w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 flex items-center justify-center text-[#FAF7F2]/75 transition"
            >
              <X className="w-4 h-4" />
            </button>

            {/* 봉투 왁스실 엠블럼 & 타이틀 */}
            <div className="text-center space-y-1 pt-1">
              <GoldWaxEnvelopeBadge />
              <h2 className="font-story text-xl font-bold tracking-[-0.02em] text-[#F7F2E7] pt-1">
                부모님 비밀 산타 수첩
              </h2>
              <p className="text-xs text-[#C9C1B0]">
                아이 몰래 적어두면 산타가 대화에 자연스럽게 반영해요
              </p>
            </div>

            {/* 다자녀 프로필 전환 탭 바 */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {profiles.map((prof, idx) => {
                const isSelected = prof.id === activeProfileId;
                const tabName =
                  prof.note.childName && prof.note.childName !== "우리 아이"
                    ? prof.note.childName
                    : `아이 ${idx + 1}`;
                return (
                  <div key={prof.id} className="inline-flex items-center shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        handleSaveAndClose(false);
                        setTimeout(() => {
                          switchProfile(prof.id);
                          setIsSheetOpen(true);
                        }, 0);
                      }}
                      className={`h-8 px-3 rounded-full text-xs font-bold transition ${
                        isSelected
                          ? "chip-gold-active"
                          : "bg-[#141D32] border border-white/10 text-[#FAF7F2]/65 hover:border-white/25"
                      }`}
                    >
                      {tabName}
                    </button>
                    {isSelected && profiles.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeChildProfile(prof.id)}
                        aria-label="프로필 삭제"
                        className="ml-1 w-7 h-7 rounded-full bg-white/[0.06] hover:bg-red-500/25 text-[#FAF7F2]/60 hover:text-red-300 flex items-center justify-center transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}

              {profiles.length < 4 && (
                <button
                  type="button"
                  onClick={() => {
                    setNote(draft);
                    addChildProfile();
                  }}
                  className="h-8 px-3 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-dashed border-[#E5C158]/45 text-xs font-semibold text-[#F3DC99] inline-flex items-center gap-1 shrink-0 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>동생·자녀 추가</span>
                </button>
              )}
            </div>

            {/* 에피소드 기억 안내 배지 (이전 통화 기록이 있을 때 노출) */}
            {callHistory.length > 0 && (
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-[#E5C158]/10 border border-[#E5C158]/35 text-xs text-[#F3DC99]">
                <BrainCircuit className="w-4 h-4 text-[#E5C158] shrink-0" />
                <span className="truncate">
                  이전 통화 {callHistory.length}회 기억 중 · 산타가 지난 약속을 먼저 물어봐요!
                </span>
              </div>
            )}

            {/* 1. 아이 이름 & 나이 원터치 선택 */}
            <div className="grid grid-cols-12 gap-3 items-end">
              <div className="col-span-5">
                <label className="block text-xs font-semibold text-[#FAF7F2]/75 mb-1.5">
                  아이 이름
                </label>
                <input
                  type="text"
                  value={draft.childName === "우리 아이" ? "" : draft.childName}
                  onChange={(e) =>
                    setDraft({ ...draft, childName: e.target.value })
                  }
                  placeholder="예: 지우"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#1A243B]/85 border border-white/15 text-sm font-medium text-[#FAF7F2] placeholder-[#FAF7F2]/35 focus:outline-none focus:border-[#E5C158]"
                />
              </div>

              <div className="col-span-7">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-[#FAF7F2]/75">
                    나이 (0~15세)
                  </label>
                  <span className="text-[10px] font-semibold text-[#E5C158]">
                    {getAgeToneHint(draft.childAge)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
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
                    className="w-10 h-11 rounded-xl bg-[#141D32] border border-white/15 hover:border-[#E5C158]/50 disabled:opacity-35 text-[#F3DC99] flex items-center justify-center transition active:scale-95 shrink-0"
                  >
                    <Minus className="w-3.5 h-3.5" />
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
                      aria-label="아이 나이 직접 입력"
                      className="w-full h-11 pl-3 pr-7 rounded-xl bg-[#1A243B]/85 border border-white/15 text-center text-sm font-bold text-[#FAF7F2] placeholder-[#FAF7F2]/35 focus:outline-none focus:border-[#E5C158]"
                    />
                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#E5C158]">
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
                    className="w-10 h-11 rounded-xl bg-[#141D32] border border-white/15 hover:border-[#E5C158]/50 disabled:opacity-35 text-[#F3DC99] flex items-center justify-center transition active:scale-95 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* 2. 산타가 칭찬해 줄 일 (원터치 칩 + 직접 입력) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-[#F7F2E7]/85">
                  <Star className="w-3.5 h-3.5 text-[#DFBC68]" />
                  <span>산타가 칭찬해 줄 일</span>
                </label>
                {isCustomPraise ? (
                  <span className="text-[11px] font-semibold text-[#EDD18B]">
                    직접 입력됨
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setDraft({ ...draft, praise: "" });
                      setTimeout(() => praiseInputRef.current?.focus(), 0);
                    }}
                    className="text-[11px] font-semibold text-[#E5C158]/85 hover:text-[#FFF2BF] transition"
                  >
                    + 직접 쓰기
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {QUICK_PRAISES.map((item) => {
                  const selected = draft.praise === item.value;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => setDraft({ ...draft, praise: item.value })}
                      className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-[0.98] ${
                        selected
                          ? "chip-gold-active"
                          : "bg-[#141D32]/90 border border-white/15 text-[#FAF7F2]/75 hover:border-white/25"
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              <div className="relative flex items-center">
                <PencilLine className="w-3.5 h-3.5 text-[#E5C158]/80 absolute left-3.5 pointer-events-none" />
                <input
                  ref={praiseInputRef}
                  type="text"
                  maxLength={50}
                  value={draft.praise}
                  onChange={(e) =>
                    setDraft({ ...draft, praise: e.target.value })
                  }
                  placeholder="직접 입력 (예: 유치원 발표회에서 씩씩하게 노래 부른 일)"
                  className={`w-full h-10 pl-9 pr-8 rounded-xl bg-[#1A243B]/85 text-xs font-medium text-[#FAF7F2] placeholder-[#FAF7F2]/35 focus:outline-none transition ${
                    isCustomPraise
                      ? "border border-[#E5C158]/65 shadow-[0_0_12px_rgba(229,193,88,0.14)]"
                      : "border border-white/15 focus:border-[#E5C158]"
                  }`}
                />
                {draft.praise && (
                  <button
                    type="button"
                    aria-label="칭찬 내용 지우고 직접 입력"
                    onClick={() => {
                      setDraft({ ...draft, praise: "" });
                      praiseInputRef.current?.focus();
                    }}
                    className="absolute right-2.5 w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-[#FAF7F2]/70"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* 3. 손가락 걸고 약속할 습관 (원터치 칩 + 직접 입력) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-[#F7F2E7]/85">
                  <Check className="w-3.5 h-3.5 text-[#DFBC68]" />
                  <span>손가락 걸고 약속할 습관</span>
                </label>
                {isCustomMission ? (
                  <span className="text-[11px] font-semibold text-[#EDD18B]">
                    직접 입력됨
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setDraft({ ...draft, mission: "" });
                      setTimeout(() => missionInputRef.current?.focus(), 0);
                    }}
                    className="text-[11px] font-semibold text-[#E5C158]/85 hover:text-[#FFF2BF] transition"
                  >
                    + 직접 쓰기
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {QUICK_MISSIONS.map((item) => {
                  const selected = draft.mission === item.value;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() =>
                        setDraft({ ...draft, mission: item.value })
                      }
                      className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-[0.98] ${
                        selected
                          ? "chip-gold-active"
                          : "bg-[#141D32]/90 border border-white/15 text-[#FAF7F2]/75 hover:border-white/25"
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              <div className="relative flex items-center">
                <PencilLine className="w-3.5 h-3.5 text-[#E5C158]/80 absolute left-3.5 pointer-events-none" />
                <input
                  ref={missionInputRef}
                  type="text"
                  maxLength={50}
                  value={draft.mission}
                  onChange={(e) =>
                    setDraft({ ...draft, mission: e.target.value })
                  }
                  placeholder="직접 입력 (예: 동생 장난감 뺏지 않고 사이좋게 놀기)"
                  className={`w-full h-10 pl-9 pr-8 rounded-xl bg-[#1A243B]/85 text-xs font-medium text-[#FAF7F2] placeholder-[#FAF7F2]/35 focus:outline-none transition ${
                    isCustomMission
                      ? "border border-[#E5C158]/65 shadow-[0_0_12px_rgba(229,193,88,0.14)]"
                      : "border border-white/15 focus:border-[#E5C158]"
                  }`}
                />
                {draft.mission && (
                  <button
                    type="button"
                    aria-label="약속 습관 지우고 직접 입력"
                    onClick={() => {
                      setDraft({ ...draft, mission: "" });
                      missionInputRef.current?.focus();
                    }}
                    className="absolute right-2.5 w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-[#FAF7F2]/70"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* 4. 몰래 알려주는 선물 힌트 */}
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-[#F7F2E7]/85 mb-1.5">
                <Gift className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>몰래 알려주는 선물 힌트</span>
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
                placeholder="예: 레고 소방차, 티니핑 인형 (선택)"
                className="w-full h-11 px-3.5 rounded-xl bg-[#1A243B]/85 border border-[#F6E8C6]/15 text-sm font-medium text-[#F7F2E7] placeholder-[#C9C1B0]/45 focus:outline-none focus:border-[#DFBC68]"
              />
            </div>

            {/* 시트 하단 액션 버튼 */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => handleSaveAndClose(false)}
                className="h-12 rounded-full bg-[#182238] hover:bg-[#202D49] border border-[#E5C158]/40 text-xs font-bold text-[#F3DC99] transition active:scale-[0.98]"
              >
                수첩만 저장
              </button>
              <button
                type="button"
                onClick={() => handleSaveAndClose(true)}
                className="h-12 rounded-full btn-velvet-crimson text-xs font-bold text-[#FAF7F2] flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
              >
                <Phone className="w-3.5 h-3.5 fill-current" />
                <span>저장 후 바로 통화</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
