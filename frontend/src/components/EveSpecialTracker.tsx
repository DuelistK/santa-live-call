"use client";
// 프리미엄 특전(10분 이상 이용권·예전 시즌 패스): 크리스마스 이브(12/24~25) 전용 실시간 산타 썰매 추적 화면

import React, { useEffect, useRef, useState } from "react";
import { Gift, Moon, Radio, Sparkles, Star } from "lucide-react";

const MIN = 60_000;

/** 12월 24일 또는 25일(기기 현지 시간)인지 */
export function isEveWindow(now: Date): boolean {
  return now.getMonth() === 11 && (now.getDate() === 24 || now.getDate() === 25);
}

/** 24일 0시를 기준으로 한 분 단위 시각표 */
const DEPART = 18 * 60; // 24일 18:00 썰매 출발
const ROUTE_END = 23 * 60; // 23:00 우리 동네 도착, 배달 시작
const DELIVERY_END = 30 * 60; // 25일 06:00 배달 완료
const TOTAL_GIFTS = 2_000_000_000;

const ROUTE_PATH = "M 28 42 C 80 8, 130 22, 160 64 S 236 146, 292 132";

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v));
}

function hhmm(minutesFromEve: number) {
  const m = ((minutesFromEve % (24 * 60)) + 24 * 60) % (24 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function buildStops(childName: string) {
  return [
    { at: DEPART, name: "북극 산타 마을 출발" },
    { at: DEPART + 60, name: "핀란드 로바니에미" },
    { at: DEPART + 120, name: "시베리아 오로라 하늘길" },
    { at: DEPART + 180, name: "몽골 초원 위" },
    { at: DEPART + 240, name: "대한민국 하늘 진입" },
    { at: DEPART + 270, name: childName ? `${childName} 어린이네 동네 상공` : "우리 동네 상공" },
    { at: ROUTE_END, name: "선물 배달 시작" },
  ];
}

function buildRadio(childName: string, giftHint: string) {
  const messages: { at: number; text: string }[] = [
    { at: 0, text: "드디어 크리스마스 이브! 북극 관제탑이 문을 열었어요." },
    { at: 8 * 60, text: "요정들이 마지막 선물 포장을 하고 있어요." },
    { at: 12 * 60, text: "루돌프가 당근 점심을 든든히 먹었어요." },
    { at: 15 * 60, text: "썰매 날개에 반짝이는 별가루를 뿌리는 중이에요." },
    { at: 17 * 60, text: "산타할아버지가 빨간 외투를 입고 장갑을 꼈어요." },
    { at: DEPART, text: "썰매 출발! 북극 하늘로 힘차게 날아올랐어요." },
    { at: DEPART + 60, text: "핀란드 로바니에미 통과. 루돌프 코 밝기 100%." },
    { at: DEPART + 120, text: "오로라 하늘길에서 바람을 타고 있어요." },
    {
      at: DEPART + 150,
      text: childName
        ? `${childName} 어린이의 착한 일 기록을 다시 확인했어요.`
        : "착한 어린이 명단을 다시 확인했어요.",
    },
    { at: DEPART + 180, text: "몽골 초원 위를 날고 있어요." },
    { at: DEPART + 210, text: "대한민국이 가까워졌어요. 이제 잠자리에 들 시간이에요." },
    { at: DEPART + 240, text: "대한민국 하늘에 들어왔어요." },
    {
      at: DEPART + 270,
      text: childName
        ? `${childName} 어린이네 동네 위를 빙글 돌고 있어요.`
        : "우리 동네 위를 빙글 돌고 있어요.",
    },
    { at: ROUTE_END, text: "선물 배달 시작! 깊이 잠든 집부터 조용히 찾아가요." },
    { at: 24 * 60, text: "메리 크리스마스! 북극 관제탑이 축하 종을 울렸어요." },
    { at: 27 * 60, text: "마지막 선물 상자를 내려놓고 있어요." },
    { at: DELIVERY_END, text: "배달 끝! 산타할아버지는 북극으로 돌아가요." },
    { at: DELIVERY_END + 2 * 60, text: "산타할아버지는 따뜻한 코코아를 마시며 쉬고 있어요." },
  ];
  const hint = giftHint.trim();
  if (hint && hint !== "크리스마스 깜짝 선물") {
    messages.push({ at: 10 * 60, text: `썰매 짐칸에 '${hint}' 선물 상자를 실었어요.` });
  }
  return messages.sort((a, b) => a.at - b.at);
}

export function EveSpecialTracker({
  now,
  childName,
  giftHint,
}: {
  now: Date;
  childName: string;
  giftHint: string;
}) {
  const pathRef = useRef<SVGPathElement>(null);
  const [pathLength, setPathLength] = useState(0);

  useEffect(() => {
    if (pathRef.current) setPathLength(pathRef.current.getTotalLength());
  }, []);

  const rawName = childName.trim();
  const name = rawName && rawName !== "우리 아이" ? rawName : "";
  const eveStart = new Date(now.getFullYear(), 11, 24, 0, 0, 0);
  const minutes = Math.floor((now.getTime() - eveStart.getTime()) / MIN);
  const phase = minutes < DEPART ? "preparing" : minutes < DELIVERY_END ? "flying" : "delivered";

  const routeProgress = clamp01((minutes - DEPART) / (ROUTE_END - DEPART));
  const giftProgress = clamp01((now.getTime() - eveStart.getTime() - DEPART * MIN) / ((DELIVERY_END - DEPART) * MIN));
  const easedGifts = giftProgress * giftProgress * (3 - 2 * giftProgress);
  const giftsDelivered = Math.floor(TOTAL_GIFTS * easedGifts);

  const stops = buildStops(name);
  const currentStop = [...stops].reverse().find((s) => minutes >= s.at);
  const radio = buildRadio(name, giftHint).filter((m) => m.at <= minutes).slice(-4).reverse();

  const pointAt = (fraction: number) => {
    if (!pathRef.current || pathLength === 0) return null;
    return pathRef.current.getPointAtLength(pathLength * clamp01(fraction));
  };
  // 배달을 마치면 썰매는 북극으로 돌아가 지도에서 사라진다
  const sleigh = phase === "delivered" ? null : pointAt(phase === "preparing" ? 0 : routeProgress);

  const departAt = new Date(eveStart.getTime() + DEPART * MIN);
  const untilDepart = Math.max(0, departAt.getTime() - now.getTime());
  const cdH = Math.floor(untilDepart / 3_600_000);
  const cdM = Math.floor((untilDepart % 3_600_000) / MIN);
  const cdS = Math.floor((untilDepart % MIN) / 1000);
  const loadingPercent = Math.round(clamp01(minutes / DEPART) * 100);

  const showSleepNudge = phase === "flying" && minutes >= DEPART + 180;

  return (
    <section className="rounded-[24px] bg-gradient-to-b from-[#1B2A4A] to-[#0D1628] border border-[#DFBC68]/60 p-4 space-y-4 shadow-xl">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0E1628] bg-[#DFBC68] px-2.5 py-1 rounded-full">
          <Star className="w-3 h-3" />
          <span>이브 스페셜 추적</span>
        </span>
        <span className="text-[11px] text-[#EDD18B] font-semibold">
          {phase === "preparing" ? "출발 준비 중" : phase === "flying" ? "실시간 비행 중" : "배달 완료"}
        </span>
      </div>

      {/* 이브 항로 지도 */}
      <div className="relative h-48 rounded-2xl bg-[#060C19] border border-white/10 overflow-hidden">
        <svg viewBox="0 0 320 180" className="w-full h-full">
          <defs>
            <linearGradient id="eveSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#14254A" />
              <stop offset="100%" stopColor="#060C19" />
            </linearGradient>
          </defs>
          <rect width="320" height="180" fill="url(#eveSky)" />
          {[
            [40, 20], [96, 34], [150, 14], [214, 28], [270, 18], [300, 60], [20, 110], [120, 150], [250, 90],
          ].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="1.2" fill="#F7F2E7" opacity={0.35 + (i % 3) * 0.2}>
              <animate attributeName="opacity" values="0.2;0.9;0.2" dur={`${2 + (i % 4)}s`} repeatCount="indefinite" />
            </circle>
          ))}
          <path ref={pathRef} d={ROUTE_PATH} fill="none" stroke="#DFBC68" strokeOpacity="0.3" strokeWidth="2" strokeDasharray="4 4" />
          {pathLength > 0 && phase !== "preparing" && (
            <path
              d={ROUTE_PATH}
              fill="none"
              stroke="#EDD18B"
              strokeWidth="2.5"
              strokeDasharray={`${pathLength * routeProgress} ${pathLength}`}
            />
          )}
          {stops.slice(0, -1).map((s) => {
            const p = pointAt((s.at - DEPART) / (ROUTE_END - DEPART));
            if (!p) return null;
            const passed = minutes >= s.at && phase !== "preparing";
            return <circle key={s.at} cx={p.x} cy={p.y} r="3" fill={passed ? "#EDD18B" : "#5B6478"} />;
          })}
          {sleigh && (
            <g transform={`translate(${sleigh.x}, ${sleigh.y})`}>
              <circle r="11" fill="#BF262E" fillOpacity="0.3">
                <animate attributeName="r" values="8;13;8" dur="1.6s" repeatCount="indefinite" />
              </circle>
              <circle r="5" fill="#FF6B6B" />
            </g>
          )}
          {(() => {
            const home = pointAt(1);
            return home ? <circle cx={home.x} cy={home.y} r="4.5" fill="#34D399" /> : null;
          })()}
          <text x="10" y="30" fill="#C9C1B0" fontSize="9">북극</text>
          <text x="306" y="118" textAnchor="end" fill="#A7F3D0" fontSize="9">
            {name ? `${name}네` : "우리 집"}
          </text>
        </svg>
        <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-[11px] bg-[#0A1120]/85 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/10">
          <span className="text-[#EDD18B] font-semibold truncate">
            {phase === "preparing" ? "북극 산타 마을 공방" : phase === "flying" ? currentStop?.name : "북극으로 돌아가는 중"}
          </span>
          <span className="font-mono text-[#F7F2E7] tabular-nums shrink-0">
            {String(now.getHours()).padStart(2, "0")}:{String(now.getMinutes()).padStart(2, "0")}
          </span>
        </div>
      </div>

      {phase === "preparing" && (
        <div className="rounded-xl bg-[#0A1120]/80 border border-white/10 p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#C9C1B0]">썰매 출발까지 (오후 6시)</span>
            <span className="font-mono font-bold text-[#F7F2E7] tabular-nums">
              {String(cdH).padStart(2, "0")}:{String(cdM).padStart(2, "0")}:{String(cdS).padStart(2, "0")}
            </span>
          </div>
          <div className="h-2 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full bg-[#DFBC68] transition-all" style={{ width: `${loadingPercent}%` }} />
          </div>
          <p className="text-[11px] text-[#C9C1B0]">선물 싣기 {loadingPercent}% 완료</p>
        </div>
      )}

      {phase !== "preparing" && (
        <div className="rounded-xl bg-[#0A1120]/80 border border-white/10 p-3 flex items-center gap-3">
          <Gift className="w-6 h-6 text-[#FF8A8A] shrink-0" />
          <div className="min-w-0">
            <div className="text-[10px] text-[#C9C1B0]">전 세계에 배달한 선물</div>
            <div className="text-base font-bold text-[#F7F2E7] tabular-nums">
              {giftsDelivered.toLocaleString("ko-KR")}개
            </div>
          </div>
        </div>
      )}

      {showSleepNudge && (
        <div className="rounded-xl bg-[#3B2F6B]/50 border border-[#A99BF0]/40 p-3 text-[11px] text-[#DCD6FF] flex items-start gap-2">
          <Moon className="w-4 h-4 shrink-0 mt-0.5" />
          <span>산타할아버지는 아이가 깊이 잠든 집에만 들어갈 수 있어요. 오늘은 일찍 자요!</span>
        </div>
      )}

      {phase === "delivered" && (
        <div className="rounded-xl bg-emerald-500/12 border border-emerald-400/35 p-3 space-y-1 text-xs text-emerald-100">
          <div className="font-bold inline-flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5" />
            <span>선물 배달 완료!</span>
          </div>
          <p className="text-[11px]">
            {name ? `${name} 어린이, ` : ""}트리 아래를 살펴보세요. 올해도 착한 어린이로 지내 줘서 고마워요.
          </p>
        </div>
      )}

      {/* 이브 비행 일정 */}
      {phase === "flying" && (
        <div className="space-y-1.5">
          {stops.map((s) => {
            const passed = minutes >= s.at;
            const active = currentStop?.at === s.at;
            return (
              <div
                key={s.at}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-[11px] ${
                  active
                    ? "bg-[#DFBC68]/15 border-[#DFBC68]/50 text-[#F7F2E7]"
                    : passed
                    ? "bg-[#0A1120]/60 border-white/[0.07] text-[#C9C1B0]"
                    : "bg-[#0A1120]/40 border-white/[0.05] text-[#8A8578]"
                }`}
              >
                <span className="font-mono tabular-nums shrink-0">{hhmm(s.at)}</span>
                <span className="flex-1 truncate">{s.name}</span>
                <span className="shrink-0">{active ? "지금" : passed ? "통과" : ""}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* 북극 관제탑 무전 */}
      <div className="space-y-1.5">
        <h3 className="text-[11px] font-bold text-[#EDD18B] inline-flex items-center gap-1">
          <Radio className="w-3.5 h-3.5" />
          <span>북극 관제탑 무전</span>
        </h3>
        {radio.map((m, i) => (
          <div
            key={`${m.at}-${i}`}
            className={`flex gap-2 text-[11px] px-3 py-2 rounded-xl ${
              i === 0 ? "bg-[#DFBC68]/12 text-[#F7F2E7]" : "bg-[#0A1120]/50 text-[#C9C1B0]"
            }`}
          >
            <span className="font-mono tabular-nums shrink-0 text-[#9B9384]">{hhmm(m.at)}</span>
            <span>{m.text}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
