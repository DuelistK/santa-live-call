"use client";
// 사업자 정보·정책 링크를 표시하는 공통 하단 정보 (PC는 앱 프레임 바깥, 모바일은 화면 콘텐츠 맨 아래)

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useBusinessInfo } from "@/context/BusinessInfoContext";

/** 영상통화처럼 몰입해서 쓰는 화면과 관리자 화면에는 PC 하단 정보를 띄우지 않는다 */
const DESKTOP_FOOTER_HIDDEN_PREFIXES = ["/call", "/admin"];

function FooterBody({ align }: { align: "center" | "left" }) {
  const info = useBusinessInfo();
  const year = new Date().getFullYear();

  // 값이 있는 항목만 보여 준다 (없는 사업자 정보를 지어내지 않음)
  const rows: Array<Array<string>> = info
    ? [
        [
          info.name,
          info.representative && `대표 ${info.representative}`,
          info.registrationNumber && `사업자등록번호 ${info.registrationNumber}`,
        ].filter(Boolean) as string[],
        [info.address && `주소 ${info.address}`].filter(Boolean) as string[],
        [info.mailOrderReport && `통신판매업 ${info.mailOrderReport}`].filter(Boolean) as string[],
        [
          info.phone && `고객센터 ${info.phone}`,
          info.email && info.email,
        ].filter(Boolean) as string[],
        [info.hostingProvider && `호스팅서비스 제공 ${info.hostingProvider}`].filter(Boolean) as string[],
      ].filter((row) => row.length > 0)
    : [];

  const justify = align === "center" ? "justify-center text-center" : "justify-start text-left";

  return (
    <div className={`space-y-2 text-[11px] leading-[1.7] text-[#A9A391] ${align === "center" ? "text-center" : ""}`}>
      {/* 서비스 이름과 한 줄 소개 (구글 로그인 브랜드 인증: 홈페이지에 앱 이름·기능이 보여야 함) */}
      <p>
        <strong className="text-[#D8D1C0]">산타링(SantaRing)</strong> · 아이가 산타할아버지와 영상통화하고
        편지를 주고받는 크리스마스 서비스
      </p>
      <nav aria-label="약관 및 정책" className={`flex flex-wrap gap-x-3 gap-y-1 ${justify}`}>
        <Link href="/legal?tab=terms" className="text-[#D8D1C0] hover:text-[#F7F2E7] underline-offset-2 hover:underline">
          이용약관
        </Link>
        <Link
          href="/legal?tab=privacy"
          className="font-bold text-[#EDD18B] hover:text-[#F7F2E7] underline-offset-2 hover:underline"
        >
          개인정보처리방침
        </Link>
        <Link href="/legal?tab=refund" className="text-[#D8D1C0] hover:text-[#F7F2E7] underline-offset-2 hover:underline">
          취소·환불정책
        </Link>
        {info?.infoCheckUrl && (
          <a
            href={info.infoCheckUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#D8D1C0] hover:text-[#F7F2E7] underline-offset-2 hover:underline"
          >
            사업자정보 확인
          </a>
        )}
      </nav>

      {rows.length > 0 && (
        <address className="not-italic space-y-0.5">
          {rows.map((row, i) => (
            <p key={i} className={`flex flex-wrap gap-x-2 ${justify}`}>
              {row.map((item, j) => (
                <span key={j}>{item}</span>
              ))}
            </p>
          ))}
        </address>
      )}

      <p className="text-[#8E8877]">
        © {year} {info?.name || "SantaRing"}. All rights reserved.
      </p>
    </div>
  );
}

/** 모바일 화면 콘텐츠 맨 아래에 넣는 하단 정보 (PC에서는 앱 프레임 바깥 정보가 대신 보임) */
export function BusinessFooter({ className = "" }: { className?: string }) {
  return (
    <footer className={`sm:hidden pt-6 pb-2 border-t border-[#F6E8C6]/10 ${className}`}>
      <FooterBody align="left" />
    </footer>
  );
}

/** PC에서 가운데 앱 프레임 바깥 아래에 표시하는 하단 정보 */
export function DesktopBusinessFooter() {
  const pathname = usePathname() || "/";
  if (DESKTOP_FOOTER_HIDDEN_PREFIXES.some((p) => pathname.startsWith(p))) return null;
  return (
    <footer className="hidden sm:block relative z-10 w-full max-w-[720px] px-6 pt-6 pb-8">
      <FooterBody align="center" />
    </footer>
  );
}
