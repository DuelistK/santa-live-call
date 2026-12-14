"use client";
// 산타 다녀간 우리 집 거실 인증샷 브라우저 합성 모달
// 사진은 외부 서버로 전송되지 않고 기기 내 HTML5 Canvas에서만 합성됨 (런타임 원가 0원)

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  X,
  Camera,
  Download,
  Share2,
  FlipHorizontal2,
  Sparkles,
  Video,
  ShieldCheck,
  Move,
  Sun,
  RefreshCw,
  Crown,
  Lock,
} from "lucide-react";
import {
  SANTA_VISIT_PRESETS,
  SantaVisitPresetId,
  LivingRoomCompositeOptions,
  loadImageCached,
  loadImageFromFile,
  renderLivingRoomComposite,
  exportLivingRoomCompositePng,
} from "@/utils/livingRoomComposer";

interface LivingRoomSantaModalProps {
  open: boolean;
  childName: string;
  unlocked: boolean;
  passLoaded?: boolean;
  onUnlockClick: () => void;
  onClose: () => void;
}

// 모바일 공유 시트 중복 호출 방지 잠금
let photoShareInFlight = false;

export function LivingRoomSantaModal({
  open,
  childName,
  unlocked,
  passLoaded = true,
  onUnlockClick,
  onClose,
}: LivingRoomSantaModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startXRatio: number;
    startYRatio: number;
  } | null>(null);

  const [roomImg, setRoomImg] = useState<HTMLImageElement | null>(null);
  const [santaImg, setSantaImg] = useState<HTMLImageElement | null>(null);
  const [presetId, setPresetId] = useState<SantaVisitPresetId>("tiptoe");
  const [xRatio, setXRatio] = useState(0.54);
  const [yRatio, setYRatio] = useState(0.9);
  const [scale, setScale] = useState(0.62);
  const [flipX, setFlipX] = useState(false);
  const [brightness, setBrightness] = useState(0.86);
  const [warmNightTone, setWarmNightTone] = useState(0.35);
  const [showFootprints, setShowFootprints] = useState(true);
  const [showCctvStamp, setShowCctvStamp] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const displayName =
    childName && childName !== "우리 아이" ? childName : "우리 아이";

  // 선택한 산타 투명 에셋 로드 (브라우저 캐시 활용)
  useEffect(() => {
    if (!open) return;
    let active = true;
    const preset =
      SANTA_VISIT_PRESETS.find((p) => p.id === presetId) || SANTA_VISIT_PRESETS[0];
    loadImageCached(preset.src)
      .then((img) => {
        if (active) setSantaImg(img);
      })
      .catch(() => {
        if (active) setStatusMsg("산타 이미지를 불러오지 못했어요. 다시 시도해 주세요.");
      });
    return () => {
      active = false;
    };
  }, [open, presetId]);

  const buildOptions = useCallback(
    (includeWatermark: boolean): LivingRoomCompositeOptions => ({
      presetId,
      xRatio,
      yRatio,
      scale,
      flipX,
      brightness,
      warmNightTone,
      showFootprints,
      showCctvStamp,
      childName: displayName,
      previewWatermark: includeWatermark,
    }),
    [
      presetId,
      xRatio,
      yRatio,
      scale,
      flipX,
      brightness,
      warmNightTone,
      showFootprints,
      showCctvStamp,
      displayName,
    ]
  );

  // 옵션이나 사진 변경 시 실시간 Canvas 미리보기 렌더링
  useEffect(() => {
    if (!open || !roomImg || !santaImg || !previewCanvasRef.current) return;
    const showWatermark = passLoaded && !unlocked;
    renderLivingRoomComposite(
      previewCanvasRef.current,
      roomImg,
      santaImg,
      buildOptions(showWatermark),
      960
    );
  }, [open, roomImg, santaImg, buildOptions, passLoaded, unlocked]);

  if (!open) return null;

  const handleSelectPreset = (nextId: SantaVisitPresetId) => {
    const preset = SANTA_VISIT_PRESETS.find((p) => p.id === nextId);
    setPresetId(nextId);
    if (preset) {
      setScale(preset.defaultScale);
    }
    setStatusMsg(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setStatusMsg(null);
    try {
      const img = await loadImageFromFile(file);
      const preset =
        SANTA_VISIT_PRESETS.find((p) => p.id === presetId) || SANTA_VISIT_PRESETS[0];
      setRoomImg(img);
      setXRatio(preset.defaultX);
      setYRatio(preset.defaultY);
      setScale(preset.defaultScale);
    } catch {
      setStatusMsg("사진을 열지 못했어요. JPG 또는 PNG 사진을 선택해 주세요.");
    }
  };

  // 캔버스 위에서 산타를 손가락/마우스로 직접 드래그해 위치 조정
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!previewCanvasRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startXRatio: xRatio,
      startYRatio: yRatio,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    const canvas = previewCanvasRef.current;
    if (!drag || !drag.active || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = (e.clientX - drag.startClientX) / rect.width;
    const dy = (e.clientY - drag.startClientY) / rect.height;
    setXRatio(Math.max(0.08, Math.min(0.92, drag.startXRatio + dx)));
    setYRatio(Math.max(0.32, Math.min(0.98, drag.startYRatio + dy)));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragStateRef.current?.pointerId === e.pointerId) {
      dragStateRef.current = null;
    }
  };

  const handleSavePng = async () => {
    if (!roomImg || !santaImg || busy) return;
    if (!unlocked) {
      onClose();
      onUnlockClick();
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      const { dataUrl } = await exportLivingRoomCompositePng(
        roomImg,
        santaImg,
        buildOptions(false)
      );
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `santaring-livingroom-${displayName}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setStatusMsg("거실 산타 인증샷을 고화질로 저장했어요!");
    } catch {
      setStatusMsg("이미지 저장 중 오류가 생겼어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  const handleSharePng = async () => {
    if (!roomImg || !santaImg || busy || photoShareInFlight) return;
    if (!unlocked) {
      onClose();
      onUnlockClick();
      return;
    }
    photoShareInFlight = true;
    setBusy(true);
    setStatusMsg(null);
    let nativeShareInvoked = false;
    try {
      const { blob, dataUrl } = await exportLivingRoomCompositePng(
        roomImg,
        santaImg,
        buildOptions(false)
      );
      const fileName = `santaring-livingroom-${displayName}.png`;
      const file = new File([blob], fileName, { type: "image/png" });

      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] })
      ) {
        nativeShareInvoked = true;
        await navigator.share({
          files: [file],
          title: `${displayName}네 거실에 다녀간 산타 인증샷`,
          text: `간밤에 산타할아버지가 ${displayName}네 거실에 선물을 놓고 가셨어요!`,
        });
        setStatusMsg("공유를 완료했어요!");
        return;
      }

      // 데스크톱 등 공유 시트 미지원 브라우저는 바로 다운로드
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setStatusMsg("기기에 이미지를 저장했어요! 가족방에 올려보세요.");
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (name !== "AbortError" && !nativeShareInvoked) {
        setStatusMsg("공유에 실패했어요. 저장 버튼으로 내려받아 보세요.");
      }
    } finally {
      setBusy(false);
      setTimeout(() => {
        photoShareInFlight = false;
      }, 350);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 backdrop-blur-md p-3.5 select-none"
      role="dialog"
      aria-modal="true"
      aria-label="우리 집 거실 산타 인증샷 합성"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      <div className="relative w-full max-w-[400px] max-h-[93dvh] overflow-y-auto rounded-[28px] bg-gradient-to-b from-[#16233E] via-[#101A2F] to-[#0A1120] border border-[#DFBC68]/40 shadow-[0_24px_70px_rgba(0,0,0,0.68)] p-4 sm:p-5 text-[#F7F2E7] space-y-3.5">
        {/* 헤더 */}
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold text-[#DFBC68] tracking-wide">
                <Camera className="w-3.5 h-3.5" />
                <span>SANTA CAUGHT AT HOME</span>
              </span>
              {passLoaded && (
                <span
                  className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[9px] font-bold border ${
                    unlocked
                      ? "bg-emerald-500/15 border-emerald-400/35 text-emerald-300"
                      : "bg-[#DFBC68]/18 border-[#DFBC68]/45 text-[#EDD18B]"
                  }`}
                >
                  <Crown className="w-2.5 h-2.5" />
                  <span>{unlocked ? "고화질 무제한 열림" : "미리보기 무료 · 10분권~ 저장"}</span>
                </span>
              )}
            </div>
            <h2 className="font-story text-lg font-bold text-[#F7F2E7] leading-snug">
              우리 집 거실 산타 인증샷
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-[#C9C1B0] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 사진 미선택 상태 */}
        {!roomImg ? (
          <div className="space-y-3.5">
            <p className="text-xs text-[#C9C1B0] leading-relaxed break-keep">
              우리 집 거실이나 크리스마스 트리 사진을 고르면, 간밤에 산타할아버지가 다녀간 듯한
              리얼 인증샷을 바로 만들어 드려요.
            </p>

            {/* 3종 실사 산타 에셋 미리보기 */}
            <div className="grid grid-cols-3 gap-2">
              {SANTA_VISIT_PRESETS.map((p) => {
                const active = presetId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPreset(p.id)}
                    className={`rounded-2xl p-2 border text-center space-y-1.5 transition cursor-pointer ${
                      active
                        ? "bg-[#DFBC68]/15 border-[#DFBC68]/60"
                        : "bg-[#0A1120]/80 border-white/10 hover:border-[#DFBC68]/35"
                    }`}
                  >
                    <div className="h-24 flex items-center justify-center rounded-xl bg-gradient-to-b from-[#1a2846] to-[#0a1120] p-1.5 overflow-hidden">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={p.src}
                        alt={p.label}
                        className="max-h-full max-w-full object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.65)]"
                      />
                    </div>
                    <p className="text-[10.5px] font-bold text-[#F7F2E7] leading-tight">
                      {p.shortLabel}
                    </p>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full h-12 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] text-sm font-bold flex items-center justify-center gap-2 shadow-[0_10px_24px_rgba(223,188,104,0.28)] transition cursor-pointer active:scale-[0.98]"
            >
              <Camera className="w-4 h-4" />
              <span>거실 사진 고르기 / 촬영하기</span>
            </button>

            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/25 px-3 py-2.5 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
              <p className="text-[11px] text-emerald-100/90 leading-snug break-keep">
                <strong className="font-semibold text-emerald-200">개인정보 안심 합성:</strong>{" "}
                집 사진은 외부 서버로 전송되지 않고 내 휴대폰 화면 안에서만 즉시 합성돼요.
              </p>
            </div>
          </div>
        ) : (
          /* 사진 선택 후 인터랙티브 합성 편집기 */
          <div className="space-y-3">
            {/* 라이브 드래그 캔버스 */}
            <div className="relative rounded-2xl overflow-hidden bg-[#060B16] border border-[#DFBC68]/35 shadow-inner flex items-center justify-center">
              <canvas
                ref={previewCanvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="w-full max-h-[42dvh] object-contain touch-none cursor-grab active:cursor-grabbing"
              />
              <div className="pointer-events-none absolute top-2 left-2 px-2.5 py-1 rounded-full bg-[#0A1120]/75 backdrop-blur-sm border border-white/15 text-[10px] text-[#F7F2E7] inline-flex items-center gap-1">
                <Move className="w-3 h-3 text-[#DFBC68]" />
                <span>산타를 끌어 위치 조정</span>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="absolute top-2 right-2 px-2.5 py-1 rounded-full bg-[#0A1120]/80 hover:bg-[#16233E] border border-white/15 text-[10px] font-semibold text-[#EDD18B] inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-2.5 h-2.5" />
                <span>사진 변경</span>
              </button>
            </div>

            {/* 포즈 선택 3종 */}
            <div className="grid grid-cols-3 gap-1.5">
              {SANTA_VISIT_PRESETS.map((p) => {
                const active = presetId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPreset(p.id)}
                    className={`py-2 px-2 rounded-xl border text-[11px] font-bold transition cursor-pointer ${
                      active
                        ? "bg-[#DFBC68] text-[#0A1120] border-[#DFBC68]"
                        : "bg-[#0A1120]/80 text-[#C9C1B0] border-white/10 hover:text-[#F7F2E7]"
                    }`}
                  >
                    {p.shortLabel}
                  </button>
                );
              })}
            </div>

            {/* 크기 + 밝기 + 따뜻한 조명 슬라이더 */}
            <div className="rounded-2xl bg-[#0A1120]/80 border border-white/10 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-[#C9C1B0] flex items-center gap-1 shrink-0">
                  <span>크기</span>
                  <span className="text-[#EDD18B] tabular-nums">{Math.round(scale * 100)}%</span>
                </label>
                <input
                  type="range"
                  min={22}
                  max={92}
                  value={Math.round(scale * 100)}
                  onChange={(e) => setScale(Number(e.target.value) / 100)}
                  className="flex-1 accent-[#DFBC68] cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => setFlipX((v) => !v)}
                  className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border inline-flex items-center gap-1 shrink-0 cursor-pointer transition ${
                    flipX
                      ? "bg-[#DFBC68]/20 border-[#DFBC68]/50 text-[#EDD18B]"
                      : "bg-white/[0.04] border-white/10 text-[#C9C1B0]"
                  }`}
                >
                  <FlipHorizontal2 className="w-3 h-3" />
                  <span>좌우 반전</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-[#C9C1B0] flex items-center gap-1 shrink-0 w-24">
                  <Sun className="w-3 h-3 text-[#DFBC68]" />
                  <span>거실 밝기</span>
                </label>
                <input
                  type="range"
                  min={55}
                  max={118}
                  value={Math.round(brightness * 100)}
                  onChange={(e) => setBrightness(Number(e.target.value) / 100)}
                  className="flex-1 accent-[#DFBC68] cursor-pointer"
                />
                <span className="text-[10.5px] text-[#EDD18B] tabular-nums w-9 text-right">
                  {Math.round(brightness * 100)}%
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-[#C9C1B0] shrink-0 w-24">
                  <span>실내등 색감</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(warmNightTone * 100)}
                  onChange={(e) => setWarmNightTone(Number(e.target.value) / 100)}
                  className="flex-1 accent-[#DFBC68] cursor-pointer"
                />
                <span className="text-[10.5px] text-[#EDD18B] tabular-nums w-9 text-right">
                  {Math.round(warmNightTone * 100)}%
                </span>
              </div>
            </div>

            {/* 마법 효과 토글 2종 */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowFootprints((v) => !v)}
                className={`py-2 px-3 rounded-xl text-[11px] font-semibold border flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  showFootprints
                    ? "bg-[#DFBC68]/18 border-[#DFBC68]/50 text-[#EDD18B]"
                    : "bg-white/[0.04] border-white/10 text-[#C9C1B0]"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>눈 발자국·별빛</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCctvStamp((v) => !v)}
                className={`py-2 px-3 rounded-xl text-[11px] font-semibold border flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  showCctvStamp
                    ? "bg-[#DFBC68]/18 border-[#DFBC68]/50 text-[#EDD18B]"
                    : "bg-white/[0.04] border-white/10 text-[#C9C1B0]"
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                <span>심야 CCTV 스탬프</span>
              </button>
            </div>

            {statusMsg && (
              <p className="text-center text-[11.5px] font-medium text-emerald-300">{statusMsg}</p>
            )}

            {/* 저장 + 가족방 공유 버튼 (10분권 이상 열림, 미구매자는 미리보기 후 잠금 해제 유도) */}
            {!passLoaded ? (
              <div className="h-11 rounded-full bg-white/[0.06] animate-pulse" />
            ) : unlocked ? (
              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSavePng}
                  className="h-11 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-[#F7F2E7] text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5 text-[#DFBC68]" />
                  <span>{busy ? "합성 중..." : "사진 저장"}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSharePng}
                  className="h-11 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] text-xs font-bold flex items-center justify-center gap-1.5 shadow-[0_8px_20px_rgba(223,188,104,0.28)] transition cursor-pointer disabled:opacity-50"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{busy ? "준비 중..." : "가족방에 공유"}</span>
                </button>
              </div>
            ) : (
              <div className="rounded-2xl bg-[#DFBC68]/10 border border-[#DFBC68]/35 p-3 space-y-2.5">
                <div className="flex items-start gap-2">
                  <Lock className="w-3.5 h-3.5 text-[#DFBC68] shrink-0 mt-0.5" />
                  <p className="text-[11px] text-[#F7F2E7]/90 leading-snug break-keep">
                    지금 보시는 합성 화면이 마음에 드시나요?{" "}
                    <strong className="text-[#EDD18B]">10분권(9,900원~)</strong> 이용권으로
                    워터마크 없는 고화질 인증샷을 무제한 저장·공유할 수 있어요.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onUnlockClick();
                  }}
                  className="w-full h-11 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] text-xs font-bold flex items-center justify-center gap-1.5 shadow-[0_8px_20px_rgba(223,188,104,0.28)] transition cursor-pointer active:scale-[0.98]"
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>10분권으로 워터마크 없이 고화질 저장하기</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
