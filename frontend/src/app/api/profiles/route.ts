// 회원(보호자) 계정별 아이 프로필 · 비밀 산타 수첩 · 칭찬 별 도장 · 통화 리포트 다기기 동기화 API
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getExistingSessionUser, requireMember } from "@/lib/auth";
import { DatabaseError, getDb } from "@/lib/db";
import { DEFAULT_AVATAR_PROVIDER } from "@/lib/features";
import type {
  ChildProfile,
  GiftWishDetail,
  MissionPromiseStatus,
  SantaAvatarMode,
  SantaReportData,
  SecretSantaNote,
} from "@/types/santa";

const ALLOWED_AVATARS = new Set<SantaAvatarMode>(["anam", "simli", "hybrid", "loop"]);
const ALLOWED_CONFIDENCE = new Set<GiftWishDetail["confidence"]>(["high", "medium", "low"]);
const ALLOWED_PROMISE_STATUS = new Set<MissionPromiseStatus>([
  "committed",
  "hesitant",
  "not_discussed",
]);

function cleanStr(v: unknown, maxLen: number, fallback = ""): string {
  if (typeof v !== "string") return fallback;
  const cleaned = v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]+/g, " ").trim().slice(0, maxLen);
  return cleaned || fallback;
}

function sanitizeProfiles(raw: unknown): ChildProfile[] {
  if (!Array.isArray(raw)) return [];
  const out: ChildProfile[] = [];
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const id = cleanStr(obj.id, 60);
    if (!id) continue;

    const n = (obj.note && typeof obj.note === "object" ? obj.note : {}) as Record<string, unknown>;
    const avatarRaw = typeof n.avatarProvider === "string" ? (n.avatarProvider as SantaAvatarMode) : DEFAULT_AVATAR_PROVIDER;
    const note: SecretSantaNote = {
      childName: cleanStr(n.childName, 30, ""),
      childAge: cleanStr(n.childAge, 4, "6"),
      praise: cleanStr(n.praise, 200, "올해도 건강하고 밝게 자라며 친구들과 사이좋게 지낸 일"),
      mission: cleanStr(n.mission, 200, "밤에 일찍 잠자리에 들고 스스로 깨끗이 양치질하기"),
      giftHint: cleanStr(n.giftHint, 120, "크리스마스 깜짝 선물"),
      nextCallMemo: cleanStr(n.nextCallMemo, 160) || undefined,
      avatarProvider: ALLOWED_AVATARS.has(avatarRaw) ? avatarRaw : DEFAULT_AVATAR_PROVIDER,
    };

    const habitStamps = Array.isArray(obj.habitStamps)
      ? obj.habitStamps
          .slice(0, 20)
          .map((s) => cleanStr(s, 40))
          .filter(Boolean)
      : [];

    const reports: SantaReportData[] = Array.isArray(obj.reports)
      ? obj.reports
          .slice(-10)
          .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
          .map((r) => {
            const rawDetails = Array.isArray(r.giftDetails)
              ? r.giftDetails
                  .slice(0, 4)
                  .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === "object"))
                  .map((d, idx): GiftWishDetail => {
                    const confRaw = String(d.confidence || "medium") as GiftWishDetail["confidence"];
                    return {
                      name: cleanStr(d.name, 40),
                      priority: Math.max(1, Math.min(5, Math.floor(Number(d.priority) || idx + 1))),
                      confidence: ALLOWED_CONFIDENCE.has(confRaw) ? confRaw : "medium",
                      reason: cleanStr(d.reason, 160) || undefined,
                    };
                  })
                  .filter((d) => Boolean(d.name))
              : undefined;
            const promiseRaw = String(r.promiseStatus || "") as MissionPromiseStatus;
            return {
              id: cleanStr(r.id, 80, `rep-${Date.now()}`),
              createdAt: cleanStr(r.createdAt, 40, new Date().toISOString()),
              childName: cleanStr(r.childName, 30, "우리 아이"),
              callDurationSec: Math.max(0, Math.min(7200, Math.floor(Number(r.callDurationSec) || 0))),
              detectedGifts: Array.isArray(r.detectedGifts)
                ? r.detectedGifts.slice(0, 8).map((g) => cleanStr(g, 40)).filter(Boolean)
                : [],
              giftDetails: rawDetails && rawDetails.length > 0 ? rawDetails : undefined,
              childMood: cleanStr(r.childMood, 24) || undefined,
              childReactionTag: cleanStr(r.childReactionTag, 24) || undefined,
              promiseStatus: ALLOWED_PROMISE_STATUS.has(promiseRaw) ? promiseRaw : undefined,
              conversationSummary: cleanStr(r.conversationSummary, 600),
              missionPromise: cleanStr(r.missionPromise, 300),
              santaComment: cleanStr(r.santaComment, 400),
              highlightQuote: cleanStr(r.highlightQuote, 180) || undefined,
              nextCallHook: cleanStr(r.nextCallHook, 180) || undefined,
              aiEnhanced: typeof r.aiEnhanced === "boolean" ? r.aiEnhanced : undefined,
              transcript: Array.isArray(r.transcript)
                ? r.transcript
                    .slice(0, 60)
                    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === "object"))
                    .map((t, idx) => ({
                      id: cleanStr(t.id, 60, `t-${idx}`),
                      speaker: t.speaker === "child" ? "child" : "santa",
                      text: cleanStr(t.text, 400),
                      timestamp: cleanStr(t.timestamp, 16, "00:00"),
                    }))
                : [],
            };
          })
      : [];

    out.push({ id, note, habitStamps, reports });
  }
  return out;
}

