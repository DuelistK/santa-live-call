// 북극 우체국 '공식 크리스마스 소원장(위시리스트 카드)' 고해상도 이미지(1080x1350) HTML5 Canvas 생성 유틸리티

export interface WishlistCardPayload {
  childName: string;
  childAge?: string;
  wishes: string[];
  missionPromise: string;
  childNote?: string;
  dateLabel?: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export async function generateWishlistCardBlob(
  payload: WishlistCardPayload
): Promise<{ blob: Blob; dataUrl: string }> {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  // 1. 깊은 크리스마스 밤하늘 그라데이션
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#101E3F");
  bg.addColorStop(0.55, "#0A1124");
  bg.addColorStop(1, "#180C18");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const topGlow = ctx.createRadialGradient(W / 2, 210, 20, W / 2, 210, 480);
  topGlow.addColorStop(0, "rgba(223, 188, 104, 0.24)");
  topGlow.addColorStop(1, "rgba(10, 17, 36, 0)");
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, W, H);

  const botGlow = ctx.createRadialGradient(W / 2, H - 150, 30, W / 2, H - 150, 440);
  botGlow.addColorStop(0, "rgba(158, 27, 32, 0.28)");
  botGlow.addColorStop(1, "rgba(10, 17, 36, 0)");
  ctx.fillStyle = botGlow;
  ctx.fillRect(0, 0, W, H);

