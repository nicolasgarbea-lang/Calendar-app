// Numbers for the Productivity page: focused time, pomodoros, to-dos done and
// time in calendar events, per day (or month) and per label.

import { addDays, addMonths, dateKey, startOfDay, startOfMonth } from './dates.js';
import { parseLabels } from './labels.js';
import { occurrencesInRange } from './recurrence.js';
import { todosFor } from './todos.js';

export const NO_LABEL = 'none';

/** Buckets covering [start, end): days, or months when `unit` is 'month'. */
export function buckets(start, end, unit) {
  const out = [];
  let cur = unit === 'month' ? startOfMonth(start) : startOfDay(start);
  while (cur < end) {
    const next = unit === 'month' ? addMonths(cur, 1) : addDays(cur, 1);
    out.push({ start: cur, end: next, key: dateKey(cur) });
    cur = next;
  }
  return out;
}

const minutesBetween = (a, b) => Math.max(0, (b - a) / 60000);

/**
 * @param {object} p { events, sessions, labels, start, end, unit: 'day'|'month', weekStartsOn }
 */
export function productivityStats({ events, sessions, labels, start, end, unit = 'day', weekStartsOn = 1 }) {
  const list = buckets(start, end, unit);
  const indexOf = (d) => list.findIndex((b) => d >= b.start && d < b.end);
  const rows = list.map((b) => ({ ...b, focus: new Map(), focusTotal: 0, pomodoros: 0, tasksDone: 0, tasksTotal: 0 }));

  const byLabel = new Map();
  const labelRow = (id) => {
    if (!byLabel.has(id)) byLabel.set(id, { id, focusMinutes: 0, eventMinutes: 0, tasksDone: 0, tasksTotal: 0 });
    return byLabel.get(id);
  };

  // Focus sessions (recorded when focus periods end).
  const inRange = (sessions || []).filter((s) => {
    const t = new Date(s.start);
    return t >= start && t < end;
  });
  const validIds = new Set((labels || []).map((l) => l.id));
  let focusMinutes = 0;
  let pomodoros = 0;
  for (const s of inRange) {
    const i = indexOf(new Date(s.start));
    if (i < 0) continue;
    // Labels deleted since the session count as "no label".
    const known = (s.target?.labelIds || []).filter((id) => validIds.has(id));
    const ids = known.length ? known : [NO_LABEL];
    const primary = ids[0];
    const row = rows[i];
    row.focus.set(primary, (row.focus.get(primary) || 0) + s.minutes);
    row.focusTotal += s.minutes;
    focusMinutes += s.minutes;
    if (s.completed) {
      row.pomodoros++;
      pomodoros++;
    }
    for (const id of ids) labelRow(id).focusMinutes += s.minutes;
  }

  // Calendar events: scheduled time and to-dos.
  let eventMinutes = 0;
  let tasksDone = 0;
  let tasksTotal = 0;
  for (const occ of occurrencesInRange(events, null, start, end, { weekStartsOn })) {
    const { labelIds } = parseLabels(occ.event.title, labels);
    const ids = labelIds.length ? labelIds : [NO_LABEL];
    if (!occ.allDay) {
      const mins = minutesBetween(occ.start < start ? start : occ.start, occ.end > end ? end : occ.end);
      eventMinutes += mins;
      for (const id of ids) labelRow(id).eventMinutes += mins;
    }
    const tasks = todosFor(occ.event, occ.key);
    if (!tasks.length) continue;
    const done = tasks.filter((t) => t.done).length;
    const i = indexOf(occ.start < start ? start : occ.start);
    if (i >= 0) {
      rows[i].tasksDone += done;
      rows[i].tasksTotal += tasks.length;
    }
    tasksDone += done;
    tasksTotal += tasks.length;
    for (const id of ids) {
      labelRow(id).tasksDone += done;
      labelRow(id).tasksTotal += tasks.length;
    }
  }

  // Labels in their defined order, then "no label".
  const order = [...(labels || []).map((l) => l.id), NO_LABEL];
  const labelRows = order.filter((id) => byLabel.has(id)).map((id) => byLabel.get(id));

  return {
    buckets: rows,
    totals: { focusMinutes, pomodoros, sessions: inRange.length, tasksDone, tasksTotal, eventMinutes },
    byLabel: labelRows,
    sessions: inRange.sort((a, b) => new Date(b.start) - new Date(a.start)),
  };
}

/** "2h 05m", "45m", "0m". */
export function formatDuration(minutes) {
  const m = Math.round(minutes);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h}h ${String(rest).padStart(2, '0')}m` : `${h}h`;
}
