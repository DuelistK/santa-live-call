"use client";
// 산타 10초 맛보기 인사 및 육아 치트키 6종 영상 메시지 플레이어 모달
// (실제 통화와 동일한 산타 목소리 MP3 + 포즈 일치 멀티모션 루프 크로스페이드, 통화 시간 차감 0초)

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  X,
  Play,
  Pause,
  RotateCcw,
  Captions,
  Video,
  Lock,
  Sparkles,
  Volume2,
} from "lucide-react";
import type { SantaVoiceClip } from "@/lib/santaClips";
import { pickMatchedListeningCue, pickMatchedTalkingCue } from "@/lib/santaMotionPoseMap";

interface SantaClipPlayerModalProps {
  clip: SantaVoiceClip | null;
  locked: boolean;
  onClose: () => void;
  onUnlockClick: () => void;
  onStartLiveCall?: () => void;
}

export function SantaClipPlayerModal({
  clip,
  locked,
  onClose,
  onUnlockClick,
  onStartLiveCall,
}: SantaClipPlayerModalProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const listenVidRef = useRef<HTMLVideoElement | null>(null);
  const talkVidRef = useRef<HTMLVideoElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceAttachedRef = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isEnded, setIsEnded] = useState(false);
  const [isTalking, setIsTalking] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showCaption, setShowCaption] = useState(true);
  const [playBlocked, setPlayBlocked] = useState(false);

  const talkingRef = useRef(false);
  const cueIdxRef = useRef(0);

  const switchTalkingVisual = useCallback((nextTalking: boolean) => {
    if (talkingRef.current === nextTalking) return;
    talkingRef.current = nextTalking;
    const lVid = listenVidRef.current;
    const tVid = talkVidRef.current;

    const seekThenShow = (vid: HTMLVideoElement | null, targetSec: number, showTalk: boolean) => {
      const reveal = () => {
        if (talkingRef.current !== showTalk) return;
        vid?.play().catch(() => {});
        requestAnimationFrame(() => requestAnimationFrame(() => setIsTalking(showTalk)));
        if (!showTalk) {
          setTimeout(() => {
            if (!talkingRef.current) tVid?.pause();
          }, 420);
        } else {
          setTimeout(() => {
            if (talkingRef.current) lVid?.pause();
          }, 420);
        }
      };

      if (!vid || !Number.isFinite(vid.duration) || vid.duration <= targetSec + 0.5) {
        reveal();
        return;
      }
      if (Math.abs(vid.currentTime - targetSec) < 0.12) {
        reveal();
        return;
      }
      try {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          vid.removeEventListener("seeked", finish);
          reveal();
        };
        vid.addEventListener("seeked", finish, { once: true });
        vid.currentTime = targetSec;
        setTimeout(finish, 300);
      } catch {
        reveal();
      }
    };

    if (nextTalking) {
      const targetTalk = pickMatchedTalkingCue(
        "listening",
        lVid?.currentTime || 0,
        cueIdxRef.current++
      );
      seekThenShow(tVid, targetTalk, true);
    } else {
      const targetListen = pickMatchedListeningCue(tVid?.currentTime || 0);
      seekThenShow(lVid, targetListen, false);
    }
  }, []);

  const ensureAudioAnalyser = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || sourceAttachedRef.current || typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audio);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.45;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      sourceAttachedRef.current = true;
    } catch {
      // ignore if browser blocks MediaElementSource
    }
  }, []);

  const startPlayback = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    ensureAudioAnalyser();
    if (audioCtxRef.current?.state === "suspended") {
      audioCtxRef.current.resume().catch(() => {});
    }
    listenVidRef.current?.play().catch(() => {});
    try {
      if (audio.ended) {
        audio.currentTime = 0;
      }
      await audio.play();
      setIsPlaying(true);
      setIsEnded(false);
      setPlayBlocked(false);
    } catch {
      setPlayBlocked(true);
      setIsPlaying(false);
    }
  }, [ensureAudioAnalyser]);

  const togglePlayPause = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying && !audio.paused) {
      audio.pause();
      setIsPlaying(false);
      switchTalkingVisual(false);
    } else {
      if (isEnded) {
        audio.currentTime = 0;
        setProgress(0);
      }
      void startPlayback();
    }
  };

  const handleReplay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = 0;
    setProgress(0);
    setIsEnded(false);
    void startPlayback();
  };

  // 클립이 열리면 자동 재생 시도 (잠금 상태가 아닐 때)
  useEffect(() => {
    if (!clip || locked) return;
    cueIdxRef.current = clip.cueOffset;
    setShowCaption(clip.free);
    setProgress(0);
    setIsEnded(false);
    setPlayBlocked(false);
    talkingRef.current = false;
    setIsTalking(false);

    const timer = setTimeout(() => {
      void startPlayback();
    }, 80);

    return () => {
      clearTimeout(timer);
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
      }
      listenVidRef.current?.pause();
      talkVidRef.current?.pause();
      talkingRef.current = false;
      setIsTalking(false);
      setIsPlaying(false);
    };
  }, [clip, locked, startPlayback]);

  // 언마운트 시 AudioContext 정리
  useEffect(() => {
    return () => {
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      analyserRef.current = null;
      sourceAttachedRef.current = false;
    };
  }, []);

  // 실시간 오디오 에너지 감지 -> 산타 말하기/듣기 포즈 일치 전환 + 진행률 갱신
  useEffect(() => {
    if (!clip || locked) return;
    let smoothed = 0;
    let lastActiveAt = 0;
    const freqBuf = new Uint8Array(128);

    const interval = setInterval(() => {
      const audio = audioRef.current;
      if (!audio) return;

      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setProgress(Math.min(100, (audio.currentTime / audio.duration) * 100));
      }

      if (audio.paused || audio.ended) {
        switchTalkingVisual(false);
        return;
      }

      const analyser = analyserRef.current;
      const now = Date.now();
      if (analyser) {
        analyser.getByteFrequencyData(freqBuf);
        let sum = 0;
        for (let i = 0; i < freqBuf.length; i += 1) sum += freqBuf[i];
        const raw = sum / freqBuf.length;
        smoothed = smoothed * 0.4 + raw * 0.6;
        if (smoothed > 5.5) {
          lastActiveAt = now;
          switchTalkingVisual(true);
        } else if (now - lastActiveAt > 280) {
          switchTalkingVisual(false);
        }
      } else {
        // WebAudio 분석기 미지원 시 재생 중일 때 말하기 루프 표시
        switchTalkingVisual(true);
      }
    }, 60);

    return () => clearInterval(interval);
  }, [clip, locked, switchTalkingVisual]);

  if (!clip) return null;

  // 잠금 상태: 미구매 보호자에게 이용권 특전 안내 카드 표시
  if (locked) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#050912]/82 backdrop-blur-sm p-3 select-none"
        onClick={onClose}
      >
        <div
          className="w-full max-w-[392px] rounded-[26px] bg-gradient-to-b from-[#14223D] to-[#0D1628] border border-[#DFBC68]/40 p-5 space-y-4 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#DFBC68]/15 border border-[#DFBC68]/30 text-[10.5px] font-bold text-[#EDD18B]">
                <Lock className="w-3 h-3" />
                <span>30분 이상 이용권 전용 특전</span>
              </span>
              <h2 className="font-story text-lg font-bold text-[#F7F2E7]">
                {clip.title}
              </h2>
              <p className="text-xs text-[#C9C1B0]">{clip.situation}</p>
            </div>
            <button
              type="button"
              aria-label="닫기"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#C9C1B0] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="rounded-2xl bg-[#0A1120]/85 border border-[#F6E8C6]/10 p-3.5 space-y-2">
            <p className="text-[11px] font-semibold text-[#DFBC68]">
              산타할아버지가 이렇게 말해줘요
            </p>
            <p className="text-xs text-[#F7F2E7]/90 leading-relaxed break-keep">
              &ldquo;{clip.transcript}&rdquo;
            </p>
          </div>

          <p className="text-[11.5px] text-[#C9C1B0] leading-relaxed break-keep">
            <strong className="text-[#EDD18B]">30분 이상 통화 이용권</strong>을 구매하시면{" "}
            <strong className="text-[#EDD18B]">육아 치트키 산타 영상 메시지 6종</strong>을
            통화 시간 차감 없이 언제든 무제한 재생할 수 있어요.
          </p>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onUnlockClick();
              }}
              className="w-full h-11 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>30분 이용권 보고 6종 모두 열기</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-full h-10 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-[#C9C1B0] text-xs font-medium transition cursor-pointer"
            >
              닫기
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 잠금 해제 / 무료 맛보기: 실제 산타 영상통화 스타일 플레이어
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#040812]/90 backdrop-blur-md p-3 select-none"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[392px] h-[min(82dvh,660px)] rounded-[28px] overflow-hidden bg-[#0A0F1D] border border-[#DFBC68]/40 shadow-[0_28px_80px_rgba(0,0,0,0.85)] flex flex-col justify-between"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 숨겨진 산타 음성 오디오 엘리먼트 */}
        <audio
          ref={audioRef}
          src={clip.audioSrc}
          preload="auto"
          playsInline
          onEnded={() => {
            setIsPlaying(false);
            setIsEnded(true);
            setProgress(100);
            switchTalkingVisual(false);
          }}
        />

        {/* 2중 포즈 일치 산타 영상 스테이지 */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <video
            ref={listenVidRef}
            src="/videos/santa-listening.mp4"
            poster="/images/santa-live-stage.webp"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            className="absolute inset-0 z-0 w-full h-full object-cover opacity-100"
          />
          <video
            ref={talkVidRef}
            src="/videos/santa-talking-extended.mp4"
            poster="/images/santa-live-stage.webp"
            loop
            muted
            playsInline
            preload="auto"
            className={`absolute inset-0 z-[1] w-full h-full object-cover will-change-[opacity] transition-opacity duration-[360ms] ease-in-out ${
              isTalking ? "opacity-100" : "opacity-0"
            }`}
          />
          <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#0A0F1D]/85 to-transparent z-[2]" />
          <div className="absolute inset-x-0 bottom-0 h-60 bg-gradient-to-t from-[#0A0F1D]/95 via-[#0A0F1D]/70 to-transparent z-[2]" />
        </div>

        {/* 상단 바 */}
        <header className="relative z-10 flex items-center justify-between px-4 pt-4 gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0A1120]/75 backdrop-blur-md border border-white/12 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isPlaying ? "bg-emerald-400 animate-pulse" : "bg-[#DFBC68]"
              }`}
            />
            <span className="text-xs font-semibold text-[#F7F2E7] truncate">
              {clip.title}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-label="자막 켜기/끄기"
              onClick={() => setShowCaption((v) => !v)}
              className={`w-9 h-9 rounded-full flex items-center justify-center border transition cursor-pointer ${
                showCaption
                  ? "bg-[#DFBC68]/20 border-[#DFBC68]/50 text-[#EDD18B]"
                  : "bg-[#0A1120]/70 border-white/15 text-[#C9C1B0]"
              }`}
            >
              <Captions className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="닫기"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-[#0A1120]/70 hover:bg-[#0A1120]/90 border border-white/15 flex items-center justify-center text-[#F7F2E7] transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* 자동재생 차단 시 터치 유도 버튼 */}
        {playBlocked && (
          <div className="relative z-10 px-6 flex justify-center">
            <button
              type="button"
              onClick={() => void startPlayback()}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-[#DFBC68] text-[#0A1120] font-bold text-xs shadow-xl animate-pulse cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              <span>터치하여 산타할아버지 목소리 듣기</span>
            </button>
          </div>
        )}

        {/* 하단 자막 + 진행바 + 컨트롤 */}
        <footer className="relative z-10 px-4 pb-5 space-y-3">
          {showCaption && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-[#0A1120]/78 backdrop-blur-md border border-white/12">
              <p className="text-xs text-[#F7F2E7]/95 leading-relaxed break-keep text-center">
                &ldquo;{clip.transcript}&rdquo;
              </p>
            </div>
          )}

          {/* 진행 바 */}
          <div className="w-full h-1 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full bg-[#DFBC68] transition-all duration-100"
              style={{ width: `${progress}%` }}
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlayPause}
              className="flex-1 h-11 rounded-full bg-white/[0.12] hover:bg-white/[0.18] backdrop-blur-md border border-white/15 text-[#F7F2E7] font-semibold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5 text-[#DFBC68]" />
                  <span>잠시 멈춤</span>
                </>
              ) : isEnded ? (
                <>
                  <RotateCcw className="w-3.5 h-3.5 text-[#DFBC68]" />
                  <span>다시 듣기</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 text-[#DFBC68] fill-current" />
                  <span>재생하기</span>
                </>
              )}
            </button>

            {!isEnded && (
              <button
                type="button"
                onClick={handleReplay}
                aria-label="처음부터 다시 듣기"
                className="w-11 h-11 rounded-full bg-white/[0.1] hover:bg-white/[0.16] border border-white/15 text-[#F7F2E7] flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}

            {clip.free && onStartLiveCall && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStartLiveCall();
                }}
                className="flex-1 h-11 rounded-full btn-velvet-crimson text-[#F7F2E7] font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
              >
                <Video className="w-3.5 h-3.5 fill-current" />
                <span>실시간 통화하기</span>
              </button>
            )}
          </div>

          {!clip.free && (
            <p className="text-center text-[10.5px] text-[#C9C1B0]/85">
              30분 이상 이용권 전용 · 통화 시간 차감 없이 무제한 재생돼요
            </p>
          )}
        </footer>
      </div>
    </div>
  );
}
