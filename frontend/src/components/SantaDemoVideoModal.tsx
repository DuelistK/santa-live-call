"use client";
// 홈·스토어 공통 "실제 산타 영상통화 20초 리얼 시연(6세 서연)" 모달 플레이어

import React, { useEffect, useRef, useState } from "react";
import { X, Play, Pause, RotateCcw, Volume2, VolumeX, Sparkles } from "lucide-react";

interface SantaDemoVideoModalProps {
  open: boolean;
  onClose: () => void;
  ctaLabel?: string;
  onCtaClick?: () => void;
}

export function SantaDemoVideoModal({
  open,
  onClose,
  ctaLabel = "우리 아이 수첩 적고 시작하기",
  onCtaClick,
}: SantaDemoVideoModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEnded(false);
    setMuted(false);
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = 0;
    v.muted = false;
    v.play()
      .then(() => setPlaying(true))
      .catch(() => {
        // 모바일 자동재생 정책 시 음소거 폴백 없이 사용자가 재생 버튼을 누르도록 대기
        setPlaying(false);
      });

    return () => {
      v.pause();
    };
  }, [open]);

  if (!open) return null;

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) {
      if (v.ended) {
        v.currentTime = 0;
        setEnded(false);
      }
      v.play()
        .then(() => setPlaying(true))
        .catch(() => {});
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  };

  const handleReplay = () => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = 0;
    setEnded(false);
    v.play()
      .then(() => setPlaying(true))
      .catch(() => {});
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-[#040812]/90 backdrop-blur-md p-3 select-none"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[392px] h-[min(85dvh,680px)] rounded-[28px] overflow-hidden bg-[#080E1C] border border-[#DFBC68]/45 shadow-[0_28px_80px_rgba(0,0,0,0.88)] flex flex-col justify-between"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 실제 통화 시연 영상 (9:16 세로형) */}
        <video
          ref={videoRef}
          src="/videos/santa-demo-seoyeon.mp4"
          poster="/images/santa-demo-seoyeon-poster.jpg"
          playsInline
          preload="metadata"
          onClick={togglePlay}
          onPlay={() => {
            setPlaying(true);
            setEnded(false);
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setEnded(true);
          }}
          className="absolute inset-0 w-full h-full object-cover cursor-pointer"
        />

        {/* 상단/하단 가독성 그라데이션 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-[#060B18]/85 via-[#060B18]/35 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#060B18]/95 via-[#060B18]/60 to-transparent"
        />

        {/* 상단 배지 & 닫기 */}
        <header className="relative z-10 flex items-center justify-between gap-2 px-4 pt-4">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0A1120]/80 border border-[#DFBC68]/45 text-[11px] font-bold text-[#EDD18B]">
            <Sparkles className="w-3 h-3 text-[#DFBC68]" />
            <span>실제 통화 시연 · 서연(6세)</span>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label={muted ? "소리 켜기" : "음소거"}
              onClick={toggleMute}
              className="w-8 h-8 rounded-full bg-[#0A1120]/75 border border-white/15 flex items-center justify-center text-[#F7F2E7] cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-[#DFBC68]" />}
            </button>
            <button
              type="button"
              aria-label="닫기"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-[#0A1120]/75 border border-white/15 flex items-center justify-center text-[#F7F2E7] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* 일시정지 상태 중앙 재생 버튼 */}
        {!playing && (
          <div className="relative z-10 flex items-center justify-center">
            <button
              type="button"
              onClick={togglePlay}
              aria-label="영상 재생"
              className="w-16 h-16 rounded-full bg-[#DFBC68]/92 hover:bg-[#e8ca7e] text-[#0A1120] flex items-center justify-center shadow-[0_12px_32px_rgba(0,0,0,0.6)] transition active:scale-95 cursor-pointer"
            >
              {ended ? (
                <RotateCcw className="w-7 h-7" />
              ) : (
                <Play className="w-7 h-7 fill-current ml-1" />
              )}
            </button>
          </div>
        )}

        {/* 하단 안내 & CTA */}
        <footer className="relative z-10 px-4 pb-4 space-y-2.5">
          <p className="text-[11px] text-[#E6DEC8] text-center leading-relaxed break-keep">
            비밀 수첩에 적은 아이 이름과 칭찬할 일을 산타가 직접 부르며 대화해요
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={ended ? handleReplay : togglePlay}
              className="h-11 px-4 rounded-full bg-white/[0.12] hover:bg-white/[0.18] border border-white/15 text-[#F7F2E7] text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              {playing ? (
                <>
                  <Pause className="w-3.5 h-3.5 text-[#DFBC68]" />
                  <span>멈춤</span>
                </>
              ) : ended ? (
                <>
                  <RotateCcw className="w-3.5 h-3.5 text-[#DFBC68]" />
                  <span>다시 보기</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 text-[#DFBC68] fill-current" />
                  <span>재생</span>
                </>
              )}
            </button>
            {onCtaClick && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onCtaClick();
                }}
                className="flex-1 h-11 rounded-full btn-velvet-crimson text-xs font-bold text-[#F7F2E7] cursor-pointer active:scale-[0.98]"
              >
                {ctaLabel}
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
