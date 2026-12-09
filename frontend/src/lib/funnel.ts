// 가입·결제 흐름 이탈 측정에 쓰는 화면 단계 목록과 KST 날짜 계산 (브라우저·서버 공용)

/** 브라우저가 보고하는 화면 단계. 경로가 여럿 맞으면 위에서부터 첫 번째를 쓴다 */
export const FUNNEL_PAGE_STEPS = [
  { step: "checkout_view", label: "결제 화면", match: (p: string) => p.startsWith("/store/checkout") },
  { step: "store_view", label: "상점", match: (p: string) => p === "/store" },
  { step: "login_view", label: "로그인 화면", match: (p: string) => p.startsWith("/login") },
  { step: "call_view", label: "통화 화면", match: (p: string) => p.startsWith("/call") },
] as const;

export const FUNNEL_CLIENT_STEPS = ["visit", ...FUNNEL_PAGE_STEPS.map((s) => s.step)] as const;
export type FunnelClientStep = (typeof FUNNEL_CLIENT_STEPS)[number];

export function isFunnelClientStep(value: unknown): value is FunnelClientStep {
  return typeof value === "string" && (FUNNEL_CLIENT_STEPS as readonly string[]).includes(value);
}

/** 한국 시간 기준 날짜 (YYYY-MM-DD) */
export function kstDay(date = new Date()): string {
  return new Date(date.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
}
