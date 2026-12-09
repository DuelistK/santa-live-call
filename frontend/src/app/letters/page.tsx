"use client";
// 하단 탭 2: 산타 편지 (아이 편지 작성 + 산타 답장 수신 + 프리미엄 편지지 연동 + 우체통 보관함)

import React, { useEffect, useState } from "react";
import { Mail, Send, Sparkles, Crown, Lock } from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { SHOW_SUBSCRIPTIONS } from "@/lib/features";
import { BottomTabNav } from "@/components/BottomTabNav";
import { useSantaSession } from "@/context/SantaSessionContext";
import { SantaLetterRecord } from "@/types/commerce";

const LETTER_THEMES = [
  { id: "classic", label: "클래식 북극", premium: false },
  { id: "aurora_gold", label: "황금 왁스실", premium: true },
  { id: "winter_royal", label: "오로라 특급", premium: true },
] as const;

const QUICK_PROMPTS = [
  "산타할아버지 안녕하세요! 올해 착한 일을 많이 했어요.",
  "루돌프랑 썰매 잘 지내고 있나요?",
  "크리스마스에 받고 싶은 선물이 있어요!",
];

export default function LettersPage() {
  const { note, activeProfileId } = useSantaSession();
  const [letters, setLetters] = useState<SantaLetterRecord[]>([]);
  const [hasPremium, setHasPremium] = useState(false);
  const [theme, setTheme] = useState<string>("classic");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const childName =
    note.childName && note.childName !== "우리 아이" ? note.childName : "우리 아이";

  useEffect(() => {
    fetch(`/api/letters?childProfileId=${encodeURIComponent(activeProfileId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.letters)) setLetters(data.letters);
        setHasPremium(Boolean(data?.hasPremiumContent));
      })
      .catch(() => {});
  }, [activeProfileId]);

  const handleSendLetter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim() || sending) return;
    setSending(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/letters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          childProfileId: activeProfileId,
          childName,
          childAge: note.childAge || "6",
          childMessage: message.trim(),
          theme,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data?.error || "편지를 보내지 못했습니다.");
        return;
      }
      if (data?.letter) {
        setLetters((prev) => [data.letter as SantaLetterRecord, ...prev]);
        setMessage("");
        setFeedback("북극 우체통으로 편지가 도착해 산타할아버지가 답장을 보냈어요!");
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="relative flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] overflow-hidden select-none">
      <NorthPoleBackdrop intensity="normal" />

      <div className="relative z-10 flex-1 overflow-y-auto px-5 pt-6 pb-6 space-y-5">
        <header className="space-y-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#DFBC68]">
            <Mail className="w-3.5 h-3.5" />
            <span>북극 산타 우체국</span>
          </span>
          <h1 className="font-story text-2xl font-bold text-[#F7F2E7]">
            산타에게 편지 쓰기
          </h1>
          <p className="text-xs text-[#C9C1B0]">
            {childName}의 소원과 하고 싶은 이야기를 적으면 산타할아버지가 직접 답장을 보내줘요.
          </p>
        </header>

        {/* 편지 작성 폼 */}
        <form
          onSubmit={handleSendLetter}
          className="rounded-[22px] bg-[#121C30]/95 border border-[#DFBC68]/25 p-4 space-y-3 shadow-lg"
        >
          {/* 편지지 테마 */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {LETTER_THEMES.map((t) => {
              const locked = t.premium && !hasPremium;
              const selected = theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    if (locked) {
                      setFeedback(
                        SHOW_SUBSCRIPTIONS
                          ? "황금/오로라 편지지는 보호자 구독 또는 10분 이상 이용권 구매 시 열려요."
                          : "황금/오로라 편지지는 10분 이상 이용권 구매 시 열려요."
                      );
                      return;
                    }
                    setTheme(t.id);
                  }}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 transition cursor-pointer ${
                    selected
                      ? "bg-[#DFBC68] text-[#0E1628]"
                      : locked
                      ? "bg-[#0A1120]/70 border border-white/10 text-[#C9C1B0]/60"
                      : "bg-[#0A1120] border border-white/15 text-[#C9C1B0]"
                  }`}
                >
                  {locked ? (
                    <Lock className="w-3 h-3" />
                  ) : t.premium ? (
                    <Crown className="w-3 h-3" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* 어린 아이용 빠른 문장 칩 */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setMessage((prev) => (prev ? `${prev} ${q}` : q))}
                className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] text-[#F2DA9A] shrink-0 cursor-pointer"
              >
                + {q.slice(0, 18)}...
              </button>
            ))}
          </div>

          <textarea
            rows={4}
            maxLength={500}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="산타할아버지께 보내고 싶은 이야기를 적어보세요..."
            className="w-full rounded-xl bg-[#0A1120] border border-white/15 p-3 text-xs text-[#F7F2E7] placeholder-[#C9C1B0]/45 focus:outline-none focus:border-[#DFBC68] resize-none leading-relaxed"
          />

          {feedback && (
            <p className="text-[11px] text-[#EDD18B] leading-relaxed">{feedback}</p>
          )}

          <button
            type="submit"
            disabled={!message.trim() || sending}
            className="w-full h-11 rounded-full btn-velvet-crimson disabled:opacity-45 text-xs font-bold text-[#F7F2E7] flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sending ? "북극 우체통으로 보내는 중..." : "산타에게 편지 보내기"}</span>
          </button>
        </form>

        {/* 주고받은 편지 보관함 */}
        <section className="space-y-3">
          <h2 className="text-xs font-bold text-[#EDD18B]">
            북극 편지함 ({letters.length}통)
          </h2>

          {letters.length === 0 ? (
            <div className="rounded-2xl bg-[#121C30]/75 border border-white/10 p-5 text-center text-xs text-[#C9C1B0]">
              아직 보낸 편지가 없어요. 첫 번째 편지를 보내면 산타할아버지가 바로 답장해 줄 거예요!
            </div>
          ) : (
            <div className="space-y-3">
              {letters.map((ltr) => (
                <article
                  key={ltr.id}
                  className={`rounded-[20px] p-4 space-y-3 border ${
                    ltr.isPremiumTheme
                      ? "bg-gradient-to-b from-[#1C2845] to-[#121C30] border-[#DFBC68]/50"
                      : "bg-[#121C30]/90 border-[#F6E8C6]/10"
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] text-[#C9C1B0]">
                    <span className="font-semibold text-[#F7F2E7]">
                      보낸이: {ltr.childName}
                    </span>
                    <span>{ltr.createdAt.slice(0, 10)}</span>
                  </div>
                  <p className="text-xs text-[#F7F2E7]/90 leading-relaxed bg-[#0A1120]/70 rounded-xl p-3 border border-white/5">
                    {ltr.childMessage}
                  </p>
                  <div className="rounded-xl bg-[#DFBC68]/10 border border-[#DFBC68]/30 p-3 space-y-1">
                    <span className="text-[10px] font-bold text-[#EDD18B]">
                      산타할아버지의 답장
                    </span>
                    <p className="font-story text-xs text-[#F7F2E7] leading-relaxed">
                      &ldquo;{ltr.santaReply}&rdquo;
                    </p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      <BottomTabNav />
    </div>
  );
}
