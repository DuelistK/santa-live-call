// 만 14세 미만 아동 개인정보 처리에 대한 보호자(법정대리인) 동의 기록 조회·저장 (서버 전용)
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { generateId, getDb } from "@/lib/db";

/**
 * 동의 내용(항목·목적·업체)이 바뀌면 이 값을 올립니다. 올리면 모든 보호자에게 다시 동의를 받습니다.
 * 화면의 동의 문구(ParentGateModal)와 메일 템플릿(docs/AUTH_SETUP_GUIDE.md)도 함께 맞춥니다.
 */
export const GUARDIAN_CONSENT_VERSION = "2026-12-11";

/** 동의 표시 후 회원 이메일로 보낸 확인 코드를 입력받는 방식 (시행령 제17조의2 제1항 제7호로 운용) */
export const CONSENT_VERIFICATION_METHOD = "site_checkbox_email_code";

export async function hasGuardianConsent(userId: string): Promise<boolean> {
  const db = await getDb();
  const row = await db.queryOne<{ id: string }>(
    "SELECT id FROM guardian_consents WHERE user_id = $1 AND policy_version = $2 AND status = 'confirmed'",
    [userId, GUARDIAN_CONSENT_VERSION]
  );
  return Boolean(row);
}

/** 통화·편지 API가 동의 없는 요청에 돌려주는 응답 */
export function guardianConsentRequiredResponse(): NextResponse {
  return NextResponse.json(
    {
      error: "아이 정보를 처리하려면 보호자 동의가 한 번 필요해요.",
      code: "GUARDIAN_CONSENT_REQUIRED",
    },
    { status: 403 }
  );
}

/** 보호자가 항목별로 동의를 표시하고 확인 메일을 보낸 시점을 기록합니다 (이미 확인된 동의는 건드리지 않음). */
export async function recordConsentRequest(params: {
  userId: string;
  childDataConsent: boolean;
  overseasTransferConsent: boolean;
  emailSendResult: string;
}): Promise<void> {
  const db = await getDb();
  const sent = params.emailSendResult === "sent";
  await db.execute(
    `INSERT INTO guardian_consents
       (id, user_id, policy_version, child_data_consent, overseas_transfer_consent, verification_method,
        status, requested_at, email_sent_at, email_send_result)
     VALUES ($1, $2, $3, $4, $5, $6, 'pending', NOW(), $7::timestamptz, $8)
     ON CONFLICT (user_id, policy_version) DO UPDATE SET
       child_data_consent = EXCLUDED.child_data_consent,
       overseas_transfer_consent = EXCLUDED.overseas_transfer_consent,
       verification_method = EXCLUDED.verification_method,
       requested_at = EXCLUDED.requested_at,
       email_sent_at = EXCLUDED.email_sent_at,
       email_send_result = EXCLUDED.email_send_result
     WHERE guardian_consents.status = 'pending'`,
    [
      generateId("gc"),
      params.userId,
      GUARDIAN_CONSENT_VERSION,
      params.childDataConsent,
      params.overseasTransferConsent,
      CONSENT_VERIFICATION_METHOD,
      sent ? new Date().toISOString() : null,
      params.emailSendResult.slice(0, 80),
    ]
  );
}

/** 확인 코드가 맞으면 대기 중인 동의를 확인 완료로 바꿉니다. 동의 표시 기록이 없으면 false. */
export async function confirmConsent(userId: string, email: string): Promise<boolean> {
  const db = await getDb();
  const emailHash = crypto.createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  const result = await db.execute(
    `UPDATE guardian_consents
        SET status = 'confirmed', confirmed_at = NOW(), confirmed_email_sha256 = $3
      WHERE user_id = $1 AND policy_version = $2 AND status = 'pending'
        AND child_data_consent AND overseas_transfer_consent`,
    [userId, GUARDIAN_CONSENT_VERSION, emailHash]
  );
  return result.rowCount > 0;
}

/** 이메일을 가운데만 가려 화면에 보여 줍니다 (예: ab***@gmail.com). */
export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
}
