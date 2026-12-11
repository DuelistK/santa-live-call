"use client";
// 회원 가입 동의 항목 (만 19세 이상 보호자 확인 · 이용약관 동의 필수, 개인정보처리방침은 열람 링크만)

import Link from "next/link";

export function TermsAgreementFields({
  adultGuardian,
  agreeTerms,
  onChange,
}: {
  adultGuardian: boolean;
  agreeTerms: boolean;
  onChange: (next: { adultGuardian: boolean; agreeTerms: boolean }) => void;
}) {
  return (
    <div className="space-y-2.5 text-xs text-[#C9C1B0]">
      <label className="flex items-start gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          checked={adultGuardian}
          onChange={(e) => onChange({ adultGuardian: e.target.checked, agreeTerms })}
          className="mt-0.5 accent-[#DFBC68]"
        />
        <span>만 19세 이상 보호자입니다. (필수)</span>
      </label>
      <label className="flex items-start gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          checked={agreeTerms}
          onChange={(e) => onChange({ adultGuardian, agreeTerms: e.target.checked })}
          className="mt-0.5 accent-[#DFBC68]"
        />
        <span>
          <Link href="/legal?tab=terms" target="_blank" className="underline text-[#EDD18B]">
            서비스 이용약관
          </Link>
          에 동의합니다. (필수)
        </span>
      </label>
      <p className="text-[11px] leading-relaxed text-[#C9C1B0]/80 pl-6">
        개인정보는{" "}
        <Link href="/legal?tab=privacy" target="_blank" className="underline text-[#EDD18B]">
          개인정보처리방침
        </Link>
        에 따라 처리돼요.
      </p>
    </div>
  );
}
