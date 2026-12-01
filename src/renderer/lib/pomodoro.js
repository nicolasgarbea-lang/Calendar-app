// Pomodoro timer logic (pure functions, no DOM). The timer is a plain object
// that is saved with the app data, so a running session survives restarts.
//
// timer = {
//   status: 'idle' | 'running' | 'paused' | 'waiting',   waiting = next phase ready, not started
//   phase: 'work' | 'short' | 'long',
//   cycle: completed focus periods in this round (resets after a long break),
//   endsAt: ms timestamp (running), remainingMs: ms (paused / waiting),
//   workStartedAt, workFocusedMs, segmentStart: used to measure focused time,
//   target: { eventId, occurrenceKey, occurrenceId, title, labelIds } | { labelIds } | null,
// }

export const DEFAULT_POMODORO = {
  work: 25,
  short: 5,
  long: 15,
  longEvery: 4,
  autoStartBreaks: true,
  autoStartWork: false,
  sound: true,
};

const MIN = 60 * 1000;
/** Partial focus periods shorter than this aren't recorded. */
export const MIN_LOGGED_MS = MIN;

export function phaseLength(phase, cfg) {
  const c = { ...DEFAULT_POMODORO, ...cfg };
  const minutes = phase === 'work' ? c.work : phase === 'long' ? c.long : c.short;
  return Math.max(1, Number(minutes) || 1) * MIN;
}

export function idleTimer(target = null) {
  return {
    status: 'idle',
    phase: 'work',
    cycle: 0,
    endsAt: null,
    remainingMs: null,
    workStartedAt: null,
    workFocusedMs: 0,
    segmentStart: null,
    target,
  };
}

export function remainingMs(t, now, cfg) {
  if (t.status === 'running') return Math.max(0, t.endsAt - now);
  if (t.status === 'paused' || t.status === 'waiting') return t.remainingMs;
  return phaseLength(t.phase, cfg);
}

/** Focused time so far in the current focus period. */
function focusedSoFar(t, now) {
  if (t.phase !== 'work') return 0;
  return t.workFocusedMs + (t.status === 'running' && t.segmentStart != null ? now - t.segmentStart : 0);
}

function logFor(t, end, focusedMs, completed) {
  return {
    start: new Date(t.workStartedAt ?? end - focusedMs).toISOString(),
    end: new Date(end).toISOString(),
    minutes: Math.round((focusedMs / MIN) * 10) / 10,
    completed,
    target: t.target,
  };
}

/** Start (or resume) the timer. */
export function start(t, now, cfg) {
  if (t.status === 'running') return t;
  const length = t.status === 'idle' ? phaseLength(t.phase, cfg) : t.remainingMs ?? phaseLength(t.phase, cfg);
  return {
    ...t,
    status: 'running',
    endsAt: now + length,
    remainingMs: null,
    workStartedAt: t.phase === 'work' ? t.workStartedAt ?? now : null,
    segmentStart: t.phase === 'work' ? now : null,
  };
}

export function pause(t, now) {
  if (t.status !== 'running') return t;
  return {
    ...t,
    status: 'paused',
    remainingMs: Math.max(0, t.endsAt - now),
    endsAt: null,
    workFocusedMs: t.phase === 'work' ? t.workFocusedMs + (now - t.segmentStart) : 0,
    segmentStart: null,
  };
}

function nextPhase(t, completedWork, cfg) {
  const c = { ...DEFAULT_POMODORO, ...cfg };
  if (t.phase !== 'work') return { phase: 'work', cycle: t.phase === 'long' ? 0 : t.cycle };
  if (!completedWork) return { phase: 'short', cycle: t.cycle };
  const cycle = t.cycle + 1;
  return { phase: cycle % Math.max(1, c.longEvery) === 0 ? 'long' : 'short', cycle };
}

/** Moves into `phase`, starting it at `at` if `run`, otherwise waiting for the user. */
function enter(t, { phase, cycle }, at, run, cfg) {
  const base = { ...t, phase, cycle, workStartedAt: null, workFocusedMs: 0, segmentStart: null };
  if (run) {
    return {
      ...base,
      status: 'running',
      endsAt: at + phaseLength(phase, cfg),
      remainingMs: null,
      workStartedAt: phase === 'work' ? at : null,
      segmentStart: phase === 'work' ? at : null,
    };
  }
  return { ...base, status: 'waiting', endsAt: null, remainingMs: phaseLength(phase, cfg) };
}

/**
 * Processes phase ends up to `now`. Returns the new timer, focus periods to
 * record (`logs`), and phase changes to announce (`alerts`).
 */
export function advance(t, now, cfg) {
  const c = { ...DEFAULT_POMODORO, ...cfg };
  const logs = [];
  const alerts = [];
  let cur = t;
  let guard = 0;
  while (cur.status === 'running' && cur.endsAt <= now && guard++ < 100) {
    const at = cur.endsAt;
    const wasWork = cur.phase === 'work';
    if (wasWork) logs.push(logFor(cur, at, focusedSoFar(cur, at), true));
    const next = nextPhase(cur, wasWork, c);
    const run = next.phase === 'work' ? c.autoStartWork : c.autoStartBreaks;
    alerts.push({ ended: cur.phase, next: next.phase, at, autoStarted: run });
    cur = enter(cur, next, at, run, c);
  }
  return { timer: cur, logs, alerts };
}

/** Skips to the next phase. A skipped focus period doesn't count as a completed pomodoro. */
export function skip(t, now, cfg) {
  const logs = [];
  if (t.phase === 'work') {
    const focused = focusedSoFar(t, now);
    if (focused >= MIN_LOGGED_MS && t.workStartedAt != null) logs.push(logFor(t, now, focused, false));
  }
  const next = nextPhase(t, false, cfg);
  return { timer: enter(t, next, now, t.status === 'running', cfg), logs };
}

/** Stops the session. Focused time so far is recorded (if at least a minute). */
export function stop(t, now) {
  const logs = [];
  if (t.phase === 'work' && t.workStartedAt != null) {
    const focused = focusedSoFar(t, now);
    if (focused >= MIN_LOGGED_MS) logs.push(logFor(t, now, focused, false));
  }
  return { timer: idleTimer(t.target), logs };
}
