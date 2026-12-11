// 회원 가입 시 서비스 이용약관 동의·만 19세 이상 보호자 확인 기록을 조회·저장 (서버 전용)
import { NextResponse } from "next/server";
import { generateId, getDb } from "@/lib/db";

/**
 * 약관 버전. 회원에게 다시 동의를 받아야 할 만큼 약관이 바뀌면 이 값을 올립니다.
 * 올리면 모든 회원이 다음 로그인이나 결제 때 한 번 다시 동의합니다.
 */
export const TERMS_VERSION = "2026-12-11";

export type TermsAgreedVia = "signup_form" | "terms_page";

export async function hasCurrentTermsAgreement(userId: string): Promise<boolean> {
  const db = await getDb();
  const row = await db.queryOne<{ id: string }>(
    "SELECT id FROM terms_agreements WHERE user_id = $1 AND terms_version = $2",
    [userId, TERMS_VERSION]
  );
  return Boolean(row);
}

/** 동의를 기록합니다. 같은 버전에 이미 동의했다면 처음 기록을 그대로 둡니다. */
export async function recordTermsAgreement(params: {
  userId: string;
  agreedVia: TermsAgreedVia;
  agreedAt?: string;
}): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO terms_agreements (id, user_id, terms_version, adult_guardian_confirmed, agreed_via, agreed_at)
     VALUES ($1, $2, $3, TRUE, $4, COALESCE($5::timestamptz, NOW()))
     ON CONFLICT (user_id, terms_version) DO NOTHING`,
    [generateId("ta"), params.userId, TERMS_VERSION, params.agreedVia, params.agreedAt ?? null]
  );
}

/** 이메일 가입 화면에서 동의한 내용을 Supabase 사용자 정보에 실어 두었다가, 가입 인증 후 기록할 때 씁니다. */
export function termsAgreementFromMetadata(metadata: unknown): { agreedAt: string } | null {
  if (!metadata || typeof metadata !== "object") return null;
  const m = metadata as Record<string, unknown>;
  if (m.terms_version !== TERMS_VERSION || m.adult_guardian_confirmed !== true) return null;
  const agreedAt = typeof m.terms_agreed_at === "string" ? m.terms_agreed_at : "";
  return Number.isNaN(Date.parse(agreedAt)) ? null : { agreedAt };
}

/** 로그인 후 약관 확인 화면 주소 (확인 후 원래 가려던 곳으로 돌아감) */
export function termsPagePath(next: string): string {
  return `/login/terms?next=${encodeURIComponent(next)}`;
}

/** 결제 API가 약관 동의 기록이 없는 회원에게 돌려주는 응답 */
export function termsAgreementRequiredResponse(): NextResponse {
  return NextResponse.json(
    { error: "처음 한 번 이용약관 확인이 필요해요.", code: "TERMS_AGREEMENT_REQUIRED" },
    { status: 403 }
  );
}
