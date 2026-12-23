// 관리자(support@santaring.app) 메일 알림 발송 유틸리티 (Resend REST API 사용, 실패해도 본 요청을 막지 않음)

export interface RefundRequestEmailPayload {
  refundId: string;
  orderId: string;
  orderNo: string;
  productName: string;
  orderAmount: number;
  estimatedRefundAmount: number;
  unusedRatio: number;
  lateFeeApplied: boolean;
  reason: string;
  userEmail: string | null;
  userId: string;
  isTest: boolean;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatKstNow(): string {
  return new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
}

export async function notifyAdminRefundRequested(
  payload: RefundRequestEmailPayload
): Promise<{ sent: boolean; skipped?: string }> {
  const siteUrl = (
    process.env.BUSINESS_SITE_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    "https://santaring.app"
  ).replace(/\/$/, "");
  const adminUrl = `${siteUrl}/admin`;

  const pct = Math.round(payload.unusedRatio * 100);
  const tag = payload.isTest ? "[테스트] " : "";
  const subject = `${tag}[산타링] 환불 신청 접수 — ${payload.orderNo} (예상 ${payload.estimatedRefundAmount.toLocaleString("ko-KR")}원)`;

  const plainText = [
    `${tag}산타링 환불 신청이 접수되었습니다.`,
    "",
    `- 주문번호: ${payload.orderNo} (${payload.orderId})`,
    `- 상품명: ${payload.productName}`,
    `- 결제금액: ${payload.orderAmount.toLocaleString("ko-KR")}원`,
    `- 예상 환불액: ${payload.estimatedRefundAmount.toLocaleString("ko-KR")}원 (잔여 ${pct}%${payload.lateFeeApplied ? ", 7일 경과 10% 공제" : ""})`,
    `- 신청 사유: ${payload.reason || "(사유 미입력)"}`,
    `- 보호자 계정: ${payload.userEmail || payload.userId}`,
    `- 접수 시각(KST): ${formatKstNow()}`,
    "",
    `관리자 콘솔에서 사용 내역을 확인한 뒤 승인 또는 반려해 주세요:`,
    adminUrl,
  ].join("\n");

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; background: #0A1120; color: #F7F2E7; border-radius: 16px;">
      <p style="margin: 0 0 8px; font-size: 12px; font-weight: 700; color: #DFBC68; letter-spacing: 0.08em;">SANTARING ADMIN ALERT</p>
      <h2 style="margin: 0 0 16px; font-size: 20px; color: #F7F2E7;">${escapeHtml(tag)}환불 신청이 접수되었어요</h2>
      <div style="background: #121C30; border: 1px solid rgba(223,188,104,0.3); border-radius: 12px; padding: 16px; font-size: 13px; line-height: 1.8;">
        <div><strong style="color:#EDD18B;">주문번호:</strong> ${escapeHtml(payload.orderNo)}</div>
        <div><strong style="color:#EDD18B;">상품명:</strong> ${escapeHtml(payload.productName)}</div>
        <div><strong style="color:#EDD18B;">결제금액:</strong> ${payload.orderAmount.toLocaleString("ko-KR")}원</div>
        <div><strong style="color:#EDD18B;">예상 환불액:</strong> ${payload.estimatedRefundAmount.toLocaleString("ko-KR")}원 (잔여 ${pct}%${payload.lateFeeApplied ? ", 7일 경과 10% 공제" : ""})</div>
        <div><strong style="color:#EDD18B;">신청 사유:</strong> ${escapeHtml(payload.reason || "(사유 미입력)")}</div>
        <div><strong style="color:#EDD18B;">보호자 계정:</strong> ${escapeHtml(payload.userEmail || payload.userId)}</div>
        <div><strong style="color:#EDD18B;">접수 시각:</strong> ${escapeHtml(formatKstNow())}</div>
      </div>
      <div style="margin-top: 20px; text-align: center;">
        <a href="${escapeHtml(adminUrl)}" style="display: inline-block; padding: 12px 24px; border-radius: 999px; background: #DFBC68; color: #0A1120; font-weight: 700; font-size: 13px; text-decoration: none;">
          관리자 콘솔에서 검토 · 승인하기
        </a>
      </div>
    </div>
  `.trim();

  return sendAdminEmail({ subject, text: plainText, html, logLabel: `orderNo=${payload.orderNo}, refundId=${payload.refundId}` });
}

/** 산타(통화 서버)가 전화를 받지 않았을 때 관리자에게 알린다. 아이·보호자 정보는 넣지 않는다 */
export async function notifyAdminSantaNoAnswer(
  sessionId: string
): Promise<{ sent: boolean; skipped?: string }> {
  const text = [
    "산타가 전화를 받지 않아 통화가 시작되지 못했습니다. (통화 시간 미차감)",
    "",
    `- 통화 세션: ${sessionId}`,
    `- 발생 시각(KST): ${formatKstNow()}`,
    "",
    "통화 서버(LiveKit Agent)가 켜져 있는지, 음성·대화 AI 업체에 장애가 없는지 확인해 주세요.",
    "같은 문제가 이어지는 동안에는 메일을 다시 보내지 않습니다.",
  ].join("\n");
  return sendAdminEmail({
    subject: "[산타링] 산타가 전화를 받지 않습니다 — 통화 서버 확인 필요",
    text,
    html: `<pre style="font-family: sans-serif; white-space: pre-wrap;">${escapeHtml(text)}</pre>`,
    logLabel: `santa_no_answer, session=${sessionId}`,
  });
}

async function sendAdminEmail(params: {
  subject: string;
  text: string;
  html: string;
  logLabel: string;
}): Promise<{ sent: boolean; skipped?: string }> {
  const { subject, text, html, logLabel } = params;
  const toEmail = (process.env.ADMIN_NOTIFY_EMAIL || "support@santaring.app").trim();
  const resendKey = (process.env.RESEND_API_KEY || "").trim();
  const fromEmail = (
    process.env.ADMIN_NOTIFY_FROM || "SantaRing <onboarding@resend.dev>"
  ).trim();

  if (!resendKey || resendKey.startsWith("your_")) {
    console.warn(
      `[notifyAdmin] RESEND_API_KEY 미설정 — ${toEmail} 메일 알림 건너뜀 (${logLabel})`
    );
    return { sent: false, skipped: "RESEND_API_KEY_NOT_CONFIGURED" };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resendKey}`,
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [toEmail],
          subject,
          text,
          html,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        console.warn(`[notifyAdmin] Resend 메일 발송 실패: HTTP ${res.status} (to=${toEmail})`);
        return { sent: false, skipped: `HTTP_${res.status}` };
      }
      return { sent: true };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.warn(
      "[notifyAdmin] 메일 발송 예외:",
      err instanceof Error ? err.message : "unknown"
    );
    return { sent: false, skipped: "NETWORK_ERROR" };
  }
}
