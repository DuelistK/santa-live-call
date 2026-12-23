"use client";
// 하단 탭 4: 추억 (산타 통화 기록 · 비밀 리포트 · 하이라이트 영상 · 산타 편지 · 착한 어린이 임명장 발급)

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Images,
  Phone,
  Mail,
  Gift,
  Award,
  Star,
  ChevronRight,
  Download,
  Film,
  Share2,
  Lock,
  Crown,
  Sparkles,
  Camera,
} from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { BottomTabNav } from "@/components/BottomTabNav";
import { WishlistCardModal } from "@/components/WishlistCardModal";
import { LivingRoomSantaModal } from "@/components/LivingRoomSantaModal";
import { useSantaSession } from "@/context/SantaSessionContext";
import { SantaLetterRecord } from "@/types/commerce";
import { generateGoodChildCertificateBlob } from "@/utils/certificateGenerator";
import { shareHighlightVideo } from "@/utils/shareHighlightVideo";

export default function MemoriesPage() {
  const router = useRouter();
  const {
    note,
    activeProfileId,
    callHistory,
    setReport,
    habitStamps,
    recordedVideoUrl,
    recordedVideoExt,
    recordedVideoProfileId,
    commerceStatus,
  } = useSantaSession();
  const showRecordedVideo =
    Boolean(recordedVideoUrl) &&
    (!recordedVideoProfileId || recordedVideoProfileId === activeProfileId);

  const [letters, setLetters] = useState<SantaLetterRecord[]>([]);
  const hasPaidPass = commerceStatus.hasPaidPass;
  const passLoaded = commerceStatus.loaded;
  const [certBusy, setCertBusy] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [certPreviewUrl, setCertPreviewUrl] = useState<string | null>(null);
  const [showWishlistModal, setShowWishlistModal] = useState(false);
  const [showLivingRoomModal, setShowLivingRoomModal] = useState(false);

  const childName =
    note.childName && note.childName !== "우리 아이" ? note.childName : "우리 아이";

  useEffect(() => {
    let active = true;
    fetch(`/api/letters?childProfileId=${encodeURIComponent(activeProfileId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.letters)) setLetters(data.letters);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeProfileId]);

  const allGifts = Array.from(
    new Set(
      callHistory
        .flatMap((r) => r.detectedGifts || [])
        .filter((g) => g && g !== "크리스마스 깜짝 선물")
    )
  );

  const handleGenerateCertificate = async () => {
    if (!hasPaidPass || certBusy) return;
    setCertBusy(true);
    try {
      const latest = callHistory[callHistory.length - 1];
      const { dataUrl } = await generateGoodChildCertificateBlob({
        childName,
        praise: note.praise,
        missionPromise:
          (latest?.promiseStatus === "committed" && latest.missionPromise) || note.mission,
        santaComment:
          latest?.santaComment ||
          `호호호! 올해 정말 착하고 씩씩하게 자란 ${childName} 어린이를 북극 공식 착한 어린이로 임명한단다!`,
      });
      setCertPreviewUrl(dataUrl);
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `santa-certificate-${childName}.png`;
      a.click();
    } catch {
      // ignore canvas error
    } finally {
      setCertBusy(false);
    }
  };

  return (
    <div className="relative flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] overflow-hidden select-none">
      <NorthPoleBackdrop intensity="normal" />

      <div className="relative z-10 flex-1 overflow-y-auto px-5 pt-6 pb-6 space-y-5">
        <header className="space-y-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#DFBC68]">
            <Images className="w-3.5 h-3.5" />
            <span>NORTH POLE MEMORIES</span>
          </span>
          <h1 className="font-story text-2xl font-bold text-[#F7F2E7]">
            {childName}의 크리스마스 추억
          </h1>
          <p className="text-xs text-[#C9C1B0]">
            산타할아버지와 나눈 영상통화 기록, 편지, 착한 어린이 임명장을 한곳에서 모아 보세요.
          </p>
        </header>

        {/* 요약 통계 3종 */}
        <section className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-[#121C30]/90 border border-[#F6E8C6]/10 p-3">
            <Phone className="w-4 h-4 text-[#DFBC68] mx-auto mb-1" />
            <div className="text-base font-bold text-[#F7F2E7] tabular-nums">
              {callHistory.length}회
            </div>
            <div className="text-[10px] text-[#C9C1B0]">산타 통화</div>
          </div>
          <div className="rounded-2xl bg-[#121C30]/90 border border-[#F6E8C6]/10 p-3">
            <Mail className="w-4 h-4 text-[#DFBC68] mx-auto mb-1" />
            <div className="text-base font-bold text-[#F7F2E7] tabular-nums">
              {letters.length}통
            </div>
            <div className="text-[10px] text-[#C9C1B0]">주고받은 편지</div>
          </div>
          <div className="rounded-2xl bg-[#121C30]/90 border border-[#F6E8C6]/10 p-3">
            <Star className="w-4 h-4 text-[#DFBC68] fill-[#DFBC68] mx-auto mb-1" />
            <div className="text-base font-bold text-[#F7F2E7] tabular-nums">
              {habitStamps.length}/5
            </div>
            <div className="text-[10px] text-[#C9C1B0]">칭찬 별 도장</div>
          </div>
        </section>

        {/* 북극 공식 크리스마스 소원장 (무료 · 가족방 바이럴 공유 카드) */}
        <section className="rounded-[20px] bg-[#121C30]/92 border border-[#DFBC68]/25 p-4 flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#EDD18B]">
              <Gift className="w-3.5 h-3.5 text-[#DFBC68]" />
              <span>북극 공식 크리스마스 소원장</span>
            </span>
            <p className="text-xs text-[#C9C1B0] leading-snug break-keep">
              {childName}의 선물 1~3순위 카드를 만들어 가족방에 공유해 보세요.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowWishlistModal(true)}
            className="px-3.5 py-2 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] text-[11px] font-bold shrink-0 inline-flex items-center gap-1 transition cursor-pointer active:scale-95"
          >
            <Sparkles className="w-3 h-3" />
            <span>만들기</span>
          </button>
        </section>

        {/* 우리 집 거실 산타 인증샷 합성 (미리보기 무료 · 10분권 이상 워터마크 없는 고화질 저장) */}
        <section className="rounded-[20px] bg-[#121C30]/92 border border-[#DFBC68]/25 p-4 flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#EDD18B]">
                <Camera className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>우리 집 거실 산타 인증샷</span>
              </span>
              <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#DFBC68]/18 border border-[#DFBC68]/45 text-[9px] font-bold text-[#EDD18B]">
                <Crown className="w-2.5 h-2.5" />
                <span>10분권~ 특전</span>
              </span>
            </div>
            <p className="text-xs text-[#C9C1B0] leading-snug break-keep">
              거실 사진에 산타와 눈 발자국·CCTV 스탬프를 무료 미리보기하고 고화질 저장해요.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowLivingRoomModal(true)}
            className="px-3.5 py-2 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] text-[11px] font-bold shrink-0 inline-flex items-center gap-1 transition cursor-pointer active:scale-95"
          >
            <Camera className="w-3 h-3" />
            <span>{commerceStatus.hasPremiumContent ? "합성하기" : "미리보기"}</span>
          </button>
        </section>

        {/* 착한 어린이 공식 임명장 발급 (5분권 포함 모든 이용권 구매자 특전) */}
        <section className="rounded-[20px] bg-gradient-to-r from-[#182644] to-[#121C30] border border-[#DFBC68]/35 p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#EDD18B]">
                  <Award className="w-4 h-4 text-[#DFBC68]" />
                  <span>북극 공식 착한 어린이 임명장</span>
                </span>
                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#DFBC68]/18 border border-[#DFBC68]/45 text-[9px] font-bold text-[#EDD18B]">
                  <Crown className="w-2.5 h-2.5" />
                  <span>이용권 특전</span>
                </span>
              </div>
              <p className="text-xs text-[#C9C1B0] leading-relaxed">
                {childName}의 칭찬과 약속이 담긴 고해상도 크리스마스 증서 이미지를 저장할 수 있어요.
              </p>
            </div>
          </div>

          {!passLoaded ? (
            <div className="h-10 rounded-full bg-white/[0.06] animate-pulse" />
          ) : hasPaidPass ? (
            <>
              <button
                type="button"
                disabled={certBusy}
                onClick={handleGenerateCertificate}
                className="w-full h-10 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{certBusy ? "임명장 만드는 중..." : "착한 어린이 임명장 저장하기"}</span>
              </button>
              {certPreviewUrl && (
                <img
                  src={certPreviewUrl}
                  alt="착한 어린이 임명장 미리보기"
                  className="w-40 mx-auto rounded-xl border border-[#DFBC68]/40 shadow-lg"
                />
              )}
            </>
          ) : (
            <div className="space-y-3">
              {/* 잠금 미리보기 티저 카드 */}
              <div className="relative rounded-2xl overflow-hidden border border-[#DFBC68]/30 bg-gradient-to-b from-[#FAF3DF] to-[#EFE0B9] px-4 py-4 text-center">
                <div className="blur-[2.5px] opacity-80 select-none pointer-events-none space-y-1.5 text-[#3A2714]">
                  <p className="text-[9px] tracking-[0.2em] font-bold text-[#8A611E]">
                    NORTH POLE OFFICIAL CERTIFICATE
                  </p>
                  <p className="font-story text-base font-bold">착한 어린이 임명장</p>
                  <p className="text-xs font-bold text-[#9E1B20]">{childName} 어린이</p>
                  <p className="text-[10px] leading-relaxed opacity-80">
                    올 한 해 착하고 씩씩하게 자란 마음을 칭찬하며 북극 공식 착한 어린이로 임명합니다.
                  </p>
                </div>
                <div className="absolute inset-0 bg-[#0A1120]/55 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1.5 px-3">
                  <span className="w-8 h-8 rounded-full bg-[#DFBC68]/20 border border-[#DFBC68]/60 flex items-center justify-center">
                    <Lock className="w-4 h-4 text-[#EDD18B]" />
                  </span>
                  <span className="text-[11px] font-bold text-[#F7F2E7]">
                    이용권 구매 시 바로 저장할 수 있어요
                  </span>
                </div>
              </div>
              <Link
                href="/store"
                className="w-full h-10 rounded-full btn-velvet-crimson text-xs font-bold text-[#F7F2E7] flex items-center justify-center gap-1.5 transition"
              >
                <Crown className="w-3.5 h-3.5 text-[#EDD18B]" />
                <span>이용권 보러 가기</span>
              </Link>
            </div>
          )}
        </section>

        {/* 방금 녹화된 하이라이트 영상이 있는 경우 (현재 선택된 아이의 영상만 표시) */}
        {showRecordedVideo && recordedVideoUrl && (
          <section className="rounded-[20px] bg-[#121C30]/95 border border-[#DFBC68]/30 p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5 text-[#EDD18B]">
                <Film className="w-4 h-4 text-[#DFBC68]" />
                <span>최근 통화 하이라이트 영상</span>
              </span>
              <span className="inline-flex items-center gap-3 shrink-0 whitespace-nowrap">
                <a
                  href={recordedVideoUrl}
                  download={`santa-highlight-${childName}.${recordedVideoExt || "webm"}`}
                  className="inline-flex items-center gap-1 text-[11px] text-[#DFBC68]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>저장</span>
                </a>
                <button
                  type="button"
                  disabled={shareBusy}
                  onClick={async () => {
                    if (shareBusy) return;
                    setShareBusy(true);
                    try {
                      await shareHighlightVideo({
                        videoUrl: recordedVideoUrl,
                        filename: `santa-highlight-${childName}.${recordedVideoExt || "webm"}`,
                        childName,
                      });
                    } finally {
                      setShareBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-[#DFBC68] cursor-pointer disabled:opacity-50"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{shareBusy ? "공유 중" : "공유"}</span>
                </button>
              </span>
            </div>
            <video
              src={recordedVideoUrl}
              controls
              playsInline
              className="w-full max-h-56 rounded-xl bg-[#0A1120] object-contain"
            />
          </section>
        )}

        {/* 수집된 희망 선물 위시리스트 */}
        {allGifts.length > 0 && (
          <section className="rounded-[20px] bg-[#121C30]/90 border border-[#F6E8C6]/10 p-4 space-y-2.5">
            <h2 className="text-xs font-bold text-[#F7F2E7] flex items-center gap-1.5">
              <Gift className="w-4 h-4 text-[#DFBC68]" />
              <span>통화에서 발견한 소원 선물</span>
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {allGifts.map((gift) => (
                <span
                  key={gift}
                  className="px-3 py-1 rounded-full bg-[#0A1120] border border-[#DFBC68]/40 text-xs font-semibold text-[#EDD18B]"
                >
                  {gift}
                </span>
              ))}
            </div>
          </section>
        )}

        {/* 통화 기록 리포트 목록 */}
        <section className="space-y-2.5">
          <h2 className="text-xs font-bold text-[#EDD18B]">
            산타 통화 비밀 리포트 ({callHistory.length}건)
          </h2>

          {callHistory.length === 0 ? (
            <div className="rounded-2xl bg-[#121C30]/75 border border-white/10 p-5 text-center space-y-3">
              <p className="text-xs text-[#C9C1B0]">
                아직 저장된 통화 기록이 없어요. 홈에서 산타할아버지와 첫 영상통화를 시작해 보세요!
              </p>
              <button
                type="button"
                onClick={() => router.push("/call")}
                className="px-5 py-2.5 rounded-full btn-velvet-crimson text-xs font-bold text-[#F7F2E7] cursor-pointer"
              >
                산타와 영상통화하기
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {[...callHistory].reverse().map((rep, idx) => (
                <button
                  key={rep.id || idx}
                  type="button"
                  onClick={() => {
                    setReport(rep);
                    router.push("/report");
                  }}
                  className="w-full p-3.5 rounded-2xl bg-[#121C30]/90 hover:bg-[#192640] border border-[#F6E8C6]/10 text-left flex items-center justify-between gap-3 transition cursor-pointer"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#F7F2E7]">
                      <span>{rep.childName}와의 통화</span>
                      <span className="text-[10px] font-normal text-[#C9C1B0]">
                        {rep.createdAt ? rep.createdAt.slice(0, 10) : "오늘"} ·{" "}
                        {Math.floor(rep.callDurationSec / 60)}분 {rep.callDurationSec % 60}초
                      </span>
                    </div>
                    <p className="text-[11px] text-[#C9C1B0] truncate">
                      {rep.conversationSummary}
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#DFBC68] shrink-0" />
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      <WishlistCardModal
        open={showWishlistModal}
        profileId={activeProfileId}
        childName={childName}
        childAge={note.childAge}
        mission={note.mission}
        initialGifts={allGifts.length > 0 ? allGifts : note.giftHint ? [note.giftHint] : []}
        onClose={() => setShowWishlistModal(false)}
      />

      <LivingRoomSantaModal
        open={showLivingRoomModal}
        childName={childName}
        unlocked={commerceStatus.hasPremiumContent}
        passLoaded={passLoaded}
        onUnlockClick={() => router.push("/store?pick=prod_time_10m")}
        onClose={() => setShowLivingRoomModal(false)}
      />

      <BottomTabNav />
    </div>
  );
}
