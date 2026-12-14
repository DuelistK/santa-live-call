"use client";
// 통화 종료 후 산타의 편지 리포트, 하이라이트 녹화 영상 저장·공유 및 대화 기록 화면

import React, { useState } from "react";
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
} from "lucide-react";
import { useSantaSession } from "@/context/SantaSessionContext";
import { shareHighlightVideo } from "@/utils/shareHighlightVideo";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";

export default function ReportPage() {
  const router = useRouter();
  const {
    note,
    report,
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

  const childDisplayName =
    report.childName && report.childName !== "우리 아이"
      ? report.childName
      : note.childName && note.childName !== "우리 아이"
      ? note.childName
      : "우리 아이";

  const gifts =
    report.detectedGifts && report.detectedGifts.length > 0
      ? report.detectedGifts
      : [note.giftHint || "크리스마스 깜짝 선물"];

  const primaryGift = gifts[0];
  const naverShoppingUrl = `https://search.shopping.naver.com/search/all?query=${encodeURIComponent(
    primaryGift
  )}`;
  const coupangSearchUrl = `https://www.coupang.com/np/search?q=${encodeURIComponent(
    primaryGift
  )}`;

  const minutes = Math.floor(report.callDurationSec / 60);
  const seconds = report.callDurationSec % 60;
  const durationLabel =
    minutes > 0 ? `${minutes}분 ${seconds}초` : `${seconds}초`;

  const downloadFilename = `santa-call-${childDisplayName}-${new Date()
    .toISOString()
    .slice(0, 10)}.${recordedVideoExt || "webm"}`;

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
              src="/images/santa-portal-portrait.png?v=2"
              alt="산타할아버지"
              className="w-full h-full rounded-full object-cover"
            />
          </div>

          <h1 className="font-story text-[24px] font-bold tracking-[-0.02em] text-[#F7F2E7] leading-snug">
            <span className="text-[#EDD18B]">{childDisplayName}</span>와 산타의
            오늘 이야기
          </h1>

          <p className="font-story text-[13.5px] text-[#C9C1B0] leading-[1.7] max-w-[310px] mx-auto">
            &ldquo;{report.santaComment}&rdquo;
          </p>
        </section>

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
                <span>이야기 나눈 소원 선물</span>
              </span>
              <span className="text-xs font-semibold text-[#EDD18B]">
                {childDisplayName}
              </span>
            </div>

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

            <div className="flex items-center gap-3 pt-0.5 text-[11px] text-[#C9C1B0]">
              <a
                href={coupangSearchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-[#EDD18B] transition"
              >
                <span>쿠팡에서 찾아보기</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <span className="text-[#F6E8C6]/20">·</span>
              <a
                href={naverShoppingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-[#EDD18B] transition"
              >
                <span>네이버 쇼핑 검색</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          <div className="border-t border-[#F6E8C6]/10" />

          {/* 2. 산타와의 약속 */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-[#C9C1B0] flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#DFBC68]" />
              <span>산타와 약속한 습관</span>
            </span>
            <p className="text-[13px] text-[#F7F2E7]/95 leading-[1.6]">
              {report.missionPromise}
            </p>
          </div>

          <div className="border-t border-[#F6E8C6]/10" />

          {/* 3. 대화 요약 */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-[#C9C1B0] flex items-center gap-1.5">
              <MessageSquareText className="w-3.5 h-3.5 text-[#DFBC68]" />
              <span>오늘의 대화 요약</span>
            </span>
            <p className="text-[13px] text-[#F7F2E7]/85 leading-[1.6]">
              {report.conversationSummary}
            </p>
          </div>

          {/* 4. 대화 기록 토글 */}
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
