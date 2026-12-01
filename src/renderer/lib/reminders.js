// Works out which reminders are due. Used by the background reminder service
// in the main process (and by the browser fallback in the UI).

import { occurrencesInRange } from './recurrence.js';

const MIN = 60 * 1000;

/**
 * Reminders whose fire time falls in (since, now], for events that are not over yet.
 * @returns {Array<{ occ, fireAt: number, lead: number }>} lead = minutes before start
 */
export function dueReminders(events, { since, now, weekStartsOn = 1 }) {
  const withReminder = events.filter((e) => Number.isFinite(e.reminder) && e.reminder >= 0);
  if (!withReminder.length || now <= since) return [];
  const maxLead = Math.max(...withReminder.map((e) => e.reminder));
  const occs = occurrencesInRange(withReminder, null, new Date(since), new Date(now + maxLead * MIN + 1), {
    weekStartsOn,
  });
  const out = [];
  for (const occ of occs) {
    const lead = occ.event.reminder;
    const fireAt = occ.start.getTime() - lead * MIN;
    if (fireAt <= since || fireAt > now) continue;
    const over = occ.end > occ.start ? occ.end.getTime() <= now : occ.start.getTime() < now - MIN;
    if (over) continue;
    out.push({ occ, fireAt, lead });
  }
  return out.sort((a, b) => a.fireAt - b.fireAt);
}

/** "In 15 minutes", "In 2 hours", "Starting now"... relative to `now`. */
export function startsIn(start, now) {
  const mins = Math.round((start.getTime() - now) / MIN);
  if (mins <= 0) return 'Starting now';
  if (mins < 60) return `In ${mins} minute${mins === 1 ? '' : 's'}`;
  const hours = Math.round(mins / 60);
  if (mins < 24 * 60) return `In ${hours} hour${hours === 1 ? '' : 's'}`;
  const days = Math.round(mins / (24 * 60));
  return `In ${days} day${days === 1 ? '' : 's'}`;
}

/** "15 minutes before", "1 hour before", "2 days before", "At time of event". */
export function reminderLabel(minutes) {
  if (minutes == null) return "Don't remind me";
  if (minutes === 0) return 'At time of event';
  const units = [
    [10080, 'week'],
    [1440, 'day'],
    [60, 'hour'],
    [1, 'minute'],
  ];
  for (const [size, name] of units) {
    if (minutes % size === 0) {
      const n = minutes / size;
      return `${n} ${name}${n === 1 ? '' : 's'} before`;
    }
  }
  return `${minutes} minutes before`;
}
