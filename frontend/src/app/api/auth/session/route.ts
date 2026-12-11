// 현재 보호자의 로그인 상태 조회 API (회원 여부·이메일·로그인 기능 설정 여부)
import { NextRequest, NextResponse } from "next/server";
import { getExistingSessionUser } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { getPaymentProvider } from "@/lib/payments/policy";
import type { PGPaymentProvider } from "@/lib/payments/providers/pgProvider";
import { isSupabaseAuthConfigured } from "@/lib/supabaseAuth";
import { hasCurrentTermsAgreement } from "@/lib/terms";

export async function GET(req: NextRequest) {
  try {
    // 방문만으로 사용자가 생기지 않도록 기존 사용자만 조회 (없으면 비회원)
    const user = await getExistingSessionUser(req);
    const pgProvider = getPaymentProvider("pg") as PGPaymentProvider;
    const pgCustomerKey =
      user?.isMember && pgProvider.isConfigured() ? pgProvider.buildCustomerKey(user.id) : null;
    return NextResponse.json(
      {
        isMember: user?.isMember ?? false,
        email: user?.email ?? null,
        // 회원인데 현재 약관 버전에 동의한 기록이 없으면 false (결제 전에 약관 확인 화면으로 보냄)
        termsAgreed: user?.isMember ? await hasCurrentTermsAgreement(user.id) : false,
        authConfigured: isSupabaseAuthConfigured(),
        pgCustomerKey,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    return NextResponse.json({ error: "로그인 상태를 확인하지 못했어요." }, { status: 500 });
  }
}