function isMissingTableError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  const msg = err instanceof Error ? err.message : "";
  return code === "42P01" || msg.includes("user_child_profiles");
}

export async function GET(req: NextRequest) {
  try {
    const user = await getExistingSessionUser(req);
    if (!user?.isMember) {
      return NextResponse.json({ synced: false, profiles: null, activeProfileId: null, updatedAt: null });
    }

    const db = await getDb();
    const row = await db.queryOne<{
      profiles_json: unknown;
      active_profile_id: string | null;
      updated_at: string | Date;
    }>(
      "SELECT profiles_json, active_profile_id, updated_at FROM user_child_profiles WHERE user_id = $1",
      [user.id]
    );

    if (!row) {
      return attachSessionCookie(
        NextResponse.json({ synced: true, profiles: [], activeProfileId: null, updatedAt: null }),
        user
      );
    }

    const profiles = sanitizeProfiles(
      typeof row.profiles_json === "string" ? JSON.parse(row.profiles_json) : row.profiles_json
    );
    const updatedAt =
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at);

    return attachSessionCookie(
      NextResponse.json({
        synced: true,
        profiles,
        activeProfileId: row.active_profile_id ? String(row.active_profile_id) : null,
        updatedAt,
      }),
      user
    );
  } catch (err) {
    if (isMissingTableError(err)) {
      return NextResponse.json({ synced: false, pendingMigration: true, profiles: null });
    }
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    return NextResponse.json({ error: "PROFILE_SYNC_LOAD_FAILED" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const user = await getExistingSessionUser(req);
    const loginRequired = requireMember(user);
    if (loginRequired || !user) return loginRequired!;

    const body = (await req.json()) as {
      profiles?: unknown;
      activeProfileId?: unknown;
    };

    const profiles = sanitizeProfiles(body.profiles);
    if (profiles.length === 0) {
      return attachSessionCookie(
        NextResponse.json({ error: "저장할 프로필이 비어 있습니다." }, { status: 400 }),
        user
      );
    }

    const requestedActive = cleanStr(body.activeProfileId, 60);
    const activeProfileId = profiles.some((p) => p.id === requestedActive)
      ? requestedActive
      : profiles[0].id;
    const now = new Date().toISOString();

    const db = await getDb();
    await db.execute(
      `INSERT INTO user_child_profiles (user_id, profiles_json, active_profile_id, updated_at)
       VALUES ($1, $2::jsonb, $3, $4)
       ON CONFLICT (user_id) DO UPDATE SET
         profiles_json = EXCLUDED.profiles_json,
         active_profile_id = EXCLUDED.active_profile_id,
         updated_at = EXCLUDED.updated_at`,
      [user.id, JSON.stringify(profiles), activeProfileId, now]
    );

    return attachSessionCookie(
      NextResponse.json({ ok: true, synced: true, updatedAt: now }),
      user
    );
  } catch (err) {
    if (isMissingTableError(err)) {
      return NextResponse.json({ ok: false, synced: false, pendingMigration: true });
    }
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    return NextResponse.json({ error: "PROFILE_SYNC_SAVE_FAILED" }, { status: 500 });
  }
}
