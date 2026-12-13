// 산타링(SantaRing) 시그니처 브랜드 사운드 (Web Audio API · 0KB 지연 · 북극 첼레스타 + 은방울 + 따뜻한 하프 여운)

let activeCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!activeCtx || activeCtx.state === "closed") {
    activeCtx = new AudioCtx();
  }
  return activeCtx;
}

/**
 * 첼레스타 / 오르골 음색 1음 합성 (기본음 + 2배/3배 결정질 배음 + 따뜻한 로우패스 감쇠)
 */
function scheduleCelestaNote(
  ctx: AudioContext,
  dest: AudioNode,
  freq: number,
  startAt: number,
  peakGain: number,
  decaySec: number
) {
  // 1) 순수한 기본음 (벨벳처럼 맑은 어택)
  const osc1 = ctx.createOscillator();
  const gain1 = ctx.createGain();
  osc1.type = "sine";
  osc1.frequency.setValueAtTime(freq, startAt);

  gain1.gain.setValueAtTime(0.0001, startAt);
  gain1.gain.linearRampToValueAtTime(peakGain, startAt + 0.014);
  gain1.gain.exponentialRampToValueAtTime(peakGain * 0.32, startAt + decaySec * 0.38);
  gain1.gain.exponentialRampToValueAtTime(0.0001, startAt + decaySec);

  osc1.connect(gain1);
  gain1.connect(dest);
  osc1.start(startAt);
  osc1.stop(startAt + decaySec + 0.05);

  // 2) 따뜻한 2배 옥타브 배음 (유리/오르골 반짝임)
  const osc2 = ctx.createOscillator();
  const gain2 = ctx.createGain();
  osc2.type = "triangle";
  osc2.frequency.setValueAtTime(freq * 2, startAt);

  gain2.gain.setValueAtTime(0.0001, startAt);
  gain2.gain.linearRampToValueAtTime(peakGain * 0.16, startAt + 0.01);
  gain2.gain.exponentialRampToValueAtTime(0.0001, startAt + decaySec * 0.45);

  osc2.connect(gain2);
  gain2.connect(dest);
  osc2.start(startAt);
  osc2.stop(startAt + decaySec * 0.5 + 0.04);

  // 3) 크리스탈 3배음 미세 핑 (어택 순간의 마법 같은 빛남)
  const osc3 = ctx.createOscillator();
  const gain3 = ctx.createGain();
  osc3.type = "sine";
  osc3.frequency.setValueAtTime(freq * 3.003, startAt);

  gain3.gain.setValueAtTime(0.0001, startAt);
  gain3.gain.linearRampToValueAtTime(peakGain * 0.055, startAt + 0.006);
  gain3.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.24);

  osc3.connect(gain3);
  gain3.connect(dest);
  osc3.start(startAt);
  osc3.stop(startAt + 0.28);
}

/**
 * 은방울(Sleigh Bell) 미세 반짝임 레이어 (차갑지 않고 포근하게 다듬은 고역 금속 배음)
 */
function scheduleSleighShimmer(
  ctx: AudioContext,
  dest: AudioNode,
  startAt: number,
  intensity = 1
) {
  const partials = [
    { f: 3136, g: 0.018, d: 0.36, o: 0 },
    { f: 4186, g: 0.015, d: 0.32, o: 0.025 },
    { f: 4698, g: 0.012, d: 0.28, o: 0.05 },
    { f: 5274, g: 0.011, d: 0.26, o: 0.08 },
    { f: 6272, g: 0.008, d: 0.22, o: 0.11 },
  ];

  for (const p of partials) {
    const t = startAt + p.o;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(p.f, t);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(p.g * intensity, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + p.d);

    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + p.d + 0.03);
  }
}

/**
 * 산타링 시그니처 사운드 재생 시도
 * - 반환값 `true`: 실제로 소리가 재생됨 (브라우저 오디오 잠금 해제 상태)
 * - 반환값 `false`: 브라우저 자동재생 정책으로 아직 대기 중 (사용자 탭 시 재호출 필요)
 */
export async function playSantaRingSignatureChime(): Promise<boolean> {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;

    if (ctx.state === "suspended") {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }

    if (ctx.state !== "running") {
      return false;
    }

    const now = ctx.currentTime + 0.02;

    // 마스터 버스 + 따뜻한 벨벳 로우패스 필터 (귀에 자극 없는 고급 사운드)
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.85, now);

    const warmthFilter = ctx.createBiquadFilter();
    warmthFilter.type = "lowpass";
    warmthFilter.frequency.setValueAtTime(5200, now);
    warmthFilter.Q.setValueAtTime(0.7, now);

    master.connect(warmthFilter);
    warmthFilter.connect(ctx.destination);

    // 1. 따뜻한 벽난로 저역 화음 패드 (F3 + C4 — 감동적인 포근함의 바닥)
    const padNotes = [174.61, 261.63];
    for (const freq of padNotes) {
      const padOsc = ctx.createOscillator();
      const padGain = ctx.createGain();
      padOsc.type = "sine";
      padOsc.frequency.setValueAtTime(freq, now);

      padGain.gain.setValueAtTime(0.0001, now);
      padGain.gain.linearRampToValueAtTime(0.032, now + 0.35);
      padGain.gain.setValueAtTime(0.032, now + 1.05);
      padGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.15);

      padOsc.connect(padGain);
      padGain.connect(master);
      padOsc.start(now);
      padOsc.stop(now + 2.2);
    }

    // 2. 첫 번째 북극 은방울 반짝임 (방울이 살짝 흔들리는 순간)
    scheduleSleighShimmer(ctx, master, now + 0.04, 0.85);

    // 3. 시그니처 5음 첼레스타 아르페지오 (F Major 9: F5 → A5 → C6 → G6 → F6)
    //    4번째 음(G6)의 동화적 여운이 5번째 음(F6)으로 따뜻하게 안착하며 감동을 남김
    const motif: Array<{ freq: number; offset: number; gain: number; decay: number }> = [
      { freq: 698.46, offset: 0.14, gain: 0.11, decay: 0.95 }, // F5
      { freq: 880.0, offset: 0.29, gain: 0.115, decay: 1.0 }, // A5
      { freq: 1046.5, offset: 0.44, gain: 0.125, decay: 1.15 }, // C6
      { freq: 1567.98, offset: 0.61, gain: 0.13, decay: 1.35 }, // G6 (마법 포인트)
      { freq: 1396.91, offset: 0.84, gain: 0.135, decay: 1.55 }, // F6 (따뜻한 여운)
    ];

    for (const n of motif) {
      scheduleCelestaNote(ctx, master, n.freq, now + n.offset, n.gain, n.decay);
    }

    // 4. 절정(G6~F6) 순간의 두 번째 은방울 울림 (황금 링 파동과 동기화)
    scheduleSleighShimmer(ctx, master, now + 0.62, 1.15);

    return true;
  } catch {
    return false;
  }
}
