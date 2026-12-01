// Event model helpers and recurrence expansion.
//
// Event shape (as stored on disk):
// {
//   id, calendarId, title, location, description,
//   allDay: boolean,
//   start: ISO string for timed events, 'YYYY-MM-DD' for all-day events
//   end:   ISO string for timed events, 'YYYY-MM-DD' (exclusive) for all-day
//   recurrence: null | {
//     freq: 'daily' | 'weekly' | 'monthly' | 'yearly',
//     interval: number,            // every N days/weeks/months/years
//     byDay?: number[],            // weekly: weekdays (0 = Sunday)
//     monthlyMode?: 'day' | 'weekday',
//     nth?: 1 | 2 | 3 | 4 | -1,    // monthly 'weekday' mode (-1 = last)
//     until?: 'YYYY-MM-DD',        // inclusive last date
//     count?: number,              // total number of occurrences
//   },
//   exdates: string[],             // 'YYYY-MM-DD' keys of skipped occurrences
//   reminder: number | null,       // minutes before start
//   showAs: 'busy' | 'free' | 'tentative' | 'oof',
// }

import {
  addDays,
  dateKey,
  daysInMonth,
  diffDays,
  format,
  parseDateKey,
  startOfDay,
  startOfWeek,
} from './dates.js';

const MAX_ITERATIONS = 20000;

export function eventStart(ev) {
  return ev.allDay ? parseDateKey(ev.start) : new Date(ev.start);
}

export function eventEnd(ev) {
  return ev.allDay ? parseDateKey(ev.end) : new Date(ev.end);
}

/** Which occurrence of its weekday a date is within its month (1-4, or -1 for last). */
export function nthWeekdayOf(d) {
  const n = Math.ceil(d.getDate() / 7);
  const isLast = d.getDate() + 7 > daysInMonth(d.getFullYear(), d.getMonth());
  return { n, isLast };
}

