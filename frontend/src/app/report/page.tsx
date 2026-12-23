"use client";
// 통화 종료 후 산타의 AI 비밀 리포트, 하이라이트 녹화 영상 저장·공유 및 대화 기록 화면

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Phone,
  Gift,
  CheckCircle2,
  Clock,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  ArrowLeft,
  Download,
  Share2,
  Film,
  MessageSquareText,
  Sparkles,
  Quote,
  BookmarkCheck,
  BookmarkPlus,
} from "lucide-react";
import { useSantaSession } from "@/context/SantaSessionContext";
import { shareHighlightVideo } from "@/utils/shareHighlightVideo";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import type { GiftWishDetail, MissionPromiseStatus, SantaReportData } from "@/types/santa";

interface SummarizeResponse {
  enhanced?: boolean;
  summary?: {
    detectedGifts?: string[];
    giftDetails?: GiftWishDetail[];
    childMood?: string;
    childReactionTag?: string;
    promiseStatus?: MissionPromiseStatus;
    missionPromise?: string;
    conversationSummary?: string;
    santaComment?: string;
    highlightQuote?: string;
    nextCallHook?: string;
  };
}

function getConfidenceBadge(confidence: GiftWishDetail["confidence"]): {
  label: string;
  className: string;
} {
  if (confidence === "high") {
    return {
      label: "확신 높음",
      className: "bg-[#DFBC68]/20 text-[#F2DA9A] border border-[#DFBC68]/35",
    };
  }
  if (confidence === "medium") {
    return {
      label: "언급됨",
      className: "bg-[#17233B] text-[#C9C1B0] border border-[#F6E8C6]/15",
    };
  }
  return {
    label: "수첩 참고",
    className: "bg-[#17233B]/70 text-[#C9C1B0]/80 border border-[#F6E8C6]/10",
  };
}

function getPromiseStatusBadge(status?: MissionPromiseStatus): {
  label: string;
  className: string;
} | null {
  if (status === "committed") {
    return {
      label: "약속 완료",
      className: "bg-emerald-500/15 text-emerald-300 border border-emerald-400/30",
    };
  }
  if (status === "hesitant") {
    return {
      label: "조금 망설임",
      className: "bg-amber-500/15 text-amber-200 border border-amber-400/30",
    };
  }
  if (status === "not_discussed") {
    return {
      label: "다음에 다시 약속",
      className: "bg-[#0A1120] text-[#C9C1B0] border border-[#F6E8C6]/15",
    };
  }
  return null;
}

