// Alert sounds, synthesised with the Web Audio API so no audio files are needed.
// Played by the on-screen alert pop-up, and as previews in Settings.

/** Sounds you can pick for event reminders. */
export const REMINDER_SOUNDS = [
  { id: 'chime', name: 'Chime' },
  { id: 'bell', name: 'Bell' },
  { id: 'beep', name: 'Digital beep' },
  { id: 'none', name: 'None' },
];

export const DEFAULT_REMINDER_SOUND = 'chime';
export const DEFAULT_VOLUME = 80;

// Harmonics as [frequency ratio, relative level]. Higher ones fade faster.
const SOFT = [
  [1, 1],
  [2, 0.3],
  [3, 0.08],
];
const BELL = [
  [1, 1],
  [2.76, 0.5],
  [5.4, 0.25],
  [8.93, 0.12],
];

const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const A5 = 880;
const C6 = 1046.5;
const E6 = 1318.51;
const G6 = 1567.98;
const C7 = 2093;

/** Repeats a list of [time, freq, length] notes `times` times, `every` seconds apart. */
const repeat = (notes, times, every) =>
  Array.from({ length: times }, (_, i) => notes.map(([at, f, len]) => [at + i * every, f, len])).flat();

// notes: [start time (s), frequency (Hz), length (s)]
const PATTERNS = {
  chime: { partials: SOFT, level: 0.4, notes: repeat([[0, C6, 1.2], [0.16, E6, 1.2], [0.32, G6, 1.6]], 2, 1.3) },
  bell: { partials: BELL, level: 0.5, notes: [[0, A5, 2.6], [1.5, A5, 2.6]] },
  beep: { wave: 'square', level: 0.16, notes: repeat([[0, C7, 0.09], [0.16, C7, 0.09]], 3, 0.6) },
  // Focus timer: a calm falling phrase when a break starts, a rising one for focus.
  break: { partials: SOFT, level: 0.4, notes: [[0, G5, 1.0], [0.22, E5, 1.0], [0.44, C5, 1.6]] },
  focus: { partials: SOFT, level: 0.4, notes: [[0, C5, 0.8], [0.13, E5, 0.8], [0.26, G5, 0.8], [0.39, C6, 1.4]] },
};

export const SOUND_IDS = Object.keys(PATTERNS);

/** 0–100 → a valid volume (anything invalid becomes the default). */
export function clampVolume(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : DEFAULT_VOLUME;
}

/**
 * Schedules sound `id` on an audio context. Returns its length in seconds
 * (0 if there's nothing to play).
 */
export function scheduleSound(ctx, destination, id, volume = DEFAULT_VOLUME) {
  const p = PATTERNS[id];
  const level = clampVolume(volume) / 100;
  if (!p || level === 0) return 0;

  // Squared so the slider feels even to the ear; the compressor stops overlaps from clipping.
  const master = ctx.createGain();
  master.gain.value = level * level * p.level;
  const limiter = ctx.createDynamicsCompressor();
  master.connect(limiter).connect(destination);

  const t0 = ctx.currentTime + 0.05;
  let end = 0;
  for (const [at, freq, len] of p.notes) {
    const start = t0 + at;
    for (const [ratio, amp] of p.wave ? [[1, 1]] : p.partials) {
      const osc = ctx.createOscillator();
      osc.type = p.wave || 'sine';
      osc.frequency.value = freq * ratio;
      const gain = ctx.createGain();
      const length = p.wave ? len : len / Math.sqrt(ratio);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(amp, start + 0.008);
      if (p.wave) gain.gain.setValueAtTime(amp, start + length - 0.012); // flat beep
      gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
      osc.connect(gain).connect(master);
      osc.start(start);
      osc.stop(start + length + 0.05);
      end = Math.max(end, at + length);
    }
  }
  return end + 0.1;
}

/** Plays sound `id` at `volume` (0–100). Resolves when it has finished. */
export async function playSound(id, volume = DEFAULT_VOLUME) {
  if (typeof AudioContext === 'undefined' || !PATTERNS[id]) return;
  let ctx;
  try {
    ctx = new AudioContext();
    await ctx.resume().catch(() => {});
    const seconds = scheduleSound(ctx, ctx.destination, id, volume);
    await new Promise((resolve) => setTimeout(resolve, (seconds + 0.3) * 1000));
  } catch {
    /* audio not available */
  } finally {
    ctx?.close().catch(() => {});
  }
}
