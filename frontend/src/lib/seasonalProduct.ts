// 이브 특전(12/24~25)을 쓸 수 없는 시기에 상품 문구에서 이브·크리스마스 표현을 빼는 함수 (DB 값은 그대로 둔다)
import { isEvePerkUsable } from "@/lib/season";
import type { Product } from "@/types/commerce";

const EVE_PERK = /이브[^·.]*추적/;

export function withoutEndedEvePerk(product: Product, now: Date): Product {
  if (!product.productType.startsWith("one_time")) return product;
  if (isEvePerkUsable(now, product.validityDays || undefined)) return product;

  const dropDaysUntilChristmas = (text: string) => text.replace(/크리스마스까지 (?=하루|매일)/g, "");

  const description = dropDaysUntilChristmas(product.description)
    // "…편지지와 크리스마스 이브 스페셜 산타 추적을 특전으로" → "…편지지를 특전으로"
    .replace(/(와|과) (?:크리스마스 )?이브[^·.]*?추적을/g, (_, josa) => (josa === "와" ? "를" : "을"))
    .split(/(?<=\.)\s+/)
    .filter((sentence) => !EVE_PERK.test(sentence))
    .join(" ");

  const features = product.features
    .map((f) => dropDaysUntilChristmas(f).replace(/\s*·\s*(?:크리스마스 )?이브[^·]*추적/, ""))
    .filter((f) => !EVE_PERK.test(f));

  return { ...product, subtitle: dropDaysUntilChristmas(product.subtitle), description, features };
}
