// 산타 편지 송수신 및 PostgreSQL 저장 API (사용자·아이 프로필별 데이터 격리 + 프리미엄 편지지 권한 검증)
import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getOrCreateSessionUser } from "@/lib/auth";
import { DatabaseError, generateId, getDb, lockUserForUpdate, runInTransaction } from "@/lib/db";
import { recomputeUserBalanceTx } from "@/lib/payments/service";
import { SantaLetterRecord } from "@/types/commerce";

function buildWarmSantaReply(childName: string, message: string): string {
  const safeName = childName && childName !== "우리 아이" ? childName : "착한 어린이";
  if (message.includes("선물") || message.includes("갖고") || message.includes("받고")) {
    return `호호호, 우리 ${safeName}가 보낸 정성스러운 편지를 북극 우체통에서 방금 받아 보았단다. 네가 적어준 소중한 소원은 할아버지의 황금 마법 수첩에 꾹꾹 눌러 적어두었어. 크리스마스까지 따뜻하고 건강하게 지내고 있거라!`;
  }
  if (message.includes("루돌프") || message.includes("썰매")) {
    return `허허허, ${safeName}야 안녕! 방금 편지를 읽어주니 루돌프가 반짝이는 코를 흔들며 아주 반가워하더구나. 눈 오는 밤하늘을 달려 꼭 만나러 갈 테니 기대하고 있으렴.`;
  }
  return `호호호, 사랑하는 ${safeName} 어린이에게. 네 따뜻한 마음이 담긴 편지 덕분에 북극 산타 마을이 포근해졌단다. 오늘도 씩씩하고 다정하게 지내는 모습을 할아버지가 늘 응원하고 있단다. 메리 크리스마스!`;
}

function toIso(val: unknown): string {
  return val instanceof Date ? val.toISOString() : String(val || "");
}

export async function GET(req: NextRequest) {
  try {
    const user = await getOrCreateSessionUser(req);
    const childProfileId = req.nextUrl.searchParams.get("childProfileId")?.trim();

    const balance = await runInTransaction(async (tx) => {
      await lockUserForUpdate(tx, user.id);
      return recomputeUserBalanceTx(tx, user.id);
    });

    const db = await getDb();
    const rows = childProfileId
      ? await db.query(
          "SELECT * FROM santa_letters WHERE user_id = $1 AND child_profile_id = $2 ORDER BY created_at DESC LIMIT 30",
          [user.id, childProfileId]
        )
      : await db.query(
          "SELECT * FROM santa_letters WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30",
          [user.id]
        );

    const letters: SantaLetterRecord[] = rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      childName: String(r.child_name),
      childAge: String(r.child_age),
      childMessage: String(r.child_message),
      santaReply: String(r.santa_reply),
      theme: String(r.theme || "classic"),
      isPremiumTheme: Boolean(r.is_premium_theme),
      createdAt: toIso(r.created_at),
    }));

    return attachSessionCookie(
      NextResponse.json({ letters, hasPremiumContent: balance.hasPremiumContent }),
      user
    );
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    console.error("GET /api/letters error:", err);
    return NextResponse.json({ error: "편지함 조회 실패" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getOrCreateSessionUser(req);

    const body = (await req.json()) as {
      childProfileId?: string;
      childName?: string;
      childAge?: string;
      childMessage?: string;
      theme?: string;
    };

    const childMessage = (body.childMessage || "").trim();
    if (!childMessage || childMessage.length > 500) {
      return attachSessionCookie(
        NextResponse.json(
          { error: "편지 내용을 1~500자 사이로 입력해 주세요." },
          { status: 400 }
        ),
        user
      );
    }

    const requestedTheme = body.theme || "classic";
    const isPremiumTheme = requestedTheme !== "classic";
    const childProfileId = (body.childProfileId || "default").slice(0, 64);

    const balance = await runInTransaction(async (tx) => {
      await lockUserForUpdate(tx, user.id);
      return recomputeUserBalanceTx(tx, user.id);
    });

    if (isPremiumTheme && !balance.hasPremiumContent) {
      return attachSessionCookie(
        NextResponse.json(
          {
            error:
              "선택하신 황금/오로라 편지지는 정기 구독 또는 시즌 패스 이용 시 사용할 수 있습니다.",
          },
          { status: 403 }
        ),
        user
      );
    }

    const childName = (body.childName || "우리 아이").trim();
    const childAge = (body.childAge || "6").trim();
    const santaReply = buildWarmSantaReply(childName, childMessage);
    const now = new Date().toISOString();
    const id = generateId("ltr");

    const db = await getDb();
    await db.execute(
      `INSERT INTO santa_letters (
         id, user_id, child_profile_id, child_name, child_age, child_message, santa_reply,
         theme, is_premium_theme, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        id,
        user.id,
        childProfileId,
        childName,
        childAge,
        childMessage,
        santaReply,
        requestedTheme,
        isPremiumTheme,
        now,
      ]
    );

    const letter: SantaLetterRecord = {
      id,
      userId: user.id,
      childName,
      childAge,
      childMessage,
      santaReply,
      theme: requestedTheme,
      isPremiumTheme,
      createdAt: now,
    };

    return attachSessionCookie(NextResponse.json({ ok: true, letter }, { status: 201 }), user);
  } catch (err) {
    if (err instanceof DatabaseError && err.isConnectionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    console.error("POST /api/letters error:", err);
    return NextResponse.json({ error: "편지 전송 실패" }, { status: 500 });
  }
}
