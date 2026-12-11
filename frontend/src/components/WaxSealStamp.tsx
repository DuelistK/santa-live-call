// 비밀 수첩 봉인 화면의 밀랍 도장: 아이 이름 첫 글자 각인, 녹아 퍼진 가장자리, 북극 산타 우체국 소인 링, 금빛 가루
import React, { useId, useMemo } from "react";

// 밀랍이 녹아 퍼진 듯한 물결 가장자리 (매번 같은 모양이 나오도록 고정된 사인 합으로 만든다)
function buildWaxEdgePath(cx: number, cy: number, baseR: number): string {
  const steps = 96;
  const points: string[] = [];
  for (let i = 0; i < steps; i += 1) {
    const t = (i / steps) * Math.PI * 2;
    const r =
      baseR +
      3.2 * Math.sin(7 * t) +
      2.1 * Math.sin(11 * t + 1.3) +
      1.4 * Math.sin(17 * t + 0.4);
    points.push(`${(cx + r * Math.cos(t)).toFixed(2)},${(cy + r * Math.sin(t)).toFixed(2)}`);
  }
  return `M${points.join(" L")} Z`;
}

// 찍히는 순간 사방으로 튀는 금빛 가루 (x, y는 퍼지는 거리 px)
const GOLD_DUST = [
  { x: -62, y: -38, size: 5, delay: 0 },
  { x: 58, y: -46, size: 4, delay: 0.04 },
  { x: -70, y: 18, size: 4, delay: 0.02 },
  { x: 72, y: 24, size: 5, delay: 0.06 },
  { x: -30, y: 64, size: 3, delay: 0.03 },
  { x: 34, y: 66, size: 4, delay: 0.05 },
  { x: -8, y: -72, size: 3, delay: 0.01 },
  { x: 12, y: 74, size: 3, delay: 0.07 },
];

export function WaxSealStamp({ childName }: { childName: string }) {
  const uid = useId().replace(/:/g, "");
  const edgePath = useMemo(() => buildWaxEdgePath(100, 100, 82), []);
  const name = childName.trim();
  // 이름 첫 글자를 도장에 새긴다 (한글은 첫 음절, 영문은 대문자). 이름이 없으면 북극성
  const initial = name && name !== "우리 아이" ? Array.from(name)[0].toUpperCase() : "";
  const year = new Date().getFullYear();
  const postmarkText = `북극 산타 우체국 · ${year} 크리스마스 · 접수 완료 · `;

  return (
    <div className="relative mx-auto w-44 h-44">
      <div className="absolute inset-4 rounded-full bg-[#DFBC68]/20 blur-[28px]" />

      {/* 북극 산타 우체국 소인 링: 도장이 찍힌 뒤 나타난다 */}
      <svg
        viewBox="0 0 200 200"
        className="absolute inset-0 w-full h-full animate-postmark"
        aria-hidden="true"
      >
        <defs>
          <path id={`ring-${uid}`} d="M100,100 m-86,0 a86,86 0 1,1 172,0 a86,86 0 1,1 -172,0" />
        </defs>
        <circle cx="100" cy="100" r="97" fill="none" stroke="#EDD18B" strokeOpacity="0.55" strokeWidth="1" />
        <circle
          cx="100"
          cy="100"
          r="76"
          fill="none"
          stroke="#EDD18B"
          strokeOpacity="0.4"
          strokeWidth="0.8"
          strokeDasharray="2 3"
        />
        <text
          fill="#EDD18B"
          fontSize="10.5"
          fontWeight="700"
          letterSpacing="0.5"
          className="font-story"
        >
          <textPath href={`#ring-${uid}`} startOffset="0" textLength="535" lengthAdjust="spacing">
            {postmarkText}
          </textPath>
        </text>
      </svg>

      {/* 밀랍 도장 본체: 위에서 내려와 쿵 찍힌다 */}
      <div className="absolute inset-[17%] animate-wax-seal drop-shadow-[0_14px_22px_rgba(0,0,0,0.6)]">
        <svg viewBox="0 0 200 200" className="w-full h-full" role="img" aria-label="북극 산타 우체국 봉인 도장">
          <defs>
            <radialGradient id={`wax-${uid}`} cx="38%" cy="32%" r="75%">
              <stop offset="0%" stopColor="#E0434C" />
              <stop offset="45%" stopColor="#A81B23" />
              <stop offset="100%" stopColor="#5E0B11" />
            </radialGradient>
            <radialGradient id={`face-${uid}`} cx="50%" cy="40%" r="65%">
              <stop offset="0%" stopColor="#B4222A" />
              <stop offset="100%" stopColor="#7A1016" />
            </radialGradient>
            <linearGradient id={`gold-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F8E7B4" />
              <stop offset="55%" stopColor="#E3BE62" />
              <stop offset="100%" stopColor="#B38A2E" />
            </linearGradient>
          </defs>

          {/* 녹아 퍼진 바깥 밀랍 */}
          <path d={edgePath} fill={`url(#wax-${uid})`} />
          {/* 도장에 눌려 움푹 들어간 안쪽 면 */}
          <circle cx="100" cy="100" r="60" fill={`url(#face-${uid})`} />
          <circle cx="100" cy="100" r="60" fill="none" stroke="#4A080D" strokeOpacity="0.75" strokeWidth="4" />
          <circle cx="100" cy="101.5" r="57" fill="none" stroke="#FFB4A8" strokeOpacity="0.22" strokeWidth="1.2" />
          <circle
            cx="100"
            cy="100"
            r="51"
            fill="none"
            stroke={`url(#gold-${uid})`}
            strokeOpacity="0.7"
            strokeWidth="1"
            strokeDasharray="1.5 3.5"
          />

          {initial ? (
            <>
              {/* 눌린 그림자 위에 금박 글자를 올려 각인처럼 보이게 한다 */}
              <text
                x="100"
                y="102"
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="58"
                fontWeight="700"
                fill="#3E060B"
                fillOpacity="0.7"
                className="font-story"
              >
                {initial}
              </text>
              <text
                x="100"
                y="99"
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="58"
                fontWeight="700"
                fill={`url(#gold-${uid})`}
                className="font-story"
              >
                {initial}
              </text>
            </>
          ) : (
            <path
              d="M100 64 L109 91 L137 100 L109 109 L100 136 L91 109 L63 100 L91 91 Z"
              fill={`url(#gold-${uid})`}
              stroke="#3E060B"
              strokeOpacity="0.5"
              strokeWidth="1.5"
            />
          )}

          {/* 밀랍 광택 */}
          <ellipse cx="74" cy="62" rx="26" ry="11" fill="#FFFFFF" fillOpacity="0.16" transform="rotate(-28 74 62)" />
        </svg>
      </div>

      {/* 찍히는 순간 튀는 금빛 가루 */}
      {GOLD_DUST.map((dust, idx) => (
        <span
          key={idx}
          className="absolute left-1/2 top-1/2 rounded-full bg-[#F3DC99] shadow-[0_0_8px_rgba(243,220,153,0.9)] animate-gold-dust"
          style={
            {
              width: dust.size,
              height: dust.size,
              marginLeft: -dust.size / 2,
              marginTop: -dust.size / 2,
              animationDelay: `${0.38 + dust.delay}s`,
              "--dust-x": `${dust.x}px`,
              "--dust-y": `${dust.y}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
