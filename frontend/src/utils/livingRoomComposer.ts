// 우리 집 거실 산타 방문 인증샷 브라우저 Canvas 합성 엔진
// 사진은 외부 서버나 AI API로 전송되지 않고 기기 내에서 100% 처리됨 (런타임 원가 0원)

export type SantaVisitPresetId = "tiptoe" | "shh" | "gifts";

export interface SantaVisitPreset {
  id: SantaVisitPresetId;
  label: string;
  shortLabel: string;
  desc: string;
  src: string;
  defaultScale: number; // 사진 세로 대비 기본 비율
  defaultX: number; // 0~1 (중심 X)
  defaultY: number; // 0~1 (바닥 발끝 Y)
  shadowWidthRatio: number;
  footprintsOffsetY: number;
}

export const SANTA_VISIT_PRESETS: SantaVisitPreset[] = [
  {
    id: "tiptoe",
    label: "살금살금 배달 산타",
    shortLabel: "배달 산타",
    desc: "선물 보따리를 메고 거실을 조용히 걷는 산타",
    src: "/images/santa-visit-tiptoe.webp",
    defaultScale: 0.62,
    defaultX: 0.54,
    defaultY: 0.9,
    shadowWidthRatio: 0.62,
    footprintsOffsetY: 0.015,
  },
  {
    id: "shh",
    label: "선물 놓으며 '쉿!' 산타",
    shortLabel: "'쉿!' 산타",
    desc: "트리 옆에 선물을 내려놓으며 비밀 신호를 보내는 산타",
    src: "/images/santa-visit-shh.webp",
    defaultScale: 0.5,
    defaultX: 0.52,
    defaultY: 0.9,
    shadowWidthRatio: 0.78,
    footprintsOffsetY: 0.01,
  },
  {
    id: "gifts",
    label: "다녀간 선물 보따리",
    shortLabel: "선물 보따리",
    desc: "산타가 두고 간 선물 상자와 'From Santa' 보따리",
    src: "/images/santa-visit-gifts.webp",
    defaultScale: 0.36,
    defaultX: 0.5,
    defaultY: 0.91,
    shadowWidthRatio: 0.88,
    footprintsOffsetY: 0.02,
  },
];

export interface LivingRoomCompositeOptions {
  presetId: SantaVisitPresetId;
  xRatio: number; // 0.05 ~ 0.95 (수평 중심)
  yRatio: number; // 0.25 ~ 0.98 (발끝/바닥 기준)
  scale: number; // 0.2 ~ 0.95 (배경 세로 대비 산타 높이)
  flipX: boolean;
  brightness: number; // 0.55 ~ 1.25 (야간 어두운 거실 맞춤)
  warmNightTone: number; // 0 ~ 1 (따뜻한 실내등/심야 색감 블렌딩)
  showFootprints: boolean; // 눈 발자국 + 금빛 요정 가루
  showCctvStamp: boolean; // 북극 심야 CCTV 스탬프
  childName: string;
  previewWatermark?: boolean; // 미구매자 무료 미리보기용 대각선 워터마크
}

const imageCache = new Map<string, HTMLImageElement>();

export function loadImageCached(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached);
  }
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      imageCache.set(src, img);
      resolve(img);
    };
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

export function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("이미지를 불러올 수 없어요."));
    };
    img.src = url;
  });
}

