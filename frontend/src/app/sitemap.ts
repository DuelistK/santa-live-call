// 검색엔진에 제출하는 sitemap.xml (홈·상점·약관처럼 로그인 없이 보는 화면만)
import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/businessInfo";

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = getSiteUrl();
  return [
    { url: `${siteUrl}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${siteUrl}/store`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteUrl}/legal`, changeFrequency: "monthly", priority: 0.3 },
  ];
}
