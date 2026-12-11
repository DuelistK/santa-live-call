// 로그인·인증 후 이동할 경로를 같은 사이트의 안전한 상대 경로로만 제한 (제어문자·역슬래시 Open Redirect 차단)
export function safeNextPath(
  next: string | null | undefined,
  origin?: string,
  fallback = "/store/account"
): string {
  if (!next || typeof next !== "string") return fallback;
  // ASCII 제어문자(\t, \n, \r 등)나 역슬래시가 있으면 WHATWG URL 파싱 시 호스트로 해석될 수 있어 거부
  if (/[\x00-\x1f\x7f\\]/.test(next)) return fallback;

  let path = next;
  if (origin && next.startsWith(origin)) {
    path = next.slice(origin.length) || "/";
  }
  if (!path.startsWith("/") || path.startsWith("//")) return fallback;

  try {
    const parsed = new URL(path, "https://safe.local");
    if (parsed.origin !== "https://safe.local") return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
