// 관리자 전용: 체험단·CS 보상용 수동 이용권(통화 시간 · 산타 편지 · 특전) 지급 API
import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { adminGrantManualEntitlement } from "@/lib/payments/service";

const PRESETS: Record<
  string,
  { seconds: number; letters: number; premiumContent: boolean; letterThemeRank: number; label: string }
> = {
  "5m": { seconds: 300, letters: 1, premiumContent: false, letterThemeRank: 0, label: "5분권 프리셋" },
  "10m": { seconds: 600, letters: 2, premiumContent: true, letterThemeRank: 1, label: "10분권 프리셋" },
  "30m": { seconds: 1800, letters: 3, premiumContent: true, letterThemeRank: 2, label: "30분권 프리셋" },
};

export async function POST(req: NextRequest) {
  const adminCheck = verifyAdminRequest(req);
  if (!adminCheck.ok) {
    return NextResponse.json({ error: "ADMIN_UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      userLookup?: string;
      preset?: "5m" | "10m" | "30m" | "custom";
      seconds?: number;
      letters?: number;
      premiumContent?: boolean;
      letterThemeRank?: number;
      validityDays?: number;
      reason?: string;
    };

    const p = body.preset && PRESETS[body.preset] ? PRESETS[body.preset] : null;
    const seconds = p ? p.seconds : Number(body.seconds || 0);
    const letters = p ? p.letters : Number(body.letters || 0);
    const premiumContent = p ? p.premiumContent : Boolean(body.premiumContent);
    const letterThemeRank = p ? p.letterThemeRank : Number(body.letterThemeRank || 0);
    const reason =
      body.reason?.trim() || (p ? `관리자 수동 지급 (${p.label})` : "관리자 수동 이용권 지급");

    const result = await adminGrantManualEntitlement({
      userLookup: body.userLookup || "",
      seconds,
      letters,
      premiumContent,
      letterThemeRank,
      validityDays: body.validityDays || 90,
      reason,
      actorId: adminCheck.actorId,
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    const msg = err instanceof Error ? err.message : "ADMIN_GRANT_FAILED";
    const friendly: Record<string, string> = {
      USER_LOOKUP_REQUIRED: "대상 회원의 이메일 또는 사용자 ID를 입력해 주세요.",
      USER_NOT_FOUND: "해당 이메일 또는 사용자 ID의 회원을 찾을 수 없습니다. (먼저 회원가입이 필요합니다)",
      GRANT_AMOUNT_REQUIRED: "지급할 통화 시간, 편지 횟수 또는 프리미엄 특전을 지정해 주세요.",
    };
    return NextResponse.json(
      { error: friendly[msg] || msg, code: msg },
      { status: msg === "USER_NOT_FOUND" ? 404 : 400 }
    );
  }
}
