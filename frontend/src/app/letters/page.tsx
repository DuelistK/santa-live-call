"use client";
// 하단 탭 2: 산타 편지 (이용권에 든 편지 횟수로 작성 + 산타 답장 수신 + 편지지 등급 + 우체통 보관함)

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mail, Send, Sparkles, Crown, Lock, Volume2, Square, Loader2 } from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { BottomTabNav } from "@/components/BottomTabNav";
import { useSantaSession } from "@/context/SantaSessionContext";
import { SantaLetterRecord } from "@/types/commerce";

/** rank: 쓰려면 필요한 편지지 등급 (0 모든 편지 · 1 10분권 이상 · 2 30분권) */
const LETTER_THEMES = [
  { id: "classic", label: "클래식 북극", rank: 0, lockMessage: "" },
  {
    id: "aurora_gold",
    label: "황금 왁스실",
    rank: 1,
    lockMessage: "황금 왁스실 편지지는 10분 이상 이용권 구매 시 열려요.",
  },
  {
    id: "winter_royal",
    label: "오로라 특급",
    rank: 2,
    lockMessage: "오로라 특급 편지지는 30분 이용권 구매 시 열려요.",
  },
] as const;

const QUICK_PROMPTS = [
  "산타할아버지 안녕하세요! 올해 착한 일을 많이 했어요.",
  "루돌프랑 썰매 잘 지내고 있나요?",
  "크리스마스에 받고 싶은 선물이 있어요!",
];

