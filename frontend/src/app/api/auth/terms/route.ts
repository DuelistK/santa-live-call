// 로그인한 보호자 회원의 이용약관 동의·만 19세 이상 보호자 확인을 서버에 기록하는 API (약관 버전·동의 시각)
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getExistingSessionUser } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { recordTermsAgreement, TERMS_VERSION } from "@/lib/terms";

export async function POST(req: NextRequest) {
  try {
    const user = await getExistingSessionUser(req);
    if (!user?.isMember) {
      return NextResponse.json(
        { error: "로그인한 보호자만 동의할 수 있어요.", code: "LOGIN_REQUIRED" },
        { status: 401 }
      );
    }
    const body = (await req.json().catch(() => ({}))) as {
      adultGuardian?: boolean;
      agreeTerms?: boolean;
    };
    if (body.adultGuardian !== true || body.agreeTerms !== true) {
      return attachSessionCookie(
        NextResponse.json(
          { error: "만 19세 이상 보호자 확인과 이용약관 동의가 필요해요.", code: "TERMS_AGREEMENT_REQUIRED" },
          { status: 400 }
        ),
        user
      );
    }
    await recordTermsAgreement({ userId: user.id, agreedVia: "terms_page" });
    return attachSessionCookie(NextResponse.json({ ok: true, termsVersion: TERMS_VERSION }), user);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    console.error("POST /api/auth/terms error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "동의를 저장하지 못했어요." }, { status: 500 });
  }
}