function drawSnowyBootPrint(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  angleRad: number,
  alpha: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angleRad);
  // 바닥 원근감 납작하게
  ctx.scale(1, 0.44);

  // 부드러운 흰 눈가루 테두리
  const grad = ctx.createRadialGradient(0, 0, size * 0.1, 0, 0, size * 0.9);
  grad.addColorStop(0, `rgba(255, 252, 245, ${alpha * 0.72})`);
  grad.addColorStop(0.55, `rgba(242, 248, 255, ${alpha * 0.42})`);
  grad.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.85, size * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();

  // 앞창 + 뒤꿈치 부츠 자국
  ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.65})`;
  ctx.beginPath();
  ctx.ellipse(size * 0.22, 0, size * 0.36, size * 0.23, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-size * 0.28, 0, size * 0.2, size * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawMagicSparkles(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number
) {
  // 결정적 시드로 매 렌더링마다 반짝임 위치가 흔들리지 않게 고정
  const offsets = [
    [-0.44, -0.78, 1.0],
    [-0.36, -0.52, 0.7],
    [-0.5, -0.24, 0.6],
    [0.42, -0.82, 0.95],
    [0.48, -0.54, 0.75],
    [0.36, -0.26, 0.65],
    [0.14, -0.94, 0.85],
    [-0.18, -0.9, 0.6],
    [0.54, -0.1, 0.55],
    [-0.54, -0.08, 0.55],
  ];

  ctx.save();
  offsets.forEach(([ox, oy, scale]) => {
    const sx = cx + ox * w;
    const sy = cy + oy * h;
    const r = Math.max(3, Math.min(w, h) * 0.022 * scale);

    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 2.8);
    glow.addColorStop(0, "rgba(255, 240, 195, 0.92)");
    glow.addColorStop(0.4, "rgba(223, 188, 104, 0.45)");
    glow.addColorStop(1, "rgba(223, 188, 104, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sx, sy, r * 2.8, 0, Math.PI * 2);
    ctx.fill();

    // 4각 별빛
    ctx.fillStyle = "rgba(255, 250, 232, 0.95)";
    ctx.beginPath();
    ctx.moveTo(sx, sy - r * 1.35);
    ctx.quadraticCurveTo(sx, sy, sx + r * 1.35, sy);
    ctx.quadraticCurveTo(sx, sy, sx, sy + r * 1.35);
    ctx.quadraticCurveTo(sx, sy, sx - r * 1.35, sy);
    ctx.quadraticCurveTo(sx, sy, sx, sy - r * 1.35);
    ctx.fill();
  });
  ctx.restore();
}

function drawCctvOverlay(
  ctx: CanvasRenderingContext2D,
  cw: number,
  ch: number,
  childName: string
) {
  ctx.save();

  // 심야 카메라 은은한 비네팅
  const vig = ctx.createRadialGradient(
    cw * 0.5,
    ch * 0.5,
    Math.min(cw, ch) * 0.34,
    cw * 0.5,
    ch * 0.5,
    Math.max(cw, ch) * 0.72
  );
  vig.addColorStop(0, "rgba(0, 0, 0, 0)");
  vig.addColorStop(1, "rgba(5, 10, 22, 0.46)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, cw, ch);

  const pad = Math.max(18, Math.round(Math.min(cw, ch) * 0.036));
  const cornerLen = Math.max(18, Math.round(Math.min(cw, ch) * 0.048));
  const strokeW = Math.max(2, Math.round(Math.min(cw, ch) * 0.0032));

  // 네 모서리 뷰파인더 프레임
  ctx.strokeStyle = "rgba(247, 242, 231, 0.65)";
  ctx.lineWidth = strokeW;
  const corners: [number, number, number, number][] = [
    [pad, pad, 1, 1],
    [cw - pad, pad, -1, 1],
    [pad, ch - pad, 1, -1],
    [cw - pad, ch - pad, -1, -1],
  ];
  corners.forEach(([x, y, dx, dy]) => {
    ctx.beginPath();
    ctx.moveTo(x + dx * cornerLen, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * cornerLen);
    ctx.stroke();
  });

  const fontSize = Math.max(13, Math.round(Math.min(cw, ch) * 0.028));
  ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,0.75)";
  ctx.shadowBlur = 6;

  // 좌상단 REC 표시
  const recX = pad + cornerLen * 0.38;
  const recY = pad + cornerLen * 0.52;
  ctx.fillStyle = "#EF4444";
  ctx.beginPath();
  ctx.arc(recX, recY, fontSize * 0.36, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
  ctx.textAlign = "left";
  ctx.fillText("REC  NORTH POLE CAM · 01", recX + fontSize * 0.72, recY + 1);

  // 좌하단 거실 라벨
  const cleanName = childName && childName !== "우리 아이" ? `${childName}네 거실` : "우리 집 거실";
  ctx.fillStyle = "rgba(237, 209, 139, 0.92)";
  ctx.font = `600 ${Math.round(fontSize * 0.92)}px -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.fillText(`★ ${cleanName} · SantaRing`, pad + cornerLen * 0.3, ch - pad - cornerLen * 0.45);

  // 우하단 크리스마스 심야 타임스탬프
  const year = new Date().getFullYear();
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
  ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  ctx.fillText(`${year}-12-25  02:14:38 AM`, cw - pad - cornerLen * 0.3, ch - pad - cornerLen * 0.45);

  ctx.restore();
}