export default function LettersPage() {
  const { note, activeProfileId } = useSantaSession();
  const router = useRouter();
  const [letters, setLetters] = useState<SantaLetterRecord[]>([]);
  // 답장 음성 듣기: 한 번에 한 통만 재생한다
  const [voiceLetterId, setVoiceLetterId] = useState<string | null>(null);
  const [voiceState, setVoiceState] = useState<"loading" | "playing" | "error">("loading");
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);

  const stopVoice = () => {
    voiceAudioRef.current?.pause();
    voiceAudioRef.current = null;
    setVoiceLetterId(null);
  };

  // 모바일 자동재생 제한 때문에 버튼을 누른 그 자리에서 재생을 시작한다
  const toggleVoice = (letterId: string) => {
    if (voiceLetterId === letterId && voiceState !== "error") {
      stopVoice();
      return;
    }
    voiceAudioRef.current?.pause();
    const audio = new Audio(`/api/letters/${encodeURIComponent(letterId)}/voice`);
    voiceAudioRef.current = audio;
    setVoiceLetterId(letterId);
    setVoiceState("loading");
    audio.onplaying = () => {
      if (voiceAudioRef.current === audio) setVoiceState("playing");
    };
    audio.onended = () => {
      if (voiceAudioRef.current === audio) stopVoice();
    };
    audio.onerror = () => {
      if (voiceAudioRef.current === audio) setVoiceState("error");
    };
    audio.play().catch(() => {
      if (voiceAudioRef.current === audio) setVoiceState("error");
    });
  };

  // 화면을 떠나면 재생을 멈춘다
  useEffect(() => {
    return () => {
      voiceAudioRef.current?.pause();
    };
  }, []);
  const [availableLetters, setAvailableLetters] = useState(0);
  const [letterThemeRank, setLetterThemeRank] = useState(0);
  const [isMember, setIsMember] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [theme, setTheme] = useState<string>("classic");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const childName =
    note.childName && note.childName !== "우리 아이" ? note.childName : "우리 아이";

  useEffect(() => {
    let active = true;
    const cacheKey = `santa_letters_cache_v1_${activeProfileId}`;
    let hasCache = false;
    try {
      const raw = window.sessionStorage.getItem(cacheKey);
      if (raw) {
        const cached = JSON.parse(raw) as {
          letters?: SantaLetterRecord[];
          availableLetters?: number;
          letterThemeRank?: number;
          isMember?: boolean;
        };
        if (Array.isArray(cached.letters)) {
          setLetters(cached.letters);
          setAvailableLetters(Number(cached.availableLetters || 0));
          setLetterThemeRank(Number(cached.letterThemeRank || 0));
          setIsMember(Boolean(cached.isMember));
          setLoaded(true);
          hasCache = true;
        }
      }
    } catch {
      // ignore storage errors
    }

    if (!hasCache) {
      setLoaded(false);
    }
    setLoadError(null);
    fetch(`/api/letters?childProfileId=${encodeURIComponent(activeProfileId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("load"))))
      .then((data) => {
        if (!active) return;
        const nextLetters = Array.isArray(data?.letters) ? (data.letters as SantaLetterRecord[]) : [];
        const nextAvailable = Number(data?.availableLetters || 0);
        const nextRank = Number(data?.letterThemeRank || 0);
        const nextMember = Boolean(data?.isMember);
        setLetters(nextLetters);
        setAvailableLetters(nextAvailable);
        setLetterThemeRank(nextRank);
        setIsMember(nextMember);
        try {
          window.sessionStorage.setItem(
            cacheKey,
            JSON.stringify({
              letters: nextLetters,
              availableLetters: nextAvailable,
              letterThemeRank: nextRank,
              isMember: nextMember,
            })
          );
        } catch {
          // ignore
        }
      })
      .catch(() => {
        if (active && !hasCache) {
          setLoadError("편지함을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
        }
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [activeProfileId, reloadKey]);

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
      const data = await res.json().catch(() => null);
      if (data?.code === "TERMS_AGREEMENT_REQUIRED") {
        router.push(`/login/terms?next=${encodeURIComponent("/letters")}`);
        return;
      }
      if (!res.ok) {
        setFeedback(data?.error || "편지를 보내지 못했습니다.");
        return;
      }
      if (data?.letter) {
        const nextAvailable = Number(data?.availableLetters || 0);
        setLetters((prev) => {
          const updated = [data.letter as SantaLetterRecord, ...prev];
          try {
            window.sessionStorage.setItem(
              `santa_letters_cache_v1_${activeProfileId}`,
              JSON.stringify({
                letters: updated,
                availableLetters: nextAvailable,
                letterThemeRank,
                isMember: true,
              })
            );
          } catch {
            // ignore
          }
          return updated;
        });
        setAvailableLetters(nextAvailable);
        setTheme("classic");
        setMessage("");
        setFeedback("북극 우체통으로 편지가 도착해 산타할아버지가 답장을 보냈어요!");
      }
    } catch {
      setFeedback("네트워크 연결이 불안정해 편지를 보내지 못했어요. 잠시 후 다시 시도해 주세요.");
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
            {childName}의 소원을 적으면 산타할아버지가 답장을 쓰고 목소리로 직접 읽어줘요.
          </p>
        </header>

        {/* 마지막 편지를 보낸 직후에도 답장 도착 안내가 사라지지 않도록 작성 폼 바깥에 표시 */}
        {feedback && (
          <div
            role="status"
            className="rounded-2xl bg-[#DFBC68]/15 border border-[#DFBC68]/40 px-4 py-3 text-xs text-[#F7F2E7] leading-relaxed"
          >
            {feedback}
          </div>
        )}

        {/* 로딩 중 안내 / 오류 재시도 / 남은 편지 잠금 / 작성 폼 */}
        {!loaded ? (
          <div className="h-44 rounded-[22px] bg-[#121C30]/80 border border-[#DFBC68]/15 flex flex-col items-center justify-center gap-2 text-xs text-[#C9C1B0]">
            <Sparkles className="w-5 h-5 text-[#DFBC68] animate-pulse" />
            <span>북극 우체통을 불러오고 있어요...</span>
          </div>
        ) : loadError ? (
          <section className="rounded-[22px] bg-[#121C30]/95 border border-red-400/30 p-5 space-y-3 text-center">
            <p className="text-xs text-red-200">{loadError}</p>
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="px-4 py-2 rounded-full bg-[#DFBC68] text-[#0E1628] text-xs font-bold cursor-pointer"
            >
              다시 불러오기
            </button>
          </section>
        ) : availableLetters <= 0 ? (
          <section className="rounded-[22px] bg-[#121C30]/95 border border-[#DFBC68]/25 p-5 space-y-3 text-center shadow-lg">
            <Lock className="w-6 h-6 text-[#DFBC68] mx-auto" />
            <p className="text-sm font-bold text-[#F7F2E7]">
              {letters.length > 0 ? "보낼 수 있는 편지를 다 썼어요" : "산타 목소리 답장 편지는 이용권에 들어 있어요"}
            </p>
            <p className="text-[11px] text-[#C9C1B0] leading-relaxed">
              5분권 1통 · 10분권 2통 · 30분권 3통
            </p>
            <Link
              href={isMember ? "/store" : "/login?next=%2Fletters"}
              className="inline-flex items-center justify-center w-full h-11 rounded-full btn-velvet-crimson text-xs font-bold text-[#F7F2E7]"
            >
              {isMember ? "이용권 보러 가기" : "보호자 로그인하기"}
            </Link>
          </section>
        ) : (
        <form
          onSubmit={handleSendLetter}
          className="rounded-[22px] bg-[#121C30]/95 border border-[#DFBC68]/25 p-4 space-y-3 shadow-lg"
        >
          <div className="flex items-center justify-between text-[11px]">
            <p className="font-semibold text-[#EDD18B]">남은 편지 {availableLetters}통</p>
            <span className="text-[#C9C1B0] tabular-nums">{message.length}/500</span>
          </div>

          {/* 편지지 테마 */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {LETTER_THEMES.map((t) => {
              const locked = t.rank > letterThemeRank;
              const selected = theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    if (locked) {
                      setFeedback(t.lockMessage);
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
                  ) : t.rank > 0 ? (
                    <Crown className="w-3 h-3" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* 어린 아이용 빠른 문장 칩 (500자 제한 유지) */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() =>
                  setMessage((prev) => (prev ? `${prev} ${q}` : q).slice(0, 500))
                }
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
            onChange={(e) => setMessage(e.target.value.slice(0, 500))}
            placeholder="산타할아버지께 보내고 싶은 이야기를 적어보세요..."
            className="w-full rounded-xl bg-[#0A1120] border border-white/15 p-3 text-xs text-[#F7F2E7] placeholder-[#C9C1B0]/45 focus:outline-none focus:border-[#DFBC68] resize-none leading-relaxed select-text"
          />

          <button
            type="submit"
            disabled={!message.trim() || sending}
            className="w-full h-11 rounded-full btn-velvet-crimson disabled:opacity-45 disabled:cursor-not-allowed text-xs font-bold text-[#F7F2E7] flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sending ? "북극 우체통으로 보내는 중..." : "산타에게 편지 보내기"}</span>
          </button>
        </form>
        )}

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
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold text-[#EDD18B]">
                        산타할아버지의 답장
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleVoice(ltr.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#DFBC68]/20 hover:bg-[#DFBC68]/30 border border-[#DFBC68]/45 text-[10px] font-semibold text-[#F2DA9A] whitespace-nowrap transition cursor-pointer active:scale-95"
                      >
                        {voiceLetterId === ltr.id && voiceState === "loading" ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>준비 중</span>
                          </>
                        ) : voiceLetterId === ltr.id && voiceState === "playing" ? (
                          <>
                            <Square className="w-3 h-3 fill-current" />
                            <span>멈추기</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3 h-3" />
                            <span>산타 목소리로 듣기</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p className="font-story text-xs text-[#F7F2E7] leading-relaxed">
                      &ldquo;{ltr.santaReply}&rdquo;
                    </p>
                    {voiceLetterId === ltr.id && voiceState === "error" && (
                      <p className="text-[10px] text-[#C9C1B0]">
                        지금은 산타 목소리를 들려줄 수 없어요. 잠시 뒤 다시 눌러 주세요.
                      </p>
                    )}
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