export default function ReportPage() {
  const router = useRouter();
  const {
    isHydrated,
    note,
    report,
    setReport,
    updateReportInHistory,
    saveNextCallMemo,
    activeProfileId,
    recordedVideoUrl,
    recordedVideoExt,
    recordedVideoProfileId,
  } = useSantaSession();

  const showRecordedVideo =
    Boolean(recordedVideoUrl) &&
    (!recordedVideoProfileId || recordedVideoProfileId === activeProfileId);
  const [showTranscript, setShowTranscript] = useState(false);
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [aiSummarizing, setAiSummarizing] = useState(false);
  const [memoSavedJustNow, setMemoSavedJustNow] = useState(false);

  const requestedReportIdsRef = useRef<Set<string>>(new Set());
  const latestReportRef = useRef<SantaReportData>(report);
  const latestNoteRef = useRef(note);
  const setReportRef = useRef(setReport);
  const updateHistoryRef = useRef(updateReportInHistory);

  useEffect(() => {
    latestReportRef.current = report;
  }, [report]);
  useEffect(() => {
    latestNoteRef.current = note;
  }, [note]);
  useEffect(() => {
    setReportRef.current = setReport;
  }, [setReport]);
  useEffect(() => {
    updateHistoryRef.current = updateReportInHistory;
  }, [updateReportInHistory]);

  // 통화 종료 직후 리포트 화면 진입 시 백그라운드에서 DeepSeek AI 요약 1회 요청 (실패 시 기존 규칙 기반 리포트 유지)
  useEffect(() => {
    if (!isHydrated) return;
    const current = latestReportRef.current;
    const reportId = current.id;
    if (!reportId || reportId === "report-default") return;
    if (current.aiEnhanced) return;
    if (!current.transcript || current.transcript.length < 2) return;
    if (requestedReportIdsRef.current.has(reportId)) return;

    requestedReportIdsRef.current.add(reportId);
    let cancelled = false;
    setAiSummarizing(true);

    const run = async () => {
      try {
        const currentNote = latestNoteRef.current;
        const res = await fetch("/api/report/summarize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            childName: current.childName || currentNote.childName,
            childAge: currentNote.childAge,
            praise: currentNote.praise,
            mission: currentNote.mission,
            giftHint: currentNote.giftHint,
            detectedGifts: current.detectedGifts,
            transcript: current.transcript.map((t) => ({
              speaker: t.speaker,
              text: t.text,
            })),
          }),
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as SummarizeResponse;
        if (cancelled || !data?.enhanced || !data.summary) return;

        const s = data.summary;
        const merged: SantaReportData = {
          ...latestReportRef.current,
          detectedGifts:
            s.detectedGifts && s.detectedGifts.length > 0
              ? s.detectedGifts
              : latestReportRef.current.detectedGifts,
          giftDetails: s.giftDetails,
          childMood: s.childMood,
          childReactionTag: s.childReactionTag,
          promiseStatus: s.promiseStatus,
          missionPromise: s.missionPromise || latestReportRef.current.missionPromise,
          conversationSummary:
            s.conversationSummary || latestReportRef.current.conversationSummary,
          santaComment: s.santaComment || latestReportRef.current.santaComment,
          highlightQuote: s.highlightQuote,
          nextCallHook: s.nextCallHook,
          aiEnhanced: true,
        };

        if (latestReportRef.current.id === reportId) {
          setReportRef.current(merged);
        }
        updateHistoryRef.current(merged);
      } catch {
        // 네트워크/타임아웃 시 기존 1차 리포트 그대로 유지
      } finally {
        if (!cancelled) {
          setAiSummarizing(false);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [isHydrated, report.id, report.aiEnhanced]);

  const childDisplayName =
    report.childName && report.childName !== "우리 아이"
      ? report.childName
      : note.childName && note.childName !== "우리 아이"
      ? note.childName
      : "우리 아이";

  const gifts = report.detectedGifts || [];
  const parentGiftHint =
    note.giftHint && note.giftHint !== "크리스마스 깜짝 선물" ? note.giftHint : "";

  const giftDetails =
    report.giftDetails && report.giftDetails.length > 0 ? report.giftDetails : null;

  // 모두 '수첩 참고'(low)면 아이가 직접 말한 선물이 아니다
  const childNamedGift = Boolean(giftDetails?.some((d) => d.confidence !== "low"));
  const primaryGift = gifts[0] || parentGiftHint;
  // AI 분석 전이나 실패 시에는 약속했다고 단정하지 않는다 (예전에 저장된 리포트도 같은 기준)
  const promiseText = report.aiEnhanced
    ? report.missionPromise
    : aiSummarizing
    ? "대화를 정리하고 있어요."
    : "대화에서 확인되지 않았어요. 아래 대화 기록에서 직접 볼 수 있어요.";
  const makeNaverUrl = (q: string) =>
    `https://search.shopping.naver.com/search/all?query=${encodeURIComponent(q)}`;
  const makeCoupangUrl = (q: string) =>
    `https://www.coupang.com/np/search?q=${encodeURIComponent(q)}`;

  const minutes = Math.floor(report.callDurationSec / 60);
  const seconds = report.callDurationSec % 60;
  const durationLabel =
    minutes > 0 ? `${minutes}분 ${seconds}초` : `${seconds}초`;

  const downloadFilename = `santa-call-${childDisplayName}-${new Date()
    .toISOString()
    .slice(0, 10)}.${recordedVideoExt || "webm"}`;

  const promiseBadge = getPromiseStatusBadge(report.promiseStatus);
  const isHookAlreadySaved =
    Boolean(report.nextCallHook) &&
    (memoSavedJustNow || note.nextCallMemo === report.nextCallHook);

  const handleApplyNextCallHook = () => {
    if (!report.nextCallHook) return;
    saveNextCallMemo(report.nextCallHook);
    setMemoSavedJustNow(true);
  };

  const handleShareVideo = async () => {
    if (!recordedVideoUrl || shareBusy) return;
    setShareBusy(true);
    try {
      const result = await shareHighlightVideo({
        videoUrl: recordedVideoUrl,
        filename: downloadFilename,
        childName: childDisplayName,
      });
      if (result === "downloaded") {
        setShareToast("영상 파일 다운로드를 시작했습니다.");
        setTimeout(() => setShareToast(null), 3000);
      }
    } finally {
      setShareBusy(false);
    }
  };

  return (
    <div className="relative flex-1 flex flex-col justify-between bg-[#0A1120] text-[#F7F2E7] px-6 pt-7 pb-8 overflow-y-auto select-none">
      <NorthPoleBackdrop intensity="normal" />

      {/* 상단 내비게이션 */}
      <header className="relative z-10 flex items-center justify-between">
        <button
          type="button"
          onClick={() => router.push("/")}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill text-xs font-medium text-[#F7F2E7]/85 hover:text-[#F7F2E7] transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#DFBC68]" />
          <span>홈으로</span>
        </button>

        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill text-xs tabular-nums text-[#C9C1B0]">
          <Clock className="w-3.5 h-3.5 text-[#DFBC68]" />
          <span>{durationLabel} 통화</span>
        </div>
      </header>

      {/* 본문: 북극에서 온 기념 리포트 편지 */}
      <main className="relative z-10 my-auto py-6 space-y-5">
        <section className="text-center space-y-3">
          <div className="mx-auto w-16 h-16 rounded-full p-[2px] bg-gradient-to-b from-[#F2DA9A] via-[#C69E45] to-[#77581A] shadow-[0_12px_28px_-8px_rgba(0,0,0,0.7)]">
            <img
              src="/images/santa-portal-portrait.webp?v=2"
              alt="산타할아버지"
              className="w-full h-full rounded-full object-cover"
            />
          </div>

          <h1 className="font-story text-[24px] font-bold tracking-[-0.02em] text-[#F7F2E7] leading-snug">
            <span className="text-[#EDD18B]">{childDisplayName}</span>와 산타의
            오늘 이야기
          </h1>

          {/* AI 감정·대화 반응 배지 */}
          {(report.childMood || report.childReactionTag) && (
            <div className="flex items-center justify-center gap-1.5 flex-wrap pt-0.5">
              {report.childMood && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#DFBC68]/15 border border-[#DFBC68]/35 text-[#F2DA9A]">
                  <Sparkles className="w-3 h-3" />
                  <span>{report.childMood}</span>
                </span>
              )}
              {report.childReactionTag && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#121C30] border border-[#F6E8C6]/15 text-[#C9C1B0]">
                  {report.childReactionTag}
                </span>
              )}
            </div>
          )}

          <p className="font-story text-[13.5px] text-[#C9C1B0] leading-[1.7] max-w-[310px] mx-auto">
            &ldquo;{report.santaComment}&rdquo;
          </p>
        </section>

        {/* AI 요약 진행 배너 (비블로킹, 응답 오면 자동 전환) */}
        {aiSummarizing && (
          <section className="rounded-2xl bg-[#121C30]/95 border border-[#DFBC68]/35 px-4 py-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#EDD18B]">
                <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                <span>산타가 오늘 대화를 정성스럽게 정리하고 있어요...</span>
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#F6E8C6]/10 overflow-hidden">
              <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-[#DFBC68]/40 via-[#F2DA9A] to-[#DFBC68]/40 animate-pulse" />
            </div>
          </section>
        )}

        {/* 자동 녹화 하이라이트 영상 카드 */}
        {showRecordedVideo && recordedVideoUrl && (
          <section className="rounded-[20px] bg-[#121C30]/95 border border-[#DFBC68]/30 p-4 space-y-3 shadow-[0_16px_36px_-12px_rgba(0,0,0,0.6)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F7F2E7] flex items-center gap-1.5">
                <Film className="w-4 h-4 text-[#DFBC68]" />
                <span>오늘의 통화 하이라이트</span>
              </span>
              <span className="text-[10px] font-medium text-[#F2DA9A]">
                화면을 닫기 전 저장해 주세요
              </span>
            </div>

            <div className="relative mx-auto h-72 aspect-[9/16] rounded-2xl overflow-hidden bg-[#0A1120] border border-[#F6E8C6]/10 flex items-center justify-center">
              <video
                src={recordedVideoUrl}
                controls
                playsInline
                className="w-full h-full object-contain bg-[#0A1120]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <a
                href={recordedVideoUrl}
                download={downloadFilename}
                className="h-10 rounded-xl bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] font-semibold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-95"
              >
                <Download className="w-3.5 h-3.5" />
                <span>영상 저장</span>
              </a>
              <button
                type="button"
                disabled={shareBusy}
                onClick={handleShareVideo}
                className="h-10 rounded-xl bg-[#0A1120] hover:bg-[#17233B] border border-[#F6E8C6]/15 text-[#F7F2E7] font-semibold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-95 disabled:opacity-50"
              >
                <Share2 className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>{shareBusy ? "공유 준비 중..." : "가족에게 공유"}</span>
              </button>
            </div>

            {shareToast && (
              <p className="text-xs text-center text-[#EDD18B]">{shareToast}</p>
            )}
          </section>
        )}

        {/* 부모님용 단일 정돈 요약 카드 */}
        <section className="rounded-[20px] bg-[#121C30]/95 border border-[#F6E8C6]/[0.09] p-5 space-y-4 shadow-[0_16px_36px_-12px_rgba(0,0,0,0.55)]">
          {/* 1. 소원 선물 */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#C9C1B0] flex items-center gap-1.5">
                <Gift className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>
                  {childNamedGift
                    ? "아이가 진짜 원한 선물"
                    : gifts.length > 0
                    ? "이야기 나눈 소원 선물"
                    : "소원 선물 · 대화에서 확인되지 않음"}
                </span>
              </span>
              <span className="text-[11px] font-semibold text-[#EDD18B]">
                {report.aiEnhanced ? "AI 대화 분석" : childDisplayName}
              </span>
            </div>

            {giftDetails ? (
              <div className="space-y-2">
                {giftDetails.map((item, idx) => {
                  const badge = getConfidenceBadge(item.confidence);
                  const isTop = idx === 0;
                  return (
                    <div
                      key={`${item.name}-${idx}`}
                      className={`rounded-xl p-3 space-y-1.5 ${
                        isTop
                          ? "bg-[#0A1120] border border-[#DFBC68]/40"
                          : "bg-[#0A1120]/70 border border-[#F6E8C6]/10"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#F7F2E7]">
                          {item.priority}순위 · {item.name}
                        </span>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>

                      {item.reason && (
                        <p className="text-[12px] text-[#C9C1B0] leading-[1.55]">
                          &ldquo;{item.reason}&rdquo;
                        </p>
                      )}

                      <div className="flex items-center gap-3 pt-0.5 text-[11px] text-[#EDD18B]/90">
                        <a
                          href={makeCoupangUrl(item.name)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 hover:text-[#F2DA9A] transition"
                        >
                          <span>쿠팡 찾아보기</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <span className="text-[#F6E8C6]/20">·</span>
                        <a
                          href={makeNaverUrl(item.name)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 hover:text-[#F2DA9A] transition"
                        >
                          <span>네이버 쇼핑</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                {gifts.length === 0 && (
                  <p className="text-[12.5px] text-[#C9C1B0] leading-[1.6]">
                    {aiSummarizing
                      ? "대화를 정리하고 있어요."
                      : parentGiftHint
                      ? `아이가 선물을 직접 말하지 않았어요. (수첩에 적어 주신 힌트: ${parentGiftHint})`
                      : "아이가 선물을 직접 말하지 않았어요."}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {gifts.map((gift, idx) => (
                    <span
                      key={`${gift}-${idx}`}
                      className="px-3.5 py-1.5 rounded-full bg-[#0A1120] border border-[#DFBC68]/40 text-xs font-semibold text-[#F7F2E7]"
                    >
                      {gift}
                    </span>
                  ))}
                </div>

                {primaryGift && (
                <div className="flex items-center gap-3 pt-0.5 text-[11px] text-[#C9C1B0]">
                  <a
                    href={makeCoupangUrl(primaryGift)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:text-[#EDD18B] transition"
                  >
                    <span>쿠팡에서 찾아보기</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <span className="text-[#F6E8C6]/20">·</span>
                  <a
                    href={makeNaverUrl(primaryGift)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:text-[#EDD18B] transition"
                  >
                    <span>네이버 쇼핑 검색</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                )}
              </>
            )}
          </div>

          <div className="border-t border-[#F6E8C6]/10" />

          {/* 2. 산타와의 약속 */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#C9C1B0] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>산타와 약속한 습관</span>
              </span>
              {promiseBadge && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${promiseBadge.className}`}
                >
                  {promiseBadge.label}
                </span>
              )}
            </div>
            <p className="text-[13px] text-[#F7F2E7]/95 leading-[1.6]">
              {promiseText}
            </p>
          </div>

          {/* 3. 오늘 가장 귀여웠던 한마디 */}
          {report.highlightQuote && (
            <>
              <div className="border-t border-[#F6E8C6]/10" />
              <div className="rounded-xl bg-[#0A1120]/90 border border-[#DFBC68]/25 p-3.5 space-y-1.5">
                <span className="text-[11px] font-semibold text-[#EDD18B] flex items-center gap-1.5">
                  <Quote className="w-3.5 h-3.5 text-[#DFBC68]" />
                  <span>오늘 가장 귀여웠던 한마디</span>
                </span>
                <p className="text-[13px] text-[#F7F2E7] leading-[1.6]">
                  &ldquo;{report.highlightQuote}&rdquo;
                </p>
              </div>
            </>
          )}

          <div className="border-t border-[#F6E8C6]/10" />

          {/* 4. 대화 요약 */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-[#C9C1B0] flex items-center gap-1.5">
              <MessageSquareText className="w-3.5 h-3.5 text-[#DFBC68]" />
              <span>오늘의 대화 요약</span>
            </span>
            <p className="text-[13px] text-[#F7F2E7]/85 leading-[1.6]">
              {report.conversationSummary}
            </p>
          </div>

          {/* 5. 다음 통화 이어가기 떡밥 */}
          {report.nextCallHook && (
            <>
              <div className="border-t border-[#F6E8C6]/10" />
              <div className="rounded-xl bg-[#1A2640]/75 border border-[#F6E8C6]/15 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F2DA9A] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#DFBC68]" />
                    <span>다음 통화 이어가기 떡밥</span>
                  </span>
                  {isHookAlreadySaved && (
                    <span className="text-[11px] font-semibold text-emerald-300">
                      수첩 반영됨 ✓
                    </span>
                  )}
                </div>
                <p className="text-[12.5px] text-[#C9C1B0] leading-[1.6]">
                  {report.nextCallHook}
                </p>
                <button
                  type="button"
                  disabled={isHookAlreadySaved}
                  onClick={handleApplyNextCallHook}
                  className="w-full h-9 rounded-lg bg-[#DFBC68]/15 hover:bg-[#DFBC68]/25 border border-[#DFBC68]/40 text-xs font-semibold text-[#F2DA9A] flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60 disabled:cursor-default"
                >
                  {isHookAlreadySaved ? (
                    <>
                      <BookmarkCheck className="w-3.5 h-3.5" />
                      <span>다음 통화 메모에 반영 완료</span>
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      <span>다음 통화 메모로 자동 저장하기</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}

          {/* 6. 대화 기록 토글 */}
          {report.transcript && report.transcript.length > 0 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowTranscript((v) => !v)}
                className="w-full flex items-center justify-between py-2.5 px-3.5 rounded-xl bg-[#0A1120]/80 hover:bg-[#0A1120] border border-[#F6E8C6]/10 text-xs font-medium text-[#C9C1B0] hover:text-[#F7F2E7] transition cursor-pointer"
              >
                <span>전체 대화 보기 ({report.transcript.length}건)</span>
                {showTranscript ? (
                  <ChevronUp className="w-4 h-4 text-[#DFBC68]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#DFBC68]" />
                )}
              </button>

              {showTranscript && (
                <div className="mt-2.5 space-y-2 max-h-48 overflow-y-auto pr-1">
                  {report.transcript.map((turn) => (
                    <div
                      key={turn.id}
                      className="p-3 rounded-xl bg-[#0A1120] border border-[#F6E8C6]/[0.07] text-xs leading-relaxed"
                    >
                      <span
                        className={`font-semibold mr-1.5 ${
                          turn.speaker === "santa"
                            ? "text-[#EDD18B]"
                            : "text-[#C9C1B0]"
                        }`}
                      >
                        {turn.speaker === "santa"
                          ? "산타할아버지:"
                          : `${childDisplayName}:`}
                      </span>
                      <span className="text-[#F7F2E7]/90">{turn.text}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </main>

      {/* 하단 액션 */}
      <footer className="relative z-10 flex flex-col items-center gap-2.5 pt-2">
        <button
          type="button"
          onClick={() => router.push("/call")}
          className="w-full h-14 rounded-full btn-velvet-crimson active:scale-[0.98] text-[#F7F2E7] font-semibold text-[15px] tracking-[-0.01em] flex items-center justify-center gap-2 transition cursor-pointer"
        >
          <Phone className="w-4 h-4 fill-current" />
          <span>산타에게 다시 전화하기</span>
        </button>

        <button
          type="button"
          onClick={() => router.push("/")}
          className="py-1.5 text-xs font-medium text-[#C9C1B0] hover:text-[#F7F2E7] transition cursor-pointer"
        >
          처음 화면으로 돌아가기
        </button>
      </footer>
    </div>
  );
}