  // 눈송이·별빛 점묘
  ctx.fillStyle = "rgba(255, 245, 212, 0.65)";
  const stars = [
    [130, 145, 3], [940, 165, 2.5], [190, 320, 2], [900, 340, 3],
    [125, 680, 2], [955, 720, 2.5], [160, 1090, 2.5], [910, 1130, 3],
  ];
  for (const [sx, sy, sr] of stars) {
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. 더블 골드 프레임
  ctx.strokeStyle = "rgba(223, 188, 104, 0.7)";
  ctx.lineWidth = 3;
  ctx.strokeRect(50, 50, W - 100, H - 100);
  ctx.strokeStyle = "rgba(243, 220, 153, 0.28)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(68, 68, W - 136, H - 136);

  // 3. 상단 엠블럼 & 영문 헤더
  ctx.textAlign = "center";
  ctx.fillStyle = "#DFBC68";
  ctx.font = "700 22px -apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif";
  ctx.fillText("NORTH POLE OFFICIAL WISHLIST", W / 2, 134);

  try {
    const emblem = await loadImage("/images/santa-report-emblem.webp");
    const size = 190;
    const off = document.createElement("canvas");
    off.width = size;
    off.height = size;
    const octx = off.getContext("2d");
    if (octx) {
      octx.drawImage(emblem, 0, 0, size, size);
      octx.globalCompositeOperation = "destination-in";
      const mask = octx.createRadialGradient(size / 2, size / 2, size * 0.34, size / 2, size / 2, size * 0.5);
      mask.addColorStop(0, "rgba(0,0,0,1)");
      mask.addColorStop(1, "rgba(0,0,0,0)");
      octx.fillStyle = mask;
      octx.fillRect(0, 0, size, size);
      ctx.drawImage(off, (W - size) / 2, 155);
    }
  } catch {
    // 엠블럼 로드 실패 시 텍스트만 진행
  }

  // 4. 타이틀
  const nameLabel =
    payload.childName && payload.childName !== "우리 아이"
      ? `${payload.childName} 어린이의`
      : "우리 아이의";
  ctx.fillStyle = "#EDD18B";
  ctx.font = "700 32px -apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif";
  ctx.fillText(nameLabel, W / 2, 398);

  ctx.fillStyle = "#F7F2E7";
  ctx.font = "800 54px -apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif";
  ctx.fillText("크리스마스 소원장", W / 2, 464);

  // 구분선
  const divGrad = ctx.createLinearGradient(220, 498, W - 220, 498);
  divGrad.addColorStop(0, "rgba(223,188,104,0)");
  divGrad.addColorStop(0.5, "rgba(223,188,104,0.75)");
  divGrad.addColorStop(1, "rgba(223,188,104,0)");
  ctx.strokeStyle = divGrad;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(220, 498);
  ctx.lineTo(W - 220, 498);
  ctx.stroke();

  // 5. 소원 1~3순위 카드
  const cleanWishes = payload.wishes.map((w) => w.trim()).filter(Boolean).slice(0, 3);
  const rankLabels = ["1순위 소원", "2순위 소원", "3순위 소원"];
  const rankColors = ["#DFBC68", "#D8C59B", "#B9AE97"];
  let curY = 540;

  cleanWishes.forEach((wish, idx) => {
    const cardX = 115;
    const cardW = W - 230;
    const cardH = 122;

    drawRoundedRect(ctx, cardX, curY, cardW, cardH, 24);
    ctx.fillStyle = idx === 0 ? "rgba(223, 188, 104, 0.14)" : "rgba(255, 255, 255, 0.05)";
    ctx.fill();
    ctx.strokeStyle = idx === 0 ? "rgba(223, 188, 104, 0.65)" : "rgba(246, 232, 198, 0.18)";
    ctx.lineWidth = idx === 0 ? 2.5 : 1.5;
    ctx.stroke();

    // 순위 배지
    drawRoundedRect(ctx, cardX + 28, curY + 26, 152, 42, 21);
    ctx.fillStyle = idx === 0 ? "#DFBC68" : "rgba(223, 188, 104, 0.2)";
    ctx.fill();

    ctx.textAlign = "center";
    ctx.fillStyle = idx === 0 ? "#0A1120" : rankColors[idx];
    ctx.font = "800 22px -apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif";
    ctx.fillText(rankLabels[idx], cardX + 28 + 76, curY + 54);

    // 선물 텍스트
    ctx.textAlign = "left";
    ctx.fillStyle = "#F7F2E7";
    ctx.font = "700 34px -apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif";
    const clipped = wish.length > 20 ? `${wish.slice(0, 20)}...` : wish;
    ctx.fillText(clipped, cardX + 206, curY + 73);

    curY += cardH + 22;
  });

  // 6. 산타와의 약속 & 한마디 박스
  const noteBoxY = Math.max(curY + 12, 965);
  const noteBoxH = 185;
  drawRoundedRect(ctx, 115, noteBoxY, W - 230, noteBoxH, 24);
  ctx.fillStyle = "rgba(18, 28, 48, 0.9)";
  ctx.fill();
  ctx.strokeStyle = "rgba(223, 188, 104, 0.35)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#DFBC68";
  ctx.font = "700 22px -apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif";
  ctx.fillText("산타할아버지와의 착한 약속", W / 2, noteBoxY + 46);

  ctx.fillStyle = "#F7F2E7";
  ctx.font = "600 26px -apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif";
  const promiseLines = wrapText(ctx, payload.missionPromise, W - 310).slice(0, 2);
  promiseLines.forEach((line, i) => {
    ctx.fillText(line, W / 2, noteBoxY + 92 + i * 36);
  });

  if (payload.childNote?.trim()) {
    ctx.fillStyle = "#EDD18B";
    ctx.font = "500 22px -apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif";
    const memo = payload.childNote.trim();
    ctx.fillText(
      `"${memo.length > 34 ? `${memo.slice(0, 34)}...` : memo}"`,
      W / 2,
      noteBoxY + 162
    );
  }

  // 7. 하단 발급일 + 산타링 공식 워터마크 (자연스러운 가족방 바이럴)
  const dateText =
    payload.dateLabel ||
    new Date().toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" });
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(201, 193, 176, 0.85)";
  ctx.font = "500 21px -apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif";
  ctx.fillText(`북극 산타 우체국 접수 완료 · ${dateText}`, W / 2, H - 128);

  ctx.fillStyle = "#EDD18B";
  ctx.font = "700 24px -apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif";
  ctx.fillText("산타링 SantaRing  ·  santaring.app", W / 2, H - 88);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Failed to encode wishlist image"))),
      "image/png"
    );
  });
  const dataUrl = canvas.toDataURL("image/png");
  return { blob, dataUrl };
}
