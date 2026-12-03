"use client";
// 아이의 동심을 보호하기 위한 부모 전용 '어른 확인 잠금 게이트' 모달

import React, { useMemo, useState } from "react";
import { Lock, ShieldCheck, X } from "lucide-react";

interface ParentGateModalProps {
  open: boolean;
  onClose: () => void;
  onVerified: () => void;
}

const CHALLENGES = [
  { a: 6, b: 4, choices: [18, 22, 24, 28] },
  { a: 7, b: 3, choices: [19, 21, 24, 27] },
  { a: 8, b: 4, choices: [28, 30, 32, 36] },
  { a: 9, b: 3, choices: [24, 27, 29, 33] },
];

export function ParentGateModal({
  open,
  onClose,
  onVerified,
}: ParentGateModalProps) {
  const [seed, setSeed] = useState(0);
  const [wrongShake, setWrongShake] = useState(false);

  const puzzle = useMemo(() => {
    return CHALLENGES[seed % CHALLENGES.length];
  }, [seed]);

  if (!open) return null;

  const answer = puzzle.a * puzzle.b;

  const handleSelect = (choice: number) => {
    if (choice === answer) {
      onVerified();
      return;
    }
    setWrongShake(true);
    setTimeout(() => {
      setWrongShake(false);
      setSeed((s) => s + 1);
    }, 450);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md px-6"
      onClick={onClose}
    >
      <div
        className={`relative w-full max-w-[340px] rounded-[24px] bg-[#121C30] border border-[#F6E8C6]/15 p-6 text-center space-y-4 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] transition-transform ${
          wrongShake ? "scale-[0.97] border-red-400/70" : "scale-100"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="닫기"
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#C9C1B0] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="mx-auto w-11 h-11 rounded-2xl bg-[#DFBC68]/12 border border-[#DFBC68]/35 flex items-center justify-center text-[#EDD18B]">
          <Lock className="w-5 h-5" />
        </div>

        <div className="space-y-1">
          <h3 className="font-story text-xl font-bold text-[#F7F2E7]">
            부모님 확인 잠금
          </h3>
          <p className="text-xs text-[#C9C1B0] leading-relaxed">
            아이의 동심을 지키기 위해 정답을 눌러 주세요
          </p>
        </div>

        <div className="py-3 rounded-2xl bg-[#0A1120] border border-[#F6E8C6]/10">
          <span className="text-2xl font-bold tabular-nums tracking-wider text-[#EDD18B]">
            {puzzle.a} × {puzzle.b} = ?
          </span>
        </div>

        <div className="grid grid-cols-4 gap-2">
          {puzzle.choices.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => handleSelect(c)}
              className="h-12 rounded-xl bg-[#0A1120] hover:bg-[#192640] active:scale-95 border border-[#F6E8C6]/15 hover:border-[#DFBC68]/50 text-sm font-bold tabular-nums text-[#F7F2E7] transition cursor-pointer"
            >
              {c}
            </button>
          ))}
        </div>

        {wrongShake && (
          <p className="text-xs font-semibold text-red-300">
            앗, 다시 한번 계산해 볼까요?
          </p>
        )}

        <div className="pt-1 flex items-center justify-center gap-1.5 text-[11px] text-[#FAF7F2]/45">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400/80" />
          <span>현재 브라우저 세션 동안 잠금이 해제됩니다</span>
        </div>
      </div>
    </div>
  );
}
