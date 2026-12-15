"use client";
// 절제된 북극 밤하늘 배경 및 앤틱 브라스 산타 초상화 포털 공용 컴포넌트

import React from "react";

const SNOW_PARTICLES = [
  { left: "9%", size: 2.5, duration: "14s", delay: "0s", opacity: 0.45 },
  { left: "21%", size: 2, duration: "17s", delay: "2.5s", opacity: 0.35 },
  { left: "34%", size: 3, duration: "13s", delay: "1.2s", opacity: 0.5 },
  { left: "49%", size: 2, duration: "16s", delay: "3.8s", opacity: 0.35 },
  { left: "63%", size: 2.5, duration: "15s", delay: "0.7s", opacity: 0.45 },
  { left: "77%", size: 2, duration: "18s", delay: "2.9s", opacity: 0.38 },
  { left: "89%", size: 3, duration: "14.5s", delay: "1.8s", opacity: 0.48 },
  { left: "41%", size: 2, duration: "19s", delay: "5.2s", opacity: 0.3 },
];

export function NorthPoleBackdrop({
  intensity = "normal",
}: {
  intensity?: "normal" | "vivid";
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden z-0"
    >
      {/* 깊은 북극 밤하늘 그라데이션 */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#0E182D] via-[#0A1120] to-[#070C17]" />

      {/* 은은한 오로라 및 벽난로 잔광 (절제된 톤) */}
      <div
        className={`absolute -top-28 -left-16 w-72 h-64 rounded-full blur-[95px] animate-aurora-breathe ${
          intensity === "vivid" ? "bg-[#226B5B]/22" : "bg-[#226B5B]/14"
        }`}
      />
      <div
        className="absolute top-1/4 left-1/2 -translate-x-1/2 w-72 h-72 rounded-full bg-[#DFBC68]/[0.07] blur-[105px]"
      />
      <div className="absolute -bottom-24 left-1/2 -translate-x-1/2 w-80 h-56 rounded-full bg-[#8F1E24]/14 blur-[95px]" />

      {/* 조용히 내리는 눈송이 */}
      {SNOW_PARTICLES.map((flake, idx) => (
        <span
          key={idx}
          className="absolute top-0 rounded-full bg-[#F7F2E7] animate-snow-drift"
          style={{
            left: flake.left,
            width: `${flake.size}px`,
            height: `${flake.size}px`,
            opacity: flake.opacity,
            animationDuration: flake.duration,
            animationDelay: flake.delay,
          }}
        />
      ))}
    </div>
  );
}

/**
 * 홈 화면 및 발신 화면에서 사용하는 절제된 앤틱 브라스 산타 초상화 메달리온
 */
export function SantaSnowglobePortal({
  mode = "home",
  activePulse = false,
  size = "lg",
}: {
  mode?: "home" | "dialing";
  activePulse?: boolean;
  size?: "md" | "lg";
}) {
  const frameDim = size === "lg" ? "w-48 h-48" : "w-44 h-44";
  const outerRingDim = size === "lg" ? "w-56 h-56" : "w-52 h-52";

  return (
    <div className="relative flex items-center justify-center my-1">
      {/* 은은한 후면 촛불 반사광 */}
      <div className="pointer-events-none absolute w-56 h-56 rounded-full bg-[#DFBC68]/12 blur-[46px]" />

      {/* 발신 연결 시에만 회전하는 얇은 황금 궤도 */}
      {mode === "dialing" ? (
        <>
          <div className="pointer-events-none absolute w-[236px] h-[206px] rounded-[50%] border border-[#DFBC68]/35 animate-orbit-slow" />
          <div className="pointer-events-none absolute w-[206px] h-[236px] rounded-[50%] border border-[#F2DA9A]/20 animate-orbit-reverse" />
          {activePulse && (
            <div
              className="pointer-events-none absolute w-56 h-56 rounded-full border border-[#DFBC68]/30 animate-ping"
              style={{ animationDuration: "2.6s" }}
            />
          )}
        </>
      ) : (
        <div
          className={`pointer-events-none absolute ${outerRingDim} rounded-full border border-[#F6E8C6]/[0.12]`}
        />
      )}

      {/* 앤틱 브라스 단일 베젤 초상화 액자 */}
      <div
        className={`relative ${frameDim} rounded-full p-[3px] bg-gradient-to-b from-[#F2DA9A] via-[#C69E45] to-[#77581A] shadow-[0_22px_48px_-10px_rgba(0,0,0,0.75)]`}
      >
        <div className="relative w-full h-full rounded-full overflow-hidden bg-[#121C30]">
          <img
            src="/images/santa-portal-portrait.webp?v=2"
            alt="북극 공방의 산타할아버지"
            className="w-full h-full object-cover scale-[1.03] select-none"
            draggable={false}
          />
          <div className="pointer-events-none absolute inset-0 rounded-full bg-gradient-to-t from-[#0A1120]/30 via-transparent to-white/[0.08]" />
        </div>

        {/* 실시간 온라인 상태 표시 점 */}
        {mode === "home" && (
          <span
            title="북극 공방 연결 대기 중"
            className="absolute bottom-2.5 right-2.5 w-3.5 h-3.5 rounded-full bg-emerald-400 ring-4 ring-[#0A1120]"
          />
        )}
      </div>
    </div>
  );
}
