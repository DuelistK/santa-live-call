// 모바일 뷰포트(9:16)에 최적화된 북극 동화 감성 앱 레이아웃 & 고운바탕/Noto Sans KR 타이포그래피
import type { Metadata, Viewport } from "next";
import { Gowun_Batang, Noto_Sans_KR } from "next/font/google";
import "./globals.css";
import { SantaSessionProvider } from "@/context/SantaSessionContext";
import { BusinessInfoProvider } from "@/context/BusinessInfoContext";
import { FunnelTracker } from "@/components/FunnelTracker";
import { AppViewportShell } from "@/components/AppViewportShell";
import { getBusinessInfo, getSiteUrl } from "@/lib/businessInfo";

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

const SITE_TITLE = "산타링(SantaRing) | 산타와 영상통화";
// 검색 결과 설명문. 짧으면 검색엔진이 하단 사업자 정보를 대신 보여 줘서 서비스 내용을 구체적으로 적는다 (AI 표현은 약관에만)
const SITE_DESCRIPTION =
  "아이가 북극 산타할아버지와 영상통화하고 편지를 주고받는 크리스마스 서비스. 아이 이름과 칭찬할 일을 기억하는 산타와 특별한 추억을 만들어 보세요.";

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "산타링",
  },
  openGraph: {
    type: "website",
    locale: "ko_KR",
    siteName: "산타링(SantaRing)",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [{ url: "/images/santaring-og-1200x630.jpg", width: 1200, height: 630, alt: "산타링 산타할아버지" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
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
          <AppViewportShell>{children}</AppViewportShell>
        </SantaSessionProvider>
        </BusinessInfoProvider>
      </body>
    </html>
  );
}
