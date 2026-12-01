// Small, dependency-free date helpers. All functions work in the user's
// local time zone and never mutate their arguments.

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export function startOfDay(d) {
  const r = new Date(d);
  r.setHours(0, 0, 0, 0);
  return r;
}

export function addDays(d, n) {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

export function addMinutes(d, n) {
  return new Date(d.getTime() + n * MINUTE);
}

export function addMonths(d, n) {
  const r = new Date(d);
  const day = r.getDate();
  r.setDate(1);
  r.setMonth(r.getMonth() + n);
  r.setDate(Math.min(day, daysInMonth(r.getFullYear(), r.getMonth())));
  return r;
}

export function daysInMonth(year, month) {
  return new Date(year, month + 1, 0).getDate();
}

export function startOfWeek(d, weekStartsOn = 0) {
  const r = startOfDay(d);
  const diff = (r.getDay() - weekStartsOn + 7) % 7;
  return addDays(r, -diff);
}

export function startOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function isSameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** Whole calendar days between two dates (b - a), ignoring time and DST. */
export function diffDays(a, b) {
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ub - ua) / DAY);
}

const pad = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' for a local date. */
export function dateKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Parses 'YYYY-MM-DD' into a local Date at midnight. */
export function parseDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** 'HH:MM' (24h) for <input type="time">. */
export function timeValue(d) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Combines a 'YYYY-MM-DD' key and an 'HH:MM' value into a local Date. */
export function combine(key, time) {
  const d = parseDateKey(key);
  const [h, m] = (time || '00:00').split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d;
}

export function minutesIntoDay(d) {
  return d.getHours() * 60 + d.getMinutes();
}

/** Rounds a date to the nearest `step` minutes. */
export function roundToMinutes(d, step) {
  const ms = step * MINUTE;
  return new Date(Math.round(d.getTime() / ms) * ms);
}

export function ceilToMinutes(d, step) {
  const ms = step * MINUTE;
  return new Date(Math.ceil(d.getTime() / ms) * ms);
}

// ---------- Locale-aware formatting ----------

let is24h;
function uses24h() {
  if (is24h === undefined) {
    const hc = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle;
    is24h = hc === 'h23' || hc === 'h24';
  }
  return is24h;
}

const fmtCache = new Map();
function fmt(options) {
  const k = JSON.stringify(options);
  if (!fmtCache.has(k)) fmtCache.set(k, new Intl.DateTimeFormat(undefined, options));
  return fmtCache.get(k);
}

export const format = {
  time: (d) => fmt({ hour: 'numeric', minute: '2-digit' }).format(d),
  hour: (d) => (uses24h() ? fmt({ hour: '2-digit', minute: '2-digit' }) : fmt({ hour: 'numeric' })).format(d),
  weekdayShort: (d) => fmt({ weekday: 'short' }).format(d),
  weekdayLong: (d) => fmt({ weekday: 'long' }).format(d),
  weekdayNarrow: (d) => fmt({ weekday: 'narrow' }).format(d),
  monthYear: (d) => fmt({ month: 'long', year: 'numeric' }).format(d),
  monthShort: (d) => fmt({ month: 'short' }).format(d),
  monthLong: (d) => fmt({ month: 'long' }).format(d),
  dayMonth: (d) => fmt({ day: 'numeric', month: 'short' }).format(d),
  fullDate: (d) => fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d),
  mediumDate: (d) => fmt({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(d),
};

/** Human-readable range, e.g. "Tue, 1 Dec 2026 · 09:00 – 10:30". */
export function formatRange(start, end, allDay) {
  if (allDay) {
    const last = addDays(end, -1);
    if (isSameDay(start, last) || last < start) return `${format.mediumDate(start)} · All day`;
    return `${format.mediumDate(start)} – ${format.mediumDate(last)} · All day`;
  }
  if (isSameDay(start, end)) {
    return `${format.mediumDate(start)} · ${format.time(start)} – ${format.time(end)}`;
  }
  return `${format.mediumDate(start)} ${format.time(start)} – ${format.mediumDate(end)} ${format.time(end)}`;
}

/** First day of week for the user's locale (0 = Sunday), defaulting to Sunday. */
export function localeWeekStart() {
  try {
    const loc = new Intl.Locale(navigator.language);
    const info = loc.getWeekInfo ? loc.getWeekInfo() : loc.weekInfo;
    if (info && info.firstDay) return info.firstDay % 7;
  } catch {
    /* ignore */
  }
  return 0;
}