/** The date of the nth `weekday` in a month, or null if it doesn't exist. */
export function nthWeekdayInMonth(year, month, weekday, nth) {
  if (nth === -1) {
    const last = new Date(year, month, daysInMonth(year, month));
    return addDays(last, -((last.getDay() - weekday + 7) % 7));
  }
  const first = new Date(year, month, 1);
  const offset = (weekday - first.getDay() + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  if (day > daysInMonth(year, month)) return null;
  return new Date(year, month, day);
}

/**
 * Yields candidate occurrence dates (local midnight) for a rule, in order,
 * starting at the series start. `skipToward` lets daily/weekly rules jump
 * ahead when there's no COUNT to honour.
 */
function* candidateDates(rule, seriesStart, skipToward, weekStartsOn) {
  const interval = Math.max(1, rule.interval || 1);
  const s0 = startOfDay(seriesStart);

  switch (rule.freq) {
    case 'daily': {
      let k = 0;
      if (skipToward) {
        k = Math.max(0, Math.floor(diffDays(s0, skipToward) / interval) - 1);
      }
      for (; ; k++) yield addDays(s0, k * interval);
    }
    case 'weekly': {
      const days = (rule.byDay && rule.byDay.length ? [...rule.byDay] : [s0.getDay()]).sort(
        (a, b) => ((a - weekStartsOn + 7) % 7) - ((b - weekStartsOn + 7) % 7),
      );
      const wk0 = startOfWeek(s0, weekStartsOn);
      let w = 0;
      if (skipToward) {
        w = Math.max(0, Math.floor(diffDays(wk0, skipToward) / 7 / interval) - 1);
      }
      for (; ; w++) {
        const base = addDays(wk0, w * 7 * interval);
        for (const d of days) {
          const date = addDays(base, (d - weekStartsOn + 7) % 7);
          if (date >= s0) yield date;
        }
      }
    }
    case 'monthly': {
      const weekdayMode = rule.monthlyMode === 'weekday';
      const weekday = rule.byDay && rule.byDay.length ? rule.byDay[0] : s0.getDay();
      const nth = rule.nth ?? nthWeekdayOf(s0).n;
      for (let m = 0; ; m++) {
        const total = s0.getMonth() + m * interval;
        const y = s0.getFullYear() + Math.floor(total / 12);
        const mo = total % 12;
        let date = null;
        if (weekdayMode) {
          date = nthWeekdayInMonth(y, mo, weekday, nth);
        } else if (s0.getDate() <= daysInMonth(y, mo)) {
          date = new Date(y, mo, s0.getDate());
        }
        if (date && date >= s0) yield date;
      }
    }
    case 'yearly': {
      for (let k = 0; ; k++) {
        const y = s0.getFullYear() + k * interval;
        if (s0.getDate() <= daysInMonth(y, s0.getMonth())) {
          yield new Date(y, s0.getMonth(), s0.getDate());
        }
      }
    }
    default:
      yield s0;
  }
}

/**
 * Expands an event into the occurrences that overlap [rangeStart, rangeEnd).
 * Returns objects: { id, event, start, end, allDay, key, recurring }.
 */
export function expandEvent(ev, rangeStart, rangeEnd, { weekStartsOn = 1 } = {}) {
  const start = eventStart(ev);
  const end = eventEnd(ev);
  const out = [];

  const overlaps = (s, e) =>
    e > s ? e > rangeStart && s < rangeEnd : s >= rangeStart && s < rangeEnd;

  const make = (s, e, key) => ({
    id: `${ev.id}::${key}`,
    event: ev,
    start: s,
    end: e,
    allDay: !!ev.allDay,
    key,
    recurring: !!ev.recurrence,
  });

  const rule = ev.recurrence;
  if (!rule) {
    if (overlaps(start, end)) out.push(make(start, end, dateKey(start)));
    return out;
  }

  const durationDays = Math.max(1, diffDays(start, end));
  const durationMs = end - start;
  const exdates = new Set(ev.exdates || []);
  const until = rule.until ? parseDateKey(rule.until) : null;
  const hasCount = Number.isFinite(rule.count) && rule.count > 0;

  // Without COUNT we can jump straight to (roughly) the visible range.
  const lookback = ev.allDay ? durationDays + 1 : Math.ceil(durationMs / 86400000) + 1;
  const skipToward = hasCount ? null : addDays(startOfDay(rangeStart), -lookback);

  let produced = 0;
  let iterations = 0;
  for (const date of candidateDates(rule, start, skipToward, weekStartsOn)) {
    if (++iterations > MAX_ITERATIONS) break;
    if (until && date > until) break;
    if (hasCount && produced >= rule.count) break;

    let s;
    let e;
    if (ev.allDay) {
      s = date;
      e = addDays(date, durationDays);
    } else {
      s = new Date(date);
      s.setHours(start.getHours(), start.getMinutes(), start.getSeconds(), 0);
      e = new Date(s.getTime() + durationMs);
    }
    if (s >= rangeEnd) break;
    produced++;

    const key = dateKey(date);
    if (exdates.has(key)) continue;
    if (overlaps(s, e)) out.push(make(s, e, key));
  }
  return out;
}

/** All occurrences of visible events in a range, sorted by start time. */
export function occurrencesInRange(events, visibleCalendarIds, rangeStart, rangeEnd, opts) {
  const out = [];
  for (const ev of events) {
    if (visibleCalendarIds && !visibleCalendarIds.has(ev.calendarId)) continue;
    out.push(...expandEvent(ev, rangeStart, rangeEnd, opts));
  }
  out.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  return out;
}

const ORDINALS = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', '-1': 'last' };

function weekdayName(d) {
  // 2023-01-01 was a Sunday.
  return format.weekdayLong(new Date(2023, 0, 1 + d));
}

function joinList(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Plain-English description, e.g. "Every 2 weeks on Monday and Wednesday". */
export function describeRecurrence(rule, start) {
  if (!rule) return '';
  const n = Math.max(1, rule.interval || 1);
  let text;
  switch (rule.freq) {
    case 'daily':
      text = n === 1 ? 'Every day' : `Every ${n} days`;
      break;
    case 'weekly': {
      const days = rule.byDay && rule.byDay.length ? rule.byDay : [start.getDay()];
      const sorted = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      const isWeekdays = sorted.length === 5 && [1, 2, 3, 4, 5].every((d) => sorted.includes(d));
      if (n === 1 && isWeekdays) {
        text = 'Every weekday';
      } else {
        text = `${n === 1 ? 'Every week' : `Every ${n} weeks`} on ${joinList(sorted.map(weekdayName))}`;
      }
      break;
    }
    case 'monthly': {
      const every = n === 1 ? 'every month' : `every ${n} months`;
      if (rule.monthlyMode === 'weekday') {
        const wd = rule.byDay && rule.byDay.length ? rule.byDay[0] : start.getDay();
        const nth = rule.nth ?? nthWeekdayOf(start).n;
        text = `On the ${ORDINALS[nth]} ${weekdayName(wd)} of ${every}`;
      } else {
        text = `On day ${start.getDate()} of ${every}`;
      }
      break;
    }
    case 'yearly':
      text = `${n === 1 ? 'Every year' : `Every ${n} years`} on ${format.dayMonth(start)}`;
      break;
    default:
      text = 'Repeats';
  }
  if (rule.until) text += `, until ${format.mediumDate(parseDateKey(rule.until))}`;
  else if (rule.count) text += `, ${rule.count} times`;
  return text;
}
