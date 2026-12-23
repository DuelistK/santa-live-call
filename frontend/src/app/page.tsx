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
  Play,
  Square,
  SlidersHorizontal,
  BookOpen,
  Clock,
  Crown,
  Settings,
  Newspaper,
  CalendarDays,
  ShieldCheck,
  CreditCard,
  FileText,
  Fingerprint,
  Camera,
  Timer,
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
import { BottomTabNav } from "@/components/BottomTabNav";
import { BusinessFooter } from "@/components/BusinessFooter";
import { SantaClipPlayerModal } from "@/components/SantaClipPlayerModal";
import { SantaDemoVideoModal } from "@/components/SantaDemoVideoModal";
import { GoodChildScannerModal } from "@/components/GoodChildScannerModal";
import { WishlistCardModal } from "@/components/WishlistCardModal";
import { LivingRoomSantaModal } from "@/components/LivingRoomSantaModal";
import { SantaHabitTimerModal } from "@/components/SantaHabitTimerModal";
import {
  FREE_PREVIEW_CLIP,
  PARENTING_CHEAT_CLIPS,
  type SantaVoiceClip,
} from "@/lib/santaClips";
import { ADVENT_QUIZZES } from "@/lib/adventQuizzes";
import { DEFAULT_AVATAR_PROVIDER, SHOW_SUBSCRIPTIONS } from "@/lib/features";
import { isAfterChristmas, isEvePerkUsable } from "@/lib/season";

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

// 이브(12/24) 밤 산타가 먼저 거는 전화를 예약할 수 있는 시각 (24시간제, 아이 잠들기 전 저녁 시간대)
const EVE_CALL_HOURS = [19, 20, 21];

function isChristmasEveDay(now: Date): boolean {
  return now.getMonth() === 11 && now.getDate() === 24;
}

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

const NORTH_POLE_NEWS = [
  {
    tag: "루돌프 마구간",
    title: "루돌프 코가 오늘 유난히 반짝여요",
    body: "북극 눈보라 속에서도 길을 찾을 수 있게 당근 간식을 두 개나 먹었대요.",
  },
  {
    tag: "요정 선물 공방",
    title: "착한 어린이 명단 리본 포장 시작",
    body: "초록 모자 요정들이 황금 리본으로 올해의 소원 선물을 정성껏 묶고 있어요.",
  },
  {
    tag: "산타 우체국",
    title: "눈송이 우체통에 편지가 가득 쌓였어요",
    body: "오늘 밤 산타할아버지가 따뜻한 코코아를 마시며 하나씩 답장을 쓰고 계세요.",
  },
];

// 크리스마스가 지난 뒤에는 '선물 포장 시작' 소식 대신 보여 준다
const AFTER_CHRISTMAS_NEWS = {
  tag: "요정 선물 공방",
  title: "요정들이 달콤한 겨울 휴식에 들어갔어요",
  body: "따뜻한 코코아를 마시며 새해에 만들 장난감을 종이에 그려 보고 있대요.",
};

const ADVENT_SURPRISES: Record<number, { title: string; message: string }> = {
  1: { title: "북극 첫눈 인사", message: "12월이 시작됐어요! 오늘 하루 친구에게 다정하게 인사해 볼까요?" },
  2: { title: "요정의 코코아 레시피", message: "따뜻한 우유 한 잔처럼 마음도 포근한 하루를 보내요." },
  3: { title: "루돌프의 당근 비밀", message: "루돌프는 아삭아삭한 채소를 잘 먹는 친구를 제일 좋아한대요!" },
  4: { title: "반짝이는 방울 소리", message: "썰매 방울 점검 완료! 착한 약속을 지킬 때마다 방울이 울려요." },
  5: { title: "산타의 마법 수첩", message: "오늘 스스로 정리정돈을 하면 마법 수첩에 금빛 별이 찍혀요." },
  6: { title: "북극 오로라 밤하늘", message: "초록빛 오로라 아래에서 요정들이 크리스마스 노래를 연습해요." },
  7: { title: "산타 수염 빗질의 날", message: "할아버지가 영상통화 전에 하얀 수염을 곱게 빗으셨대요." },
  8: { title: "쿠키 굽는 공방", message: "계피 향기 솔솔 나는 진저브레드 쿠키가 오븐에서 구워지고 있어요." },
  9: { title: "양치질 요정의 응원", message: "치카치카 깨끗이 닦으면 꿈속에서 북극 기차를 탈 수 있대요!" },
  10: { title: "눈사람 친구 만들기", message: "마음속으로 동글동글 귀여운 눈사람 이름을 지어볼까요?" },
  11: { title: "선물 지도 점검", message: "우리 집 굴뚝과 창문 위치를 산타 지도에 반짝 표시해 두었어요." },
  12: { title: "반짝이 리본 창고", message: "빨간 리본, 황금 리본 중에 어떤 색 선물이 가장 기대되나요?" },
  13: { title: "순록 달리기 연습", message: "대셔와 댄서가 밤하늘 비행 속도를 높이는 연습을 했어요." },
  14: { title: "착한 말 씨앗", message: "'고마워요', '사랑해요' 한마디가 북극에 따뜻한 눈을 내려줘요." },
  15: { title: "산타 우체통 특급", message: "산타 편지 탭에서 할아버지께 비밀 소원 편지를 보내볼까요?" },
  16: { title: "일찍 자는 마법", message: "밤에 일찍 잠들수록 산타 썰매가 더 가까이 날아온대요." },
  17: { title: "요정 합창단 연습", message: "징글벨과 고요한 밤 캐럴이 북극 마을 가득 울려 퍼져요." },
  18: { title: "황금 종소리 체크", message: "동심을 간직한 어린이에게만 들리는 특별한 은방울 소리예요." },
  19: { title: "장난감 최종 점검", message: "요정들이 선물이 고장 나지 않았는지 마지막으로 확인 중이에요." },
  20: { title: "썰매 짐 싣기 시작", message: "산타 썰매에 커다란 빨간 자루가 차곡차곡 실리고 있어요!" },
  21: { title: "동짓날 따뜻한 밤", message: "일 년 중 밤이 가장 긴 날, 가족과 따뜻한 이야기를 나눠요." },
  22: { title: "루돌프 코 반짝 100%", message: "출발 준비 완료! 루돌프가 코를 찡긋하며 인사해요." },
  23: { title: "이브 전야 두근두근", message: "내일 밤이면 산타할아버지가 드디어 북극에서 출발하세요!" },
  24: { title: "크리스마스 이브", message: "산타 추적 탭에서 썰매 위치를 확인하고 일찍 잠자리에 들어요." },
  25: { title: "메리 크리스마스!", message: "호호호! 올 한 해 정말 멋졌단다. 행복 가득한 성탄절 보내렴!" },
};

function formatBalanceTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  if (m === 0) return `${s}초`;
  if (s === 0) return `${m}분`;
  return `${m}분 ${s}초`;
}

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
    commerceStatus,
  } = useSantaSession();

  const [entryView, setEntryView] = useState<"checking" | "story" | "home">(
    "checking"
  );
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [showParentGate, setShowParentGate] = useState(false);
  const [pendingParentAction, setPendingParentAction] = useState<
    "sheet" | "incoming" | "eve_incoming" | "guardian_menu" | "store" | "subscription" | "account" | null
  >(null);
  const [showGuardianMenu, setShowGuardianMenu] = useState(false);
  const [showStampModal, setShowStampModal] = useState(false);
  const [showIncomingPicker, setShowIncomingPicker] = useState(false);
  const [showLabSheet, setShowLabSheet] = useState(false);
  const [activeClip, setActiveClip] = useState<SantaVoiceClip | null>(null);
  const [showDemoVideo, setShowDemoVideo] = useState(false);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [showWishlistModal, setShowWishlistModal] = useState(false);
  const [showLivingRoomModal, setShowLivingRoomModal] = useState(false);
  const [showTimerModal, setShowTimerModal] = useState(false);
  const [daysToChristmas, setDaysToChristmas] = useState<number | null>(null);
  const balance = commerceStatus.loaded ? commerceStatus : null;
  const [claimedAdventDays, setClaimedAdventDays] = useState<number[]>([]);
  const [selectedAdventDay, setSelectedAdventDay] = useState<number | null>(null);
  const [adventQuizPicked, setAdventQuizPicked] = useState<number | null>(null);
  const [adventVoicePlaying, setAdventVoicePlaying] = useState(false);
  const adventVoiceRef = useRef<HTMLAudioElement | null>(null);
  const [todayDayOfMonth, setTodayDayOfMonth] = useState<number>(8);
  // 이브 예약 카드용 현재 시각 (마운트 후 브라우저 시간, 30초마다 갱신)
  const [clockNow, setClockNow] = useState<Date | null>(null);
  const [pendingEveAtMs, setPendingEveAtMs] = useState<number | null>(null);
  const clockOffsetMsRef = useRef(0);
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
      adventVoiceRef.current?.pause();
    };
  }, []);

  // 이브 예약 카드용 시계 (마운트 후 브라우저 시간)
  useEffect(() => {
    // 개발 환경 전용: ?eveAt=2026-12-24T18:30 으로 이브 시각을 미리 볼 수 있다 (운영 빌드에서는 제거됨)
    let offsetMs = 0;
    if (process.env.NODE_ENV !== "production") {
      const eveAt = new URLSearchParams(window.location.search).get("eveAt");
      const parsed = eveAt ? new Date(eveAt).getTime() : NaN;
      if (!Number.isNaN(parsed)) offsetMs = parsed - Date.now();
    }
    clockOffsetMsRef.current = offsetMs;
    const tickClock = () => setClockNow(new Date(Date.now() + offsetMs));
    tickClock();
    const clockTimer = setInterval(tickClock, 30_000);
    return () => clearInterval(clockTimer);
  }, []);

  // 서버 렌더와 날짜가 어긋나지 않도록 마운트 후 브라우저 시간으로 계산 + 어드벤트 동기화
  useEffect(() => {
    let active = true;
    const now = new Date();
    setDaysToChristmas(getDaysUntilChristmas(now));
    setTodayDayOfMonth(now.getMonth() === 11 ? now.getDate() : -1);

    fetch(`/api/advent?childProfileId=${encodeURIComponent(activeProfileId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.claimedDays)) {
          setClaimedAdventDays(data.claimedDays);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [activeProfileId]);

  const handleOpenAdventDay = async (day: number) => {
    setSelectedAdventDay(day);
    if (!claimedAdventDays.includes(day)) {
      setClaimedAdventDays((prev) => [...prev, day]);
      try {
        await fetch("/api/advent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ day, childProfileId: activeProfileId }),
        });
      } catch {
        // ignore network error
      }
    }
  };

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
      if (balance !== null && balance.availableSeconds < 10) {
        router.push("/store?ready=1");
      } else {
        router.push("/call");
      }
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
    // 비밀 수첩을 아직 적지 않은 첫 방문자는 먼저 30초 수첩 작성으로 자연스럽게 안내 (매몰 비용 + 맞춤 통화 품질 향상)
    if (!hasCustomName) {
      setDraft(note);
      setIsSheetOpen(true);
      return;
    }
    // 수첩은 준비됐지만 보유 통화 시간이 0초인 경우, 오류 화면 대신 아이 이름 맞춤 스토어로 부드럽게 연결
    if (balance !== null && balance.availableSeconds < 10) {
      router.push("/store?ready=1");
      return;
    }
    router.push("/call");
  };

  const executeParentAction = (
    target: "sheet" | "incoming" | "eve_incoming" | "guardian_menu" | "store" | "subscription" | "account",
    eveAtOverrideMs?: number
  ) => {
    if (target === "sheet") {
      setDraft(note);
      setIsSheetOpen(true);
    } else if (target === "incoming") {
      setShowIncomingPicker(true);
    } else if (target === "eve_incoming") {
      const targetAtMs = eveAtOverrideMs ?? pendingEveAtMs;
      if (targetAtMs !== null) {
        router.push(`/call?incomingAt=${targetAtMs}`);
        setPendingEveAtMs(null);
      }
    } else if (target === "guardian_menu") {
      setShowGuardianMenu(true);
    } else if (target === "store") {
      router.push("/store");
    } else if (target === "subscription") {
      router.push(SHOW_SUBSCRIPTIONS ? "/store?tab=subscription" : "/store");
    } else if (target === "account") {
      router.push("/store/account");
    }
  };

  const requestOpenParentFeature = (
    target: "sheet" | "incoming" | "eve_incoming" | "guardian_menu" | "store" | "subscription" | "account",
    eveAtOverrideMs?: number
  ) => {
    if (parentUnlocked) {
      executeParentAction(target, eveAtOverrideMs);
      return;
    }
    if (eveAtOverrideMs !== undefined) {
      setPendingEveAtMs(eveAtOverrideMs);
    }
    setPendingParentAction(target);
    setShowParentGate(true);
  };

  const handleParentVerified = () => {
    unlockParentGate();
    setShowParentGate(false);
    const target = pendingParentAction || "sheet";
    setPendingParentAction(null);
    executeParentAction(target);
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
      avatarProvider: draft.avatarProvider || DEFAULT_AVATAR_PROVIDER,
    };
    setNote(cleaned);
    setIsSheetOpen(false);
    if (startCallAfterSave) {
      if (balance !== null && balance.availableSeconds < 10) {
        router.push("/store?ready=1");
      } else {
        router.push("/call");
      }
    }
  };

  const handleReserveEveCall = (atMs: number) => {
    requestOpenParentFeature("eve_incoming", atMs);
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

  // 12/26~1/31에는 크리스마스를 기다리는 문구를 새해 문구로 바꾼다
  const afterChristmas = clockNow !== null && isAfterChristmas(clockNow);
  const evePerkUsable = clockNow !== null && isEvePerkUsable(clockNow);

  const datedNews =
    NORTH_POLE_NEWS[todayDayOfMonth % NORTH_POLE_NEWS.length] || NORTH_POLE_NEWS[0];
  const todaysNews =
    afterChristmas && datedNews.tag === AFTER_CHRISTMAS_NEWS.tag ? AFTER_CHRISTMAS_NEWS : datedNews;

  return (
    <div className="relative flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] select-none overflow-hidden">
      {/* 북극 밤하늘 배경 */}
      <NorthPoleBackdrop intensity="normal" />

      {/* 스크롤 가능한 메인 홈 본문 */}
      <div className="relative z-10 flex-1 overflow-y-auto px-5 pt-5 pb-6 space-y-5">
        {/* 상단 헤더: 첫 방문자는 '이용권 · 혜택' 바로 보기(게이트 없이 구경), 보유 시 잔여 시간 + 충전 */}
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {!balance ? (
              <div
                aria-hidden="true"
                className="h-[30px] w-28 rounded-full bg-white/[0.06] border border-white/[0.08] animate-pulse"
              />
            ) : balance.availableSeconds === 0 && balance.availableCalls === 0 ? (
              <button
                type="button"
                onClick={() => router.push("/store")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#DFBC68]/16 hover:bg-[#DFBC68]/26 border border-[#DFBC68]/45 text-xs font-semibold text-[#F2DA9A] transition cursor-pointer active:scale-95 shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#DFBC68] shrink-0" />
                <span>이용권 · 혜택</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => requestOpenParentFeature("account")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill hover:border-[#DFBC68]/45 text-xs font-medium text-[#F7F2E7] transition cursor-pointer active:scale-95"
                >
                  <Clock className="w-3.5 h-3.5 text-[#DFBC68] shrink-0" />
                  <span className="tabular-nums font-semibold">
                    {formatBalanceTime(balance.availableSeconds)}
                  </span>
                  {balance.availableCalls > 0 && (
                    <span className="text-[10px] text-[#EDD18B] pl-1 border-l border-white/15">
                      {balance.availableCalls}회
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => router.push("/store")}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#DFBC68]/18 hover:bg-[#DFBC68]/28 border border-[#DFBC68]/45 text-[11px] font-semibold text-[#F2DA9A] transition cursor-pointer active:scale-95 shrink-0"
                >
                  <Plus className="w-3 h-3" />
                  <span>충전</span>
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              if (process.env.NODE_ENV !== "production") {
                requestOpenParentFeature("guardian_menu");
              } else {
                router.push("/my");
              }
            }}
            aria-label="보호자 마이페이지 열기"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill hover:border-[#DFBC68]/45 text-xs font-medium text-[#F7F2E7]/90 transition cursor-pointer active:scale-95 shrink-0"
          >
            <Settings className="w-3.5 h-3.5 text-[#DFBC68]" />
            <span>보호자</span>
          </button>
        </header>

        {/* 이브(12/24) 당일에만: 오늘 밤 산타가 먼저 거는 전화 예약 */}
        {clockNow && isChristmasEveDay(clockNow) && (() => {
          const nowMs = clockNow.getTime();
          const slots = EVE_CALL_HOURS.map((hour) => {
            const at = new Date(clockNow);
            at.setHours(hour, 0, 0, 0);
            // 1분도 안 남은 시각은 예약할 수 없게 막는다
            return { hour, atMs: at.getTime(), open: at.getTime() - nowMs > 60_000 };
          });
          const anyOpen = slots.some((slot) => slot.open);
          const needsCharge = balance !== null && balance.availableSeconds < 10;
          return (
            <section className="rounded-[20px] bg-gradient-to-br from-[#3A1420] via-[#1C1830] to-[#121C30] border border-[#DFBC68]/45 p-4 space-y-3 shadow-[0_10px_28px_rgba(158,27,32,0.25)]">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#EDD18B]">
                <PhoneIncoming className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>크리스마스 이브 특별 예약</span>
              </div>
              <h2 className="font-story text-[17px] font-bold text-[#F7F2E7] leading-snug">
                오늘 밤, 산타할아버지가
                <br />
                <span className="text-[#EDD18B]">{hasCustomName ? note.childName : "우리 아이"}</span>에게 먼저 전화해요
              </h2>
              <p className="text-xs text-[#C9C1B0] leading-relaxed">
                시간을 고르고 휴대폰 화면을 켜 둔 채 두면, 그 시각에 북극에서 벨이 울려요.
              </p>
              {needsCharge ? (
                <button
                  type="button"
                  onClick={() => requestOpenParentFeature("store")}
                  className="w-full h-11 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] text-[13px] font-bold transition cursor-pointer active:scale-[0.98]"
                >
                  통화 시간 충전하고 예약하기
                </button>
              ) : anyOpen ? (
                <div className="grid grid-cols-3 gap-2">
                  {slots.map((slot) => (
                    <button
                      key={slot.hour}
                      type="button"
                      disabled={!slot.open}
                      onClick={() => handleReserveEveCall(slot.atMs - clockOffsetMsRef.current)}
                      className="h-11 rounded-2xl bg-[#18233E] hover:bg-[#223257] border border-[#E5C158]/45 text-[13px] font-bold text-[#FFF2BF] transition cursor-pointer active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed disabled:active:scale-100"
                    >
                      {slot.open ? `오후 ${slot.hour - 12}시` : "지났어요"}
                    </button>
                  ))}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => requestOpenParentFeature("incoming")}
                  className="w-full h-11 rounded-full bg-[#18233E] hover:bg-[#223257] border border-[#E5C158]/45 text-[13px] font-bold text-[#FFF2BF] transition cursor-pointer active:scale-[0.98]"
                >
                  지금 산타 전화 걸려오게 하기
                </button>
              )}
            </section>
          );
        })()}

        {/* 크리스마스가 지난 뒤(12/26~1/31): 크리스마스 이야기와 새해 약속을 나누는 통화 권하기 */}
        {afterChristmas && (() => {
          const needsCharge = balance !== null && balance.availableSeconds < 10;
          return (
            <section className="rounded-[20px] bg-gradient-to-br from-[#172540] via-[#1C1830] to-[#121C30] border border-[#DFBC68]/45 p-4 space-y-3 shadow-[0_10px_28px_rgba(223,188,104,0.14)]">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#EDD18B]">
                <Sparkles className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>산타할아버지의 새해 안부</span>
              </div>
              <h2 className="font-story text-[17px] font-bold text-[#F7F2E7] leading-snug break-keep">
                “선물은 잘 받았니?”
                <br />
                <span className="text-[#EDD18B]">{hasCustomName ? note.childName : "우리 아이"}</span>의 이야기가 궁금하대요
              </h2>
              <p className="text-xs text-[#C9C1B0] leading-relaxed break-keep">
                크리스마스를 어떻게 보냈는지 들려주고, 새해에 지킬 약속도 산타와 함께 정해 보세요.
              </p>
              {needsCharge ? (
                <button
                  type="button"
                  onClick={() => requestOpenParentFeature("store")}
                  className="w-full h-11 rounded-full bg-[#18233E] hover:bg-[#223257] border border-[#E5C158]/45 text-[13px] font-bold text-[#FFF2BF] transition cursor-pointer active:scale-[0.98]"
                >
                  보호자님, 통화 시간 살펴보기
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleImmediateCall}
                    className="w-full h-11 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] text-[13px] font-bold transition cursor-pointer active:scale-[0.98]"
                  >
                    산타에게 이야기 들려주기
                  </button>
                  {balance !== null && (
                    <p className="text-[11px] text-[#C9C1B0] text-center">
                      남은 통화 시간 {formatBalanceTime(balance.availableSeconds)} · 바로 통화할 수 있어요
                    </p>
                  )}
                </>
              )}
            </section>
          );
        })()}

        {/* 중앙 히어로: 크리스마스 카운트다운 + 산타 캐릭터 + 환영 메시지 + 메인 영상통화 CTA */}
        <section className="flex flex-col items-center text-center pt-1">
          {daysToChristmas !== null && (
            <div
              className="mb-4 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#121C30]/80 border border-[#DFBC68]/28 shadow-[0_6px_18px_rgba(223,188,104,0.12)]"
              aria-live="polite"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#DFBC68] shrink-0" />
              {afterChristmas ? (
                <span className="font-story text-xs font-bold text-[#EDD18B]">
                  새해에는 어떤 약속을 해 볼까요?
                </span>
              ) : daysToChristmas === 0 ? (
                <span className="font-story text-xs font-bold text-[#EDD18B]">
                  오늘은 크리스마스예요
                </span>
              ) : (
                <>
                  <span className="text-[11px] font-medium text-[#C9C1B0]">
                    크리스마스까지
                  </span>
                  <span className="font-story text-sm font-bold leading-none text-[#EDD18B] tabular-nums">
                    D-{daysToChristmas}
                  </span>
                </>
              )}
            </div>
          )}

          <div className="mb-4">
            <SantaSnowglobePortal mode="home" size="md" />
          </div>

          <h1 className="font-story text-[24px] font-bold tracking-[-0.02em] text-[#F7F2E7] leading-[1.35]">
            {hasCustomName ? (
              <>
                <span className="text-[#EDD18B]">{note.childName}</span>의 전화를
                <br />
                산타할아버지가 기다려요
              </>
            ) : (
              <>
                산타할아버지가 전화를
                <br />
                기다리고 있어요
              </>
            )}
          </h1>

          <p className="mt-1.5 text-xs text-[#C9C1B0] leading-relaxed max-w-[290px]">
            {hasCustomName
              ? `✓ ${note.childName}(${note.childAge || "6"}세) 맞춤 비밀 수첩이 준비되어 있어요`
              : "아이 이름과 칭찬할 일을 먼저 적어두면 산타가 직접 불러줘요"}
          </p>

          {/* 첫 방문자 2단계 가이드: 비밀 수첩 적기 → 산타 영상통화 */}
          {!hasCustomName && (
            <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#121C30]/80 border border-[#DFBC68]/25 text-[10.5px]">
              <span className="font-bold text-[#EDD18B]">① 비밀 수첩 적기 (30초)</span>
              <span className="text-[#C9C1B0]/45">→</span>
              <span className="text-[#C9C1B0]/75">② 산타 영상통화</span>
            </div>
          )}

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

          {/* 가장 중요한 메인 CTA: 수첩 미작성 시 수첩 먼저 적기 → 작성 완료 시 산타 영상통화 */}
          <div className="w-full mt-5 space-y-2.5">
            <button
              type="button"
              onClick={handleImmediateCall}
              className="w-full py-4 rounded-full btn-velvet-crimson active:scale-[0.98] text-[#F7F2E7] font-bold text-[16px] tracking-[-0.01em] flex items-center justify-center gap-2.5 transition cursor-pointer"
            >
              {hasCustomName ? (
                <>
                  <Video className="w-5 h-5 fill-current" />
                  <span>산타와 영상통화하기</span>
                </>
              ) : (
                <>
                  <PencilLine className="w-5 h-5" />
                  <span>비밀 수첩 적고 산타 전화하기</span>
                </>
              )}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => requestOpenParentFeature("incoming")}
                className="h-10 rounded-full glass-pill hover:border-[#DFBC68]/40 text-[11px] font-medium text-[#F2DA9A] flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
              >
                <PhoneIncoming className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>먼저 전화 걸려오기</span>
              </button>
              <button
                type="button"
                onClick={() => requestOpenParentFeature("sheet")}
                className="h-10 rounded-full glass-pill hover:border-[#DFBC68]/40 text-[11px] font-medium text-[#F7F2E7]/90 flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
              >
                <PencilLine className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>{hasCustomName ? "비밀 수첩 수정" : "아이 정보 적기"}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setActiveClip(FREE_PREVIEW_CLIP)}
                className="h-10 rounded-full bg-[#121C30]/85 hover:bg-[#182542] border border-[#DFBC68]/30 text-[11px] font-semibold text-[#EDD18B] flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
              >
                <Play className="w-3.5 h-3.5 text-[#DFBC68] fill-current shrink-0" />
                <span>10초 목소리 맛보기</span>
              </button>
              <button
                type="button"
                onClick={() => setShowDemoVideo(true)}
                className="h-10 rounded-full bg-[#121C30]/85 hover:bg-[#182542] border border-[#DFBC68]/35 text-[11px] font-semibold text-[#F7F2E7] flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
              >
                <Video className="w-3.5 h-3.5 text-[#DFBC68] shrink-0" />
                <span>20초 실제 통화 시연</span>
              </button>
            </div>
          </div>
        </section>

        {/* 북극 놀이 & 생활 마법 4종: 스캐너 · 소원장 · 거실 산타 인증샷 · 3분 양치/5분 정리 타이머 (누구나 무료 · 원가 0원) */}
        <section className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setShowScannerModal(true)}
            className="rounded-[20px] bg-gradient-to-b from-[#162440] to-[#10192D] hover:border-[#DFBC68]/45 border border-[#DFBC68]/25 p-3.5 text-left space-y-2 transition cursor-pointer active:scale-[0.98]"
          >
            <div className="flex items-center justify-between">
              <span className="w-9 h-9 rounded-2xl bg-[#DFBC68]/15 border border-[#DFBC68]/35 flex items-center justify-center">
                <Fingerprint className="w-5 h-5 text-[#DFBC68]" />
              </span>
              <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                무료 놀이
              </span>
            </div>
            <div>
              <p className="font-story text-[13px] font-bold text-[#F7F2E7] leading-snug">
                착한 어린이 스캐너
              </p>
              <p className="text-[10.5px] text-[#C9C1B0] mt-0.5 leading-snug break-keep">
                손가락을 3초 꾹 눌러 오늘의 점수를 확인해요
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setShowWishlistModal(true)}
            className="rounded-[20px] bg-gradient-to-b from-[#162440] to-[#10192D] hover:border-[#DFBC68]/45 border border-[#DFBC68]/25 p-3.5 text-left space-y-2 transition cursor-pointer active:scale-[0.98]"
          >
            <div className="flex items-center justify-between">
              <span className="w-9 h-9 rounded-2xl bg-[#DFBC68]/15 border border-[#DFBC68]/35 flex items-center justify-center">
                <Gift className="w-5 h-5 text-[#DFBC68]" />
              </span>
              <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#DFBC68]/15 text-[#EDD18B] border border-[#DFBC68]/30">
                가족 공유
              </span>
            </div>
            <div>
              <p className="font-story text-[13px] font-bold text-[#F7F2E7] leading-snug">
                공식 소원장 만들기
              </p>
              <p className="text-[10.5px] text-[#C9C1B0] mt-0.5 leading-snug break-keep">
                받고 싶은 선물 1~3순위 카드 발급·공유
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setShowLivingRoomModal(true)}
            className="rounded-[20px] bg-gradient-to-b from-[#162440] to-[#10192D] hover:border-[#DFBC68]/45 border border-[#DFBC68]/25 p-3.5 text-left space-y-2 transition cursor-pointer active:scale-[0.98]"
          >
            <div className="flex items-center justify-between">
              <span className="w-9 h-9 rounded-2xl bg-[#DFBC68]/15 border border-[#DFBC68]/35 flex items-center justify-center">
                <Camera className="w-5 h-5 text-[#DFBC68]" />
              </span>
              <span
                className={`text-[9.5px] font-bold px-2 py-0.5 rounded-full border ${
                  commerceStatus.loaded && commerceStatus.hasPremiumContent
                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-400/35"
                    : "bg-[#DFBC68]/15 text-[#EDD18B] border-[#DFBC68]/35"
                }`}
              >
                {commerceStatus.loaded && commerceStatus.hasPremiumContent
                  ? "무제한 열림"
                  : "미리보기 무료"}
              </span>
            </div>
            <div>
              <p className="font-story text-[13px] font-bold text-[#F7F2E7] leading-snug">
                거실 산타 인증샷
              </p>
              <p className="text-[10.5px] text-[#C9C1B0] mt-0.5 leading-snug break-keep">
                우리 집 거실 사진에 산타 방문 합성·CCTV 스탬프
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setShowTimerModal(true)}
            className="rounded-[20px] bg-gradient-to-b from-[#162440] to-[#10192D] hover:border-[#DFBC68]/45 border border-[#DFBC68]/25 p-3.5 text-left space-y-2 transition cursor-pointer active:scale-[0.98]"
          >
            <div className="flex items-center justify-between">
              <span className="w-9 h-9 rounded-2xl bg-[#DFBC68]/15 border border-[#DFBC68]/35 flex items-center justify-center">
                <Timer className="w-5 h-5 text-[#DFBC68]" />
              </span>
              <span
                className={`text-[9.5px] font-bold px-2 py-0.5 rounded-full border ${
                  commerceStatus.loaded && commerceStatus.hasPaidPass
                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-400/35"
                    : "bg-[#DFBC68]/15 text-[#EDD18B] border-[#DFBC68]/35"
                }`}
              >
                {commerceStatus.loaded && commerceStatus.hasPaidPass
                  ? "무제한 열림"
                  : "이용권 특전"}
              </span>
            </div>
            <div>
              <p className="font-story text-[13px] font-bold text-[#F7F2E7] leading-snug">
                산타 양치·정리 타이머
              </p>
              <p className="text-[10.5px] text-[#C9C1B0] mt-0.5 leading-snug break-keep">
                산타 응원과 캐럴로 매일 습관 미션·별 도장
              </p>
            </div>
          </button>
        </section>

        {/* 산타 육아 치트키: 상황별 15초 산타 영상 메시지 6종 (30분 이상 이용권 구매자 무제한 전용 · 통화 시간 차감 0초) */}
        <section className="rounded-[22px] bg-[#121C30]/92 border border-[#F6E8C6]/12 p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#DFBC68] shrink-0" />
                <h2 className="font-story text-sm font-bold text-[#F7F2E7]">
                  산타 육아 치트키 영상 6종
                </h2>
              </div>
              <p className="text-[11px] text-[#C9C1B0]">
                양치·취침·식사할 때 통화 시간 차감 없이 바로 틀어주세요 (30분 이상 이용권)
              </p>
            </div>
            {commerceStatus.loaded && (
              <span
                className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  commerceStatus.hasParentingClips
                    ? "bg-emerald-500/15 border-emerald-400/35 text-emerald-300"
                    : "bg-[#DFBC68]/15 border-[#DFBC68]/35 text-[#EDD18B]"
                }`}
              >
                {commerceStatus.hasParentingClips ? "무제한 열림" : "30분권 특전"}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {PARENTING_CHEAT_CLIPS.map((clip) => {
              const isLocked = commerceStatus.loaded && !commerceStatus.hasParentingClips;
              return (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => setActiveClip(clip)}
                  className="p-3 rounded-2xl bg-[#0A1120]/85 hover:bg-[#16233E] border border-[#F6E8C6]/10 hover:border-[#DFBC68]/35 text-left transition cursor-pointer active:scale-[0.98] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#F7F2E7] truncate flex items-center gap-1">
                      <span aria-hidden="true">{clip.emoji}</span>
                      <span className="truncate">{clip.shortLabel}</span>
                    </p>
                    <p className="text-[10.5px] text-[#C9C1B0] truncate mt-0.5">
                      {clip.situation}
                    </p>
                  </div>
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                      isLocked
                        ? "bg-white/[0.05] border border-white/10 text-[#C9C1B0]"
                        : "bg-[#DFBC68]/18 border border-[#DFBC68]/40 text-[#EDD18B]"
                    }`}
                  >
                    {isLocked ? (
                      <Lock className="w-3 h-3" />
                    ) : (
                      <Play className="w-3 h-3 fill-current ml-0.5" />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 크리스마스 미션 (습관 도장판 연동) */}
        <section className="rounded-[20px] bg-[#121C30]/90 border border-[#F6E8C6]/10 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F7F2E7]">
              <Star className="w-3.5 h-3.5 text-[#DFBC68] fill-[#DFBC68]" />
              <span>{afterChristmas ? "새해 약속 미션" : "크리스마스 미션"}</span>
            </span>
            <span className="text-[11px] font-semibold text-[#EDD18B] tabular-nums">
              별 도장 {habitStamps.length} / 5
            </span>
          </div>

          <p className="text-xs text-[#C9C1B0] leading-relaxed">
            오늘의 약속: <span className="text-[#F7F2E7] font-medium">{note.mission}</span>
          </p>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => {
                const filled = habitStamps.length >= n;
                return (
                  <span
                    key={n}
                    className={`w-7 h-7 rounded-full flex items-center justify-center border text-xs ${
                      filled
                        ? "bg-[#DFBC68]/20 border-[#DFBC68] text-[#EDD18B]"
                        : "bg-[#0A1120] border-white/10 text-white/25"
                    }`}
                  >
                    ★
                  </span>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setShowStampModal(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-[#F6E8C6]/15 text-[11px] font-semibold text-[#F2DA9A] transition cursor-pointer"
            >
              <span>도장 찍기</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>

        {/* 오늘의 북극 소식 */}
        <section className="rounded-[20px] bg-[#121C30]/90 border border-[#F6E8C6]/10 p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#EDD18B]">
              <Newspaper className="w-3.5 h-3.5 text-[#DFBC68]" />
              <span>오늘의 북극 소식</span>
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/[0.06] text-[#C9C1B0]">
              {todaysNews.tag}
            </span>
          </div>
          <h2 className="font-story text-sm font-bold text-[#F7F2E7]">
            {todaysNews.title}
          </h2>
          <p className="text-xs text-[#C9C1B0] leading-relaxed">
            {todaysNews.body}
          </p>
        </section>

        {/* 비프리미엄 보호자에게만 절제된 톤으로 이브 특전 안내 표시 */}
        {commerceStatus.loaded && !commerceStatus.hasPremiumContent && (
          <section className="rounded-[20px] bg-gradient-to-r from-[#172540] via-[#131E34] to-[#1A1A2E] border border-[#DFBC68]/30 p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1 text-[10px] font-bold text-[#EDD18B] tracking-wide">
                <Crown className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>
                  {SHOW_SUBSCRIPTIONS
                    ? "보호자 전용 · 북극 패밀리 멤버십"
                    : evePerkUsable
                    ? "보호자 전용 · 크리스마스 이브 특전"
                    : "보호자 전용 · 프리미엄 특전"}
                </span>
              </div>
              <p className="text-xs text-[#F7F2E7]/90 font-medium mt-1 leading-snug">
                {SHOW_SUBSCRIPTIONS
                  ? evePerkUsable
                    ? "정기 구독 · 이브 특전 이용권 보기"
                    : "정기 구독 · 프리미엄 이용권 보기"
                  : evePerkUsable
                  ? "10분 이상 이용권에 프리미엄 편지지 · 이브 산타 추적 특전"
                  : "10분 이상 이용권에 프리미엄 편지지 · 거실 산타 인증샷 특전"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => requestOpenParentFeature("subscription")}
              className="px-3.5 py-2 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] text-[11px] font-bold shrink-0 transition cursor-pointer active:scale-95"
            >
              살펴보기
            </button>
          </section>
        )}

        {/* 어드벤트 캘린더 (12월 1일 ~ 25일 선물 상자 25칸 + 미니 퀴즈 + 산타 응원 음성) */}
        <section className="rounded-[20px] bg-[#121C30]/90 border border-[#F6E8C6]/10 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F7F2E7]">
              <CalendarDays className="w-3.5 h-3.5 text-[#DFBC68]" />
              <span>25칸 선물 상자 어드벤트</span>
            </span>
            <span className="text-[11px] text-[#EDD18B] font-semibold tabular-nums">
              {claimedAdventDays.length}/25 열림
            </span>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {Array.from({ length: 25 }, (_, i) => i + 1).map((day) => {
              const opened = claimedAdventDays.includes(day);
              const isToday = !afterChristmas && todayDayOfMonth > 0 && day === Math.min(25, todayDayOfMonth);
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => {
                    if (adventVoiceRef.current) {
                      adventVoiceRef.current.pause();
                      setAdventVoicePlaying(false);
                    }
                    setAdventQuizPicked(null);
                    handleOpenAdventDay(day);
                  }}
                  className={`relative h-12 rounded-xl border text-xs font-bold tabular-nums flex flex-col items-center justify-center overflow-hidden transition cursor-pointer active:scale-95 ${
                    opened
                      ? "bg-[#DFBC68]/20 border-[#DFBC68]/65 text-[#EDD18B]"
                      : isToday
                      ? "bg-gradient-to-b from-[#9E1B20]/60 to-[#6E1216]/75 border-[#DFBC68] text-[#F7F2E7] shadow-[0_0_14px_rgba(223,188,104,0.35)]"
                      : "bg-[#0A1120]/90 border-white/10 text-[#C9C1B0] hover:border-[#DFBC68]/45"
                  }`}
                >
                  {/* 미개봉 선물 상자 골드 리본 십자 장식 */}
                  {!opened && (
                    <>
                      <span className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1.5px] bg-[#DFBC68]/20" />
                      <span className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[1.5px] bg-[#DFBC68]/20" />
                    </>
                  )}
                  <span className="relative z-10 leading-none">{day}</span>
                  <span className="relative z-10 mt-0.5 text-[9px] leading-none">
                    {opened ? "★" : isToday ? "🎁" : ""}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
        <BusinessFooter />
      </div>

      {/* 하단 5개 탭 내비게이션 */}
      <BottomTabNav />

      {/* 어드벤트 선물 상자 열기 팝업 (북극 이야기 + 크리스마스 미니 퀴즈 + 산타 응원 음성) */}
      {selectedAdventDay !== null && (() => {
        const quiz = ADVENT_QUIZZES[selectedAdventDay];
        const closeAdvent = () => {
          if (adventVoiceRef.current) {
            adventVoiceRef.current.pause();
            adventVoiceRef.current.currentTime = 0;
          }
          setAdventVoicePlaying(false);
          setAdventQuizPicked(null);
          setSelectedAdventDay(null);
        };
        const toggleAdventVoice = () => {
          if (adventVoicePlaying && adventVoiceRef.current) {
            adventVoiceRef.current.pause();
            setAdventVoicePlaying(false);
            return;
          }
          const voiceUrl =
            selectedAdventDay % 3 === 0
              ? "/audio/santa-clips/big-praise.mp3"
              : selectedAdventDay % 2 === 0
              ? "/audio/santa-clips/stamp-praise-2.mp3"
              : "/audio/santa-clips/stamp-praise-1.mp3";
          const audio = new Audio(voiceUrl);
          audio.onended = () => setAdventVoicePlaying(false);
          adventVoiceRef.current = audio;
          audio
            .play()
            .then(() => setAdventVoicePlaying(true))
            .catch(() => setAdventVoicePlaying(false));
        };
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 backdrop-blur-sm px-5 select-none"
            onClick={closeAdvent}
          >
            <div
              className="w-full max-w-[356px] rounded-[26px] bg-gradient-to-b from-[#152340] to-[#0D1628] border border-[#DFBC68]/45 p-5 text-center space-y-3.5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#DFBC68]/15 border border-[#DFBC68]/40 text-[11px] font-bold text-[#EDD18B]">
                <Gift className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>12월 {selectedAdventDay}일 북극 선물 상자</span>
              </span>

              <div className="space-y-1.5">
                <h3 className="font-story text-lg font-bold text-[#F7F2E7]">
                  {ADVENT_SURPRISES[selectedAdventDay]?.title || "북극의 작은 선물"}
                </h3>
                <p className="text-xs text-[#C9C1B0] leading-relaxed break-keep">
                  {ADVENT_SURPRISES[selectedAdventDay]?.message}
                </p>
              </div>

              {quiz && (
                <div className="rounded-2xl bg-[#0A1120]/85 border border-[#F6E8C6]/12 p-3.5 text-left space-y-2.5">
                  <p className="text-[11px] font-bold text-[#DFBC68]">
                    오늘의 크리스마스 미니 퀴즈
                  </p>
                  <p className="text-xs font-semibold text-[#F7F2E7] leading-snug break-keep">
                    Q. {quiz.question}
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {quiz.options.map((opt, idx) => {
                      const picked = adventQuizPicked === idx;
                      const isCorrect = idx === quiz.answerIndex;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setAdventQuizPicked(idx)}
                          className={`px-2.5 py-2 rounded-xl border text-[11px] font-semibold transition cursor-pointer ${
                            picked
                              ? isCorrect
                                ? "bg-emerald-500/20 border-emerald-400 text-emerald-200"
                                : "bg-amber-500/15 border-amber-400/60 text-amber-200"
                              : "bg-[#121C30] border-white/10 text-[#F7F2E7]/90 hover:border-[#DFBC68]/45"
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {adventQuizPicked !== null && (
                    <p
                      className={`text-[11px] font-semibold leading-snug ${
                        adventQuizPicked === quiz.answerIndex
                          ? "text-emerald-300"
                          : "text-amber-300"
                      }`}
                    >
                      {adventQuizPicked === quiz.answerIndex
                        ? quiz.cheer
                        : "아까워요! 다른 보기도 한번 눌러볼까요?"}
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={toggleAdventVoice}
                  className="h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-[#EDD18B] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Volume2 className={`w-3.5 h-3.5 ${adventVoicePlaying ? "animate-pulse" : ""}`} />
                  <span>{adventVoicePlaying ? "멈춤" : "산타 응원 듣기"}</span>
                </button>
                <button
                  type="button"
                  onClick={closeAdvent}
                  className="h-10 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] text-xs font-bold transition cursor-pointer"
                >
                  닫기
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 보호자 설정 메뉴 시트 (이용권·구독·비밀수첩·관리자·약관 통합 진입) */}
      {showGuardianMenu && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#050912]/80 backdrop-blur-sm p-3"
          onClick={() => setShowGuardianMenu(false)}
        >
          <div
            className="w-full max-w-[392px] rounded-[24px] bg-[#121C30] border border-[#F6E8C6]/15 p-5 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-1">
              <div>
                <h2 className="font-story text-lg font-bold text-[#F7F2E7]">
                  보호자 설정 메뉴
                </h2>
                <p className="text-[11px] text-[#C9C1B0]">
                  {SHOW_SUBSCRIPTIONS ? "결제·구독·아이 맞춤 설정은" : "결제·아이 맞춤 설정은"} 보호자만 관리할 수 있어요
                </p>
              </div>
              <button
                type="button"
                aria-label="닫기"
                onClick={() => setShowGuardianMenu(false)}
                className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#C9C1B0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setShowGuardianMenu(false);
                  setDraft(note);
                  setIsSheetOpen(true);
                }}
                className="w-full p-3 rounded-xl bg-[#0A1120] hover:bg-[#17233B] border border-[#F6E8C6]/10 flex items-center justify-between text-left transition cursor-pointer"
              >
                <span className="flex items-center gap-2.5 text-xs font-semibold text-[#F7F2E7]">
                  <PencilLine className="w-4 h-4 text-[#DFBC68]" />
                  <span>부모님 비밀 산타 수첩 (다자녀·칭찬·약속)</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#C9C1B0]" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowGuardianMenu(false);
                  router.push("/store");
                }}
                className="w-full p-3 rounded-xl bg-[#0A1120] hover:bg-[#17233B] border border-[#DFBC68]/30 flex items-center justify-between text-left transition cursor-pointer"
              >
                <span className="flex items-center gap-2.5 text-xs font-semibold text-[#EDD18B]">
                  <CreditCard className="w-4 h-4 text-[#DFBC68]" />
                  <span>
                    {SHOW_SUBSCRIPTIONS ? "이용권 충전 · 정기 구독" : "이용권 충전"}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#DFBC68]" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowGuardianMenu(false);
                  router.push("/store/account");
                }}
                className="w-full p-3 rounded-xl bg-[#0A1120] hover:bg-[#17233B] border border-[#F6E8C6]/10 flex items-center justify-between text-left transition cursor-pointer"
              >
                <span className="flex items-center gap-2.5 text-xs font-semibold text-[#F7F2E7]">
                  <Crown className="w-4 h-4 text-[#DFBC68]" />
                  <span>
                    {SHOW_SUBSCRIPTIONS ? "보유 이용권 · 구독 관리 · 구매 내역 / 복원" : "보유 이용권 · 구매 내역 / 복원"}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#C9C1B0]" />
              </button>

              {process.env.NODE_ENV !== "production" && (
                <button
                  type="button"
                  onClick={() => {
                    setShowGuardianMenu(false);
                    setShowLabSheet(true);
                  }}
                  className="w-full p-3 rounded-xl bg-[#0A1120] hover:bg-[#17233B] border border-[#F6E8C6]/10 flex items-center justify-between text-left transition cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 text-xs font-semibold text-[#F7F2E7]">
                    <SlidersHorizontal className="w-4 h-4 text-[#DFBC68]" />
                    <span>[개발] 영상 모드 · 산타 목소리 실험실</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#C9C1B0]" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowGuardianMenu(false);
                  previewAudioRef.current?.pause();
                  setPlayingTuningSample(null);
                  if (typeof window !== "undefined") {
                    const carol = new window.Audio("/audio/christmas-carol-bgm.mp3");
                    carol.loop = true;
                    carol.volume = 0.34;
                    carol.play().catch(() => {});
                    storyCarolAudioRef.current = carol;
                  }
                  setEntryView("story");
                }}
                className="w-full p-3 rounded-xl bg-[#0A1120] hover:bg-[#17233B] border border-[#F6E8C6]/10 flex items-center justify-between text-left transition cursor-pointer"
              >
                <span className="flex items-center gap-2.5 text-xs font-semibold text-[#F7F2E7]">
                  <BookOpen className="w-4 h-4 text-[#DFBC68]" />
                  <span>동화 오프닝 스토리 다시 보기</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#C9C1B0]" />
              </button>

              <div className={process.env.NODE_ENV !== "production" ? "grid grid-cols-2 gap-2 pt-1" : "pt-1"}>
                <button
                  type="button"
                  onClick={() => {
                    setShowGuardianMenu(false);
                    router.push("/legal");
                  }}
                  className="w-full p-2.5 rounded-xl bg-[#0A1120] hover:bg-[#17233B] border border-white/10 text-[11px] font-medium text-[#C9C1B0] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[#DFBC68]" />
                  <span>약관·개인정보·환불</span>
                </button>
                {process.env.NODE_ENV !== "production" && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowGuardianMenu(false);
                      router.push("/admin");
                    }}
                    className="p-2.5 rounded-xl bg-[#0A1120] hover:bg-[#17233B] border border-white/10 text-[11px] font-medium text-[#C9C1B0] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[#DFBC68]" />
                    <span>관리자 콘솔</span>
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                lockParentGate();
                setShowGuardianMenu(false);
              }}
              className="w-full h-10 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-[#C9C1B0] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>보호자 잠금 다시 걸기</span>
            </button>
          </div>
        </div>
      )}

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
                      (m) => m.mode === (note.avatarProvider || DEFAULT_AVATAR_PROVIDER)
                    )?.shortLabel
                  }
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {AVATAR_MODE_OPTIONS.map((item) => {
                  const active = (note.avatarProvider || DEFAULT_AVATAR_PROVIDER) === item.mode;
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
          role="dialog"
          aria-modal="true"
          aria-label="부모님 비밀 산타 수첩"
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
                        setNote(draft);
                        switchProfile(prof.id);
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
                        onClick={() => {
                          if (
                            window.confirm(
                              `'${tabName}' 프로필과 저장된 통화 기록·도장을 삭제할까요?`
                            )
                          ) {
                            removeChildProfile(prof.id);
                          }
                        }}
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

            {/* 수첩은 기기에 저장되고 통화할 때만 쓰인다는 안내 */}
            <p className="text-[11px] leading-relaxed text-[#C9C1B0]/80 text-center">
              수첩 내용은 이 기기에 저장되고, 산타와 통화할 때만 쓰여요.
            </p>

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
                {balance !== null && balance.availableSeconds < 10 ? (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>저장 후 이용권 고르기</span>
                  </>
                ) : (
                  <>
                    <Phone className="w-3.5 h-3.5 fill-current" />
                    <span>저장 후 바로 통화</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <SantaDemoVideoModal
        open={showDemoVideo}
        onClose={() => setShowDemoVideo(false)}
        ctaLabel={hasCustomName ? "산타와 영상통화 시작" : "우리 아이 수첩 적고 시작"}
        onCtaClick={handleImmediateCall}
      />

      <SantaClipPlayerModal
        clip={activeClip}
        locked={Boolean(activeClip && !activeClip.free && !commerceStatus.hasParentingClips)}
        onClose={() => setActiveClip(null)}
        onUnlockClick={() => router.push("/store?pick=prod_time_30m")}
        onStartLiveCall={handleImmediateCall}
      />

      <GoodChildScannerModal
        open={showScannerModal}
        childName={hasCustomName ? note.childName : ""}
        praise={note.praise}
        mission={note.mission}
        stampsCount={habitStamps.length}
        onClose={() => setShowScannerModal(false)}
      />

      <WishlistCardModal
        open={showWishlistModal}
        profileId={activeProfileId}
        childName={hasCustomName ? note.childName : "우리 아이"}
        childAge={note.childAge}
        mission={note.mission}
        initialGifts={note.giftHint ? [note.giftHint] : []}
        onClose={() => setShowWishlistModal(false)}
      />

      <LivingRoomSantaModal
        open={showLivingRoomModal}
        childName={hasCustomName ? note.childName : "우리 아이"}
        unlocked={commerceStatus.hasPremiumContent}
        passLoaded={commerceStatus.loaded}
        onUnlockClick={() => router.push("/store?pick=prod_time_10m")}
        onClose={() => setShowLivingRoomModal(false)}
      />

      <SantaHabitTimerModal
        open={showTimerModal}
        childName={hasCustomName ? note.childName : "우리 아이"}
        stamps={habitStamps}
        unlocked={commerceStatus.hasPaidPass}
        passLoaded={commerceStatus.loaded}
        onUnlockClick={() => router.push("/store?pick=prod_time_5m")}
        onAwardStamp={toggleHabitStamp}
        onClose={() => setShowTimerModal(false)}
      />
    </div>
  );
}
