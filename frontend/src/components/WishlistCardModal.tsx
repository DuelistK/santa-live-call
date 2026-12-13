"use client";
// 우리 아이 크리스마스 공식 소원장(위시리스트 카드) 작성 · 이미지 생성 · 가족방 공유 모달 (원가 0원)

import React, { useEffect, useRef, useState } from "react";
import { X, Gift, Sparkles, Download, Share2, Plus, Check } from "lucide-react";
import { generateWishlistCardBlob } from "@/utils/wishlistCardGenerator";

interface WishlistCardModalProps {
  open: boolean;
  profileId: string;
  childName: string;
  childAge: string;
  mission: string;
  initialGifts: string[];
  onClose: () => void;
}

const POPULAR_GIFTS = [
  "레고 세트",
  "티니핑 인형",
  "변신 로봇",
  "자전거·킥보드",
  "공룡 장난감",
  "그림책·동화책",
  "블록 놀이",
  "인형 집",
];

export function WishlistCardModal({
  open,
  profileId,
  childName,
  childAge,
  mission,
  initialGifts,
  onClose,
}: WishlistCardModalProps) {
  const storageKey = `santa_wishlist_v1_${profileId}`;
  const [wishes, setWishes] = useState<[string, string, string]>(["", "", ""]);
  const [childNote, setChildNote] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const initialGiftsRef = useRef<string[]>(initialGifts);
  initialGiftsRef.current = initialGifts;

  useEffect(() => {
    if (!open) return;
    setPreviewUrl(null);
    setPreviewBlob(null);
    setStatusMsg(null);
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { wishes?: string[]; childNote?: string };
        if (Array.isArray(parsed.wishes)) {
          setWishes([
            String(parsed.wishes[0] || ""),
            String(parsed.wishes[1] || ""),
            String(parsed.wishes[2] || ""),
          ]);
          setChildNote(String(parsed.childNote || ""));
          return;
        }
      }
    } catch {
      // ignore storage errors
    }
    const cleanInit = initialGiftsRef.current.filter((g) => g && g !== "크리스마스 깜짝 선물");
    setWishes([cleanInit[0] || "", cleanInit[1] || "", cleanInit[2] || ""]);
    setChildNote("");
  }, [open, storageKey]);

  const persistDraft = (nextWishes: [string, string, string], nextNote: string) => {
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({ wishes: nextWishes, childNote: nextNote })
      );
    } catch {
      // ignore
    }
  };

  const handleWishChange = (idx: 0 | 1 | 2, val: string) => {
    const next: [string, string, string] = [...wishes] as [string, string, string];
    next[idx] = val.slice(0, 24);
    setWishes(next);
    persistDraft(next, childNote);
  };

  const handleQuickChip = (gift: string) => {
    if (wishes.includes(gift)) return;
    const emptyIdx = wishes.findIndex((w) => !w.trim());
    if (emptyIdx === -1) return;
    handleWishChange(emptyIdx as 0 | 1 | 2, gift);
  };

  const handleGenerate = async () => {
    const valid = wishes.map((w) => w.trim()).filter(Boolean);
    if (valid.length === 0) {
      setStatusMsg("1순위 소원을 하나 이상 적어 주세요.");
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      const { blob, dataUrl } = await generateWishlistCardBlob({
        childName,
        childAge,
        wishes: valid,
        missionPromise: mission,
        childNote,
      });
      setPreviewBlob(blob);
      setPreviewUrl(dataUrl);
    } catch {
      setStatusMsg("소원장 이미지를 만들지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = () => {
    if (!previewUrl) return;
    const a = document.createElement("a");
    a.href = previewUrl;
    const safeName = childName && childName !== "우리 아이" ? childName : "santa";
    a.download = `santa-wishlist-${safeName}.png`;
    a.click();
    setStatusMsg("소원장 이미지를 저장했어요!");
  };

  const handleShare = async () => {
    if (!previewBlob) return;
    const safeName = childName && childName !== "우리 아이" ? childName : "우리 아이";
    const file = new File([previewBlob], `santa-wishlist-${safeName}.png`, {
      type: "image/png",
    });
    const nav = navigator as Navigator & {
      canShare?: (data: { files?: File[] }) => boolean;
    };
    if (typeof nav.share === "function" && (!nav.canShare || nav.canShare({ files: [file] }))) {
      try {
        await nav.share({
          title: `${safeName}의 크리스마스 소원장`,
          text: `${safeName}의 북극 공식 크리스마스 소원장이 도착했어요! (산타링 santaring.app)`,
          files: [file],
        });
        setStatusMsg("공유가 완료되었어요!");
        return;
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
      }
    }
    handleDownload();
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#040812]/88 backdrop-blur-md p-3 select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[400px] max-h-[90dvh] overflow-y-auto rounded-[28px] bg-gradient-to-b from-[#14223D] to-[#0A1120] border border-[#DFBC68]/40 p-5 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1 text-[10.5px] font-bold tracking-wider uppercase text-[#DFBC68]">
              <Gift className="w-3.5 h-3.5" />
              <span>NORTH POLE WISHLIST</span>
            </span>
            <h2 className="font-story text-xl font-bold text-[#F7F2E7] mt-0.5">
              공식 크리스마스 소원장
            </h2>
            <p className="text-[11px] text-[#C9C1B0] mt-0.5">
              가족방·조부모님께 공유하기 좋은 소원장 이미지를 만들어 보세요
            </p>
          </div>
          <button
            type="button"
            aria-label="닫기"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#C9C1B0] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {!previewUrl ? (
          <div className="space-y-3.5">
            {/* 소원 1~3순위 입력 */}
            <div className="space-y-2">
              {([0, 1, 2] as const).map((idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span
                    className={`w-14 shrink-0 text-center py-1.5 rounded-xl text-[11px] font-bold ${
                      idx === 0
                        ? "bg-[#DFBC68] text-[#0A1120]"
                        : "bg-white/[0.06] text-[#EDD18B] border border-white/10"
                    }`}
                  >
                    {idx + 1}순위
                  </span>
                  <input
                    type="text"
                    value={wishes[idx]}
                    onChange={(e) => handleWishChange(idx, e.target.value)}
                    placeholder={
                      idx === 0
                        ? "가장 받고 싶은 선물 (필수)"
                        : "두 번째·세 번째 소원 (선택)"
                    }
                    className="flex-1 h-10 px-3 rounded-xl bg-[#0A1120] border border-[#F6E8C6]/15 text-xs text-[#F7F2E7] placeholder-[#C9C1B0]/45 focus:outline-none focus:border-[#DFBC68]"
                  />
                </div>
              ))}
            </div>

            {/* 인기 선물 빠른 추가 칩 */}
            <div className="space-y-1.5">
              <p className="text-[11px] text-[#C9C1B0]">인기 선물 빠르게 채우기</p>
              <div className="flex flex-wrap gap-1.5">
                {POPULAR_GIFTS.map((gift) => {
                  const picked = wishes.includes(gift);
                  return (
                    <button
                      key={gift}
                      type="button"
                      onClick={() => handleQuickChip(gift)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] transition cursor-pointer ${
                        picked
                          ? "bg-[#DFBC68]/20 border border-[#DFBC68]/50 text-[#EDD18B]"
                          : "bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[#C9C1B0]"
                      }`}
                    >
                      {picked ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                      <span>{gift}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 산타에게 짧은 한마디 */}
            <div className="space-y-1.5">
              <label className="text-[11px] text-[#C9C1B0] block">
                산타할아버지께 전할 한마디 (선택)
              </label>
              <input
                type="text"
                value={childNote}
                onChange={(e) => {
                  const v = e.target.value.slice(0, 36);
                  setChildNote(v);
                  persistDraft(wishes, v);
                }}
                placeholder="예: 산타할아버지 추운데 감기 조심하세요!"
                className="w-full h-10 px-3 rounded-xl bg-[#0A1120] border border-[#F6E8C6]/15 text-xs text-[#F7F2E7] placeholder-[#C9C1B0]/45 focus:outline-none focus:border-[#DFBC68]"
              />
            </div>

            {statusMsg && (
              <p className="text-xs text-amber-300 text-center">{statusMsg}</p>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={handleGenerate}
              className="w-full h-11 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98] disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              <span>{busy ? "소원장 만드는 중..." : "북극 공식 소원장 발급하기"}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3.5">
            <img
              src={previewUrl}
              alt="크리스마스 공식 소원장 미리보기"
              className="w-full max-w-[260px] mx-auto rounded-2xl border border-[#DFBC68]/45 shadow-2xl"
            />

            {statusMsg && (
              <p className="text-xs text-emerald-300 text-center font-medium">{statusMsg}</p>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleShare}
                className="h-11 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0A1120] font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>가족방에 공유</span>
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="h-11 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-[#F7F2E7] font-semibold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
              >
                <Download className="w-3.5 h-3.5 text-[#DFBC68]" />
                <span>이미지 저장</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setPreviewUrl(null);
                setPreviewBlob(null);
                setStatusMsg(null);
              }}
              className="w-full h-9 rounded-full bg-white/[0.04] hover:bg-white/[0.08] text-[11.5px] text-[#C9C1B0] transition cursor-pointer"
            >
              내용 다시 수정하기
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
