// 크리스마스 전후로 달라지는 화면 문구를 정하는 한국 시간 기준 날짜 함수 (브라우저·서버 공용)

const DAY_MS = 86_400_000;
const KST_OFFSET_MS = 9 * 3600_000;

/** 크리스마스가 막 지난 시기(12/26~1/31)인지. 통화 서버 agent.py의 is_after_christmas와 같은 기준 */
export function isAfterChristmas(now: Date): boolean {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  const month = kst.getUTCMonth() + 1;
  return (month === 12 && kst.getUTCDate() >= 26) || month === 1;
}

/** 지금 산 이용권으로 이브 특전(12/24~25)을 쓸 수 있는지. 유효기간 안에 다음 이브가 있어야 한다 */
export function isEvePerkUsable(now: Date, validityDays = 90): boolean {
  const kstYear = new Date(now.getTime() + KST_OFFSET_MS).getUTCFullYear();
  // 12/24 00:00 KST ~ 12/26 00:00 KST
  const eveStart = Date.UTC(kstYear, 11, 24) - KST_OFFSET_MS;
  const eveEnd = eveStart + 2 * DAY_MS;
  return now.getTime() < eveEnd && now.getTime() + validityDays * DAY_MS >= eveStart;
}

/** 화면에서 쓰는 현재 시각. 개발 환경에서만 ?eveAt=2026-12-26T10:00 으로 다른 날짜를 미리 볼 수 있다 */
export function getPreviewableNow(): Date {
  if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
    const eveAt = new URLSearchParams(window.location.search).get("eveAt");
    const parsed = eveAt ? new Date(eveAt) : null;
    if (parsed && !Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}
