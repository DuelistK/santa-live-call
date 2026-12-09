// 모바일 뷰포트(9:16)에 최적화된 북극 동화 감성 앱 레이아웃 & 고운바탕/Noto Sans KR 타이포그래피
import type { Metadata, Viewport } from "next";
import { Gowun_Batang, Noto_Sans_KR } from "next/font/google";
import "./globals.css";
import { SantaSessionProvider } from "@/context/SantaSessionContext";
import { BusinessInfoProvider } from "@/context/BusinessInfoContext";
import { FunnelTracker } from "@/components/FunnelTracker";
import { DesktopBusinessFooter } from "@/components/BusinessFooter";
import { getBusinessInfo } from "@/lib/businessInfo";

const gowunBatang = Gowun_Batang({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-story-serif",
  display: "swap",
});

const notoSansKr = Noto_Sans_KR({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-ui-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "산타링(SantaRing) | 산타와 영상통화",
  description: "북극 산타할아버지와 실시간으로 연결되는 AI 음성·영상 통화",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#0A1120",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="ko"
      className={`${gowunBatang.variable} ${notoSansKr.variable}`}
    >
      <body className="font-sans antialiased selection:bg-[#DFBC68]/30 selection:text-[#F7F2E7]">
        <BusinessInfoProvider value={getBusinessInfo()}>
        <SantaSessionProvider>
          <FunnelTracker />
          <div className="relative min-h-dvh w-full flex flex-col items-center justify-center bg-[#050912] sm:py-5 overflow-hidden">
            {/* 데스크톱 뷰에서 모바일 프레임을 감싸는 절제된 야간 분위기 조명 */}
            <div
              aria-hidden="true"
              className="pointer-events-none hidden sm:block absolute -top-40 left-1/3 w-[440px] h-[440px] rounded-full bg-[#1C4D43]/12 blur-[140px]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none hidden sm:block absolute -bottom-40 right-1/3 w-[440px] h-[440px] rounded-full bg-[#8F1E24]/10 blur-[140px]"
            />

            <main className="relative z-10 w-full max-w-[420px] min-h-dvh sm:min-h-[852px] sm:max-h-[900px] bg-[#0A1120] sm:rounded-[44px] sm:border border-[#F6E8C6]/[0.12] shadow-[0_32px_90px_-12px_rgba(0,0,0,0.88)] overflow-hidden flex flex-col">
              {children}
            </main>

            {/* PC: 앱 프레임 바깥 아래에 사업자 정보·정책 링크 (모바일은 각 화면 콘텐츠 맨 아래) */}
            <DesktopBusinessFooter />
          </div>
        </SantaSessionProvider>
        </BusinessInfoProvider>
      </body>
    </html>
  );
}
