// PWA 풀스크린 앱 모드 매니페스트 (홈 화면에 추가 시 브라우저 주소창 없이 전체 화면으로 실행)
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "산타링(SantaRing) - 산타와 실시간 영상통화",
    short_name: "산타링",
    description:
      "아이가 북극 산타할아버지와 실시간 영상통화하고 목소리 편지를 주고받는 크리스마스 앱",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#060B18",
    theme_color: "#0A1120",
    lang: "ko",
    icons: [
      {
        src: "/icon.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/images/pwa-icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/images/pwa-icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/apple-icon.png",
        sizes: "180x180",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
}