function drawPreviewWatermark(ctx: CanvasRenderingContext2D, cw: number, ch: number) {
  ctx.save();
  ctx.translate(cw / 2, ch / 2);
  ctx.rotate(-Math.PI / 6);

  const fontSize = Math.max(18, Math.round(Math.min(cw, ch) * 0.044));
  ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(255, 248, 228, 0.24)";
  ctx.strokeStyle = "rgba(10, 17, 32, 0.22)";
  ctx.lineWidth = Math.max(2, Math.round(fontSize * 0.08));

  const stepX = fontSize * 10.5;
  const stepY = fontSize * 4.2;
  const diag = Math.hypot(cw, ch);
  for (let y = -diag; y <= diag; y += stepY) {
    for (let x = -diag; x <= diag; x += stepX) {
      const label = "SantaRing PREVIEW";
      ctx.strokeText(label, x, y);
      ctx.fillText(label, x, y);
    }
  }
  ctx.restore();
}

/**
 * 거실 사진 위에 투명 산타 이미지를 자연스럽게 합성해 대상 Canvas에 그린다.
 * (밝기·야간 조명 톤·바닥 접촉 그림자·눈 발자국·CCTV 스탬프 포함)
 */
export function renderLivingRoomComposite(
  canvas: HTMLCanvasElement,
  roomImg: HTMLImageElement,
  santaImg: HTMLImageElement,
  opts: LivingRoomCompositeOptions,
  maxEdge = 1600
) {
  const natW = roomImg.naturalWidth || roomImg.width || 1200;
  const natH = roomImg.naturalHeight || roomImg.height || 900;
  const downscale = Math.min(1, maxEdge / Math.max(natW, natH));
  const cw = Math.max(320, Math.round(natW * downscale));
  const ch = Math.max(240, Math.round(natH * downscale));

  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const preset =
    SANTA_VISIT_PRESETS.find((p) => p.id === opts.presetId) || SANTA_VISIT_PRESETS[0];

  // 1. 원본 거실 사진
  ctx.clearRect(0, 0, cw, ch);
  ctx.drawImage(roomImg, 0, 0, cw, ch);

  // 산타 크기·좌표 계산 (yRatio는 발끝 바닥 위치 기준)
  const sNatW = santaImg.naturalWidth || santaImg.width || 600;
  const sNatH = santaImg.naturalHeight || santaImg.height || 900;
  const drawH = Math.max(40, ch * opts.scale);
  const drawW = drawH * (sNatW / sNatH);
  const footX = cw * opts.xRatio;
  const footY = ch * opts.yRatio;
  const drawX = footX - drawW / 2;
  const drawY = footY - drawH;

  // 2. 바닥 눈 발자국 (옵션)
  if (opts.showFootprints) {
    const dir = opts.flipX ? -1 : 1;
    const stepSize = Math.max(16, drawW * 0.14);
    const baseY = footY + drawH * preset.footprintsOffsetY;
    drawSnowyBootPrint(ctx, footX - dir * drawW * 0.42, baseY + stepSize * 0.25, stepSize * 0.92, dir * 0.18, 0.72);
    drawSnowyBootPrint(ctx, footX - dir * drawW * 0.72, baseY + stepSize * 0.02, stepSize * 0.82, dir * -0.1, 0.56);
    drawSnowyBootPrint(ctx, footX - dir * drawW * 1.0, baseY + stepSize * 0.22, stepSize * 0.72, dir * 0.14, 0.4);
  }

  // 3. 바닥 접촉 그림자 (거실에 실제로 서 있는 듯한 핵심 디테일)
  ctx.save();
  const shadowRx = drawW * preset.shadowWidthRatio * 0.52;
  const shadowRy = Math.max(8, drawH * 0.048);
  const shadowY = footY - shadowRy * 0.35;
  const shadowAlpha = Math.min(0.62, 0.32 + (1.25 - opts.brightness) * 0.32);

  const contactGrad = ctx.createRadialGradient(
    footX,
    shadowY,
    shadowRx * 0.1,
    footX,
    shadowY,
    shadowRx
  );
  contactGrad.addColorStop(0, `rgba(8, 10, 18, ${shadowAlpha})`);
  contactGrad.addColorStop(0.55, `rgba(8, 10, 18, ${shadowAlpha * 0.48})`);
  contactGrad.addColorStop(1, "rgba(8, 10, 18, 0)");

  ctx.fillStyle = contactGrad;
  ctx.beginPath();
  ctx.ellipse(footX, shadowY, shadowRx, shadowRy, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 4. 오프스크린에서 산타 밝기·따뜻한 실내등 톤 보정 후 합성
  const off = document.createElement("canvas");
  off.width = Math.max(1, Math.round(drawW));
  off.height = Math.max(1, Math.round(drawH));
  const octx = off.getContext("2d");

  if (octx) {
    octx.save();
    if ("filter" in octx) {
      const sat = 0.88 + opts.brightness * 0.12;
      const contrast = 0.96 + (1 - opts.warmNightTone) * 0.04;
      octx.filter = `brightness(${opts.brightness.toFixed(2)}) saturate(${sat.toFixed(2)}) contrast(${contrast.toFixed(2)})`;
    }
    if (opts.flipX) {
      octx.translate(off.width, 0);
      octx.scale(-1, 1);
    }
    octx.drawImage(santaImg, 0, 0, off.width, off.height);
    octx.restore();

    // iOS 구형 Safari 등 ctx.filter 미지원 환경 보완 + 따뜻한 거실 야간 조명 블렌딩
    octx.save();
    octx.globalCompositeOperation = "source-atop";
    if (opts.brightness < 0.98) {
      const darkAlpha = Math.min(0.45, (1 - opts.brightness) * 0.65);
      octx.fillStyle = `rgba(12, 16, 28, ${darkAlpha.toFixed(3)})`;
      octx.fillRect(0, 0, off.width, off.height);
    }
    if (opts.warmNightTone > 0.02) {
      // 따뜻한 거실 스탠드·트리 조명 앰버 틴트
      octx.fillStyle = `rgba(255, 198, 128, ${(opts.warmNightTone * 0.22).toFixed(3)})`;
      octx.fillRect(0, 0, off.width, off.height);
    }
    // 하단 부츠 쪽을 살짝 어둡게 눌러 바닥과 자연스럽게 밀착
    const footShade = octx.createLinearGradient(0, off.height * 0.72, 0, off.height);
    footShade.addColorStop(0, "rgba(0, 0, 0, 0)");
    footShade.addColorStop(1, "rgba(10, 12, 20, 0.22)");
    octx.fillStyle = footShade;
    octx.fillRect(0, off.height * 0.72, off.width, off.height * 0.28);
    octx.restore();

    ctx.drawImage(off, drawX, drawY, drawW, drawH);
  } else {
    ctx.drawImage(santaImg, drawX, drawY, drawW, drawH);
  }

  // 5. 은은한 금빛 요정 가루 (눈 발자국 효과 ON일 때 함께 연출)
  if (opts.showFootprints) {
    drawMagicSparkles(ctx, footX, footY, drawW, drawH);
  }

  // 6. 북극 심야 CCTV 오버레이 (옵션)
  if (opts.showCctvStamp) {
    drawCctvOverlay(ctx, cw, ch, opts.childName);
  }

  // 7. 미구매자 미리보기 워터마크 (10분권 이상 구매 시 자동 제거)
  if (opts.previewWatermark) {
    drawPreviewWatermark(ctx, cw, ch);
  }
}

export async function exportLivingRoomCompositePng(
  roomImg: HTMLImageElement,
  santaImg: HTMLImageElement,
  opts: LivingRoomCompositeOptions
): Promise<{ blob: Blob; dataUrl: string }> {
  const outCanvas = document.createElement("canvas");
  renderLivingRoomComposite(outCanvas, roomImg, santaImg, opts, 1600);
  const dataUrl = outCanvas.toDataURL("image/png");
  const blob = await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("이미지 저장에 실패했어요."))),
      "image/png"
    );
  });
  return { blob, dataUrl };
}
