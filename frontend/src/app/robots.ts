// 검색엔진에 공개 화면만 수집하도록 알리는 robots.txt (관리자·API·통화·결제 화면 제외)
import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/businessInfo";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/api/", "/auth/", "/call", "/report", "/store/checkout", "/store/account"],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
