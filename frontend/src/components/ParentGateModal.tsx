"use client";
// 아이의 동심을 보호하기 위한 부모 전용 '어른 확인 잠금 게이트' 모달 (필요하면 보호자 동의·이메일 확인까지 이어서 받음)

import React, { useMemo, useState } from "react";
import { Lock, Mail, ShieldCheck, X } from "lucide-react";

interface ParentGateModalProps {
  open: boolean;
  onClose: () => void;
  onVerified: () => void;
  /** true면 잠금을 푼 뒤 보호자 동의가 없을 때만 동의 항목과 이메일 확인 코드를 받고 나서 onVerified를 부른다 */
  requireChildConsent?: boolean;
}

type GateStep = "puzzle" | "checking" | "login" | "consent" | "code";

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
  requireChildConsent = false,
}: ParentGateModalProps) {
  const [seed, setSeed] = useState(0);
  const [wrongShake, setWrongShake] = useState(false);
  const [step, setStep] = useState<GateStep>("puzzle");
  const [agreeChildData, setAgreeChildData] = useState(false);
  const [agreeOverseas, setAgreeOverseas] = useState(false);
  const [emailMasked, setEmailMasked] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);

  const puzzle = useMemo(() => {
    return CHALLENGES[seed % CHALLENGES.length];
  }, [seed]);

  if (!open) return null;

  const answer = puzzle.a * puzzle.b;

  const close = () => {
    setStep("puzzle");
    setConsentError(null);
    onClose();
  };

  // 잠금을 푼 뒤 서버에 동의 기록이 있는지 확인 (같은 보호자 계정·같은 동의 내용이면 다시 묻지 않음)
  const checkConsent = async () => {
    setStep("checking");
    setConsentError(null);
    try {
      const res = await fetch("/api/guardian-consent", { cache: "no-store" });
      const data = (await res.json()) as { isMember?: boolean; consented?: boolean; emailMasked?: string | null };
      if (!res.ok) throw new Error();
      if (data.consented) {
        setStep("puzzle");
        onVerified();
        return;
      }
      setEmailMasked(data.emailMasked ?? null);
      setStep(data.isMember ? "consent" : "login");
    } catch {
      setConsentError("동의 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.");
      setStep("consent");
    }
  };

  const postConsent = async (payload: Record<string, unknown>) => {
    setBusy(true);
    setConsentError(null);
    try {
      const res = await fetch("/api/guardian-consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        consented?: boolean;
        emailMasked?: string;
        devCode?: string;
        error?: string;
      };
      if (!res.ok) {
        setConsentError(data.error || "잠시 후 다시 시도해 주세요.");
        return null;
      }
      return data;
    } catch {
      setConsentError("네트워크 상태를 확인한 후 다시 시도해 주세요.");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const sendCode = async () => {
    const data = await postConsent({
      action: "send",
      childDataConsent: agreeChildData,
      overseasTransferConsent: agreeOverseas,
    });
    if (!data) return;
    if (data.consented) {
      setStep("puzzle");
      onVerified();
      return;
    }
    if (data.emailMasked) setEmailMasked(data.emailMasked);
    setDevCode(data.devCode ?? null);
    setCode("");
    setStep("code");
  };

  const verifyCode = async () => {
    const data = await postConsent({ action: "verify", code });
    if (!data?.consented) return;
    setStep("puzzle");
    onVerified();
  };

  const handleSelect = (choice: number) => {
    if (choice === answer) {
      if (requireChildConsent) {
        checkConsent();
        return;
      }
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
      onClick={close}
    >
      <div
        className={`relative w-full max-w-[340px] max-h-[88vh] overflow-y-auto rounded-[24px] bg-[#121C30] border border-[#F6E8C6]/15 p-6 text-center space-y-4 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] transition-transform ${
          wrongShake ? "scale-[0.97] border-red-400/70" : "scale-100"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={close}
          aria-label="닫기"
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#C9C1B0] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {step === "puzzle" ? (
        <>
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
        </>
        ) : (
          <GuardianConsentStep
            step={step}
            agreeChildData={agreeChildData}
            agreeOverseas={agreeOverseas}
            onToggleChildData={() => setAgreeChildData((v) => !v)}
            onToggleOverseas={() => setAgreeOverseas((v) => !v)}
            emailMasked={emailMasked}
            devCode={devCode}
            code={code}
            onCodeChange={setCode}
            busy={busy}
            error={consentError}
            onSend={sendCode}
            onVerify={verifyCode}
            onRetryCheck={checkConsent}
          />
        )}
      </div>
    </div>
  );
}

const CONSENT_ITEMS = {
  childData: [
    "항목: 아이 이름(별명 가능)·나이, 산타 수첩 내용(칭찬·약속·선물 힌트), 통화 중 아이 음성·영상과 대화 내용, 편지 내용",
    "목적: 산타 영상통화와 편지 답장 제공",
    "보관: 통화 음성·영상·대화는 저장하지 않아요. 편지는 회원 탈퇴 또는 삭제 요청 시까지 보관해요.",
  ],
  overseas: [
    "받는 곳: Vercel·LiveKit·Deepgram·Eleven Labs(미국), Hangzhou DeepSeek(중국), Anam AI(영국)",
    "목적: 서비스 운영, 영상통화 연결, 음성 인식, 산타 대화·편지 답장·목소리·영상 생성",
    "항목: 위 아이 정보 중 각 업무에 필요한 정보",
    "시기·방법: 통화 중이나 편지를 보낼 때 네트워크로 전송",
    "보관: 각 업체 정책에 따름",
  ],
};

function ConsentCheck({
  checked,
  onToggle,
  title,
  lines,
}: {
  checked: boolean;
  onToggle: () => void;
  title: string;
  lines: string[];
}) {
  return (
    <label className="block rounded-xl bg-[#0A1120] border border-[#F6E8C6]/10 p-3 text-left cursor-pointer">
      <span className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          className="mt-0.5 w-4 h-4 accent-[#DFBC68] shrink-0"
        />
        <span className="text-xs font-semibold text-[#F7F2E7] leading-snug">{title}</span>
      </span>
      <ul className="mt-1.5 pl-6 space-y-0.5 text-[10.5px] text-[#C9C1B0] leading-relaxed list-disc">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </label>
  );
}

/** 보호자 동의 항목(아동 정보 처리 · 국외 이전을 따로) 표시 → 회원 이메일로 확인 코드 → 코드 입력 */
function GuardianConsentStep(props: {
  step: GateStep;
  agreeChildData: boolean;
  agreeOverseas: boolean;
  onToggleChildData: () => void;
  onToggleOverseas: () => void;
  emailMasked: string | null;
  devCode: string | null;
  code: string;
  onCodeChange: (v: string) => void;
  busy: boolean;
  error: string | null;
  onSend: () => void;
  onVerify: () => void;
  onRetryCheck: () => void;
}) {
  const { step, error } = props;

  if (step === "checking") {
    return <p className="py-8 text-xs text-[#C9C1B0]">보호자 동의 기록을 확인하고 있어요…</p>;
  }

  if (step === "login") {
    return (
      <div className="space-y-3 pt-2">
        <h3 className="font-story text-lg font-bold text-[#F7F2E7]">보호자 로그인이 필요해요</h3>
        <p className="text-xs text-[#C9C1B0] leading-relaxed">
          아이 정보 처리 동의는 보호자 계정으로 받아요. 로그인한 뒤 다시 시도해 주세요.
        </p>
        <a
          href={`/login?next=${encodeURIComponent(typeof window !== "undefined" ? window.location.pathname + window.location.search : "/")}`}
          className="block w-full h-11 leading-[44px] rounded-full bg-[#DFBC68] text-[#0E1628] font-semibold text-xs"
        >
          보호자 로그인하기
        </a>
      </div>
    );
  }

  const header = (
    <div className="space-y-1 pt-1">
      <div className="mx-auto w-11 h-11 rounded-2xl bg-[#DFBC68]/12 border border-[#DFBC68]/35 flex items-center justify-center text-[#EDD18B]">
        <ShieldCheck className="w-5 h-5" />
      </div>
      <h3 className="font-story text-lg font-bold text-[#F7F2E7]">보호자 동의 (처음 한 번)</h3>
      <p className="text-[11px] text-[#C9C1B0] leading-relaxed">
        산타와 통화하거나 편지를 보내면 아이 정보가 처리돼요. 만 14세 미만 아이의 정보는 법정대리인인 보호자의 동의가 필요해요.
      </p>
    </div>
  );

  const errorLine = error ? <p className="text-xs font-semibold text-red-300">{error}</p> : null;

  if (step === "code") {
    return (
      <div className="space-y-3">
        {header}
        <div className="rounded-xl bg-[#0A1120] border border-[#F6E8C6]/10 p-3 text-left space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-[#F7F2E7]">
            <Mail className="w-3.5 h-3.5 text-[#EDD18B]" />
            {props.emailMasked || "보호자 계정 이메일"}로 확인 메일을 보냈어요
          </p>
          <p className="text-[10.5px] text-[#C9C1B0] leading-relaxed">
            메일의 동의 내용을 확인하고, 메일에 적힌 숫자 코드를 입력하면 동의가 완료돼요.
          </p>
          {props.devCode && (
            <p className="text-[10.5px] text-amber-300">개발 환경이라 메일 대신 코드 {props.devCode}를 써요.</p>
          )}
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={10}
            value={props.code}
            onChange={(e) => props.onCodeChange(e.target.value.replace(/\D/g, ""))}
            placeholder="숫자 코드"
            className="w-full h-11 rounded-xl bg-[#121C30] border border-[#F6E8C6]/15 px-3 text-center text-base tracking-[0.3em] tabular-nums text-[#F7F2E7] outline-none focus:border-[#DFBC68]/60"
          />
        </div>
        {errorLine}
        <button
          type="button"
          disabled={props.busy || props.code.length < 6}
          onClick={props.onVerify}
          className="w-full h-11 rounded-full bg-[#DFBC68] disabled:opacity-40 text-[#0E1628] font-semibold text-xs cursor-pointer"
        >
          {props.busy ? "확인하는 중…" : "동의 완료하기"}
        </button>
        <button
          type="button"
          disabled={props.busy}
          onClick={props.onSend}
          className="w-full text-[11px] text-[#C9C1B0] underline underline-offset-2 cursor-pointer"
        >
          메일 다시 보내기
        </button>
      </div>
    );
  }

  const canSend = props.agreeChildData && props.agreeOverseas && !props.busy;
  return (
    <div className="space-y-3">
      {header}
      <ConsentCheck
        checked={props.agreeChildData}
        onToggle={props.onToggleChildData}
        title="[필수] 아동 개인정보 수집·이용 동의 (법정대리인)"
        lines={CONSENT_ITEMS.childData}
      />
      <ConsentCheck
        checked={props.agreeOverseas}
        onToggle={props.onToggleOverseas}
        title="[필수] 아동 개인정보 국외 이전 동의"
        lines={CONSENT_ITEMS.overseas}
      />
      <p className="text-[10.5px] text-[#9B9384] leading-relaxed text-left">
        동의하지 않을 수 있으며, 동의하지 않으면 산타 통화와 편지를 이용할 수 없어요. 업체별 연락처·처리 항목은{" "}
        <a href="/legal?tab=privacy" target="_blank" rel="noreferrer" className="underline text-[#EDD18B]">
          개인정보처리방침
        </a>
        에서 볼 수 있어요. 동의는 보호자 계정 이메일로 확인해요.
      </p>
      {errorLine}
      {error && !props.emailMasked ? (
        <button
          type="button"
          onClick={props.onRetryCheck}
          className="w-full h-11 rounded-full bg-white/[0.08] text-[#F7F2E7] font-semibold text-xs cursor-pointer"
        >
          다시 확인하기
        </button>
      ) : (
        <button
          type="button"
          disabled={!canSend}
          onClick={props.onSend}
          className="w-full h-11 rounded-full bg-[#DFBC68] disabled:opacity-40 text-[#0E1628] font-semibold text-xs cursor-pointer"
        >
          {props.busy ? "보내는 중…" : `동의하고 ${props.emailMasked ? props.emailMasked + "로 " : ""}확인 메일 받기`}
        </button>
      )}
    </div>
  );
}
