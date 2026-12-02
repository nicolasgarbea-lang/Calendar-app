// Background reminder service: runs in the main process so reminders pop up
// even when the app window is closed (app in the tray). It works out which
// reminders are due and hands them to `onDue`; snoozed ones come back later.

import { dueReminders } from '../renderer/lib/reminders.js';
import { parseLabels } from '../renderer/lib/labels.js';

const CHECK_EVERY_MS = 15 * 1000;
// On startup, also show reminders that came due in the last few minutes
// (e.g. while the computer was starting up), as long as the event isn't over.
const STARTUP_LOOKBACK_MS = 10 * 60 * 1000;
const MIN = 60 * 1000;

/** What's shown for a reminder (also used to open the event when it's clicked). */
export function reminderInfo(occ, data) {
  const calendar = (data.calendars || []).find((c) => c.id === occ.event.calendarId);
  return {
    eventId: occ.event.id,
    occurrenceId: occ.id,
    title: parseLabels(occ.event.title, data.labels).cleanTitle || occ.event.title || '(No title)',
    start: occ.start.toISOString(),
    end: occ.end.toISOString(),
    allDay: !!occ.allDay,
    location: occ.event.location || '',
    color: calendar?.color || null,
  };
}

/**
 * @param {object} o
 *   getData(): current app data ({ events, calendars, labels, settings }) or null
 *   onDue(info): called for every reminder that comes due (or back from snooze)
 */
export function startReminderService({ getData, onDue }) {
  let since = Date.now() - STARTUP_LOOKBACK_MS;
  const fired = new Set();
  const snoozed = new Map(); // occurrenceId -> { at, info }
  const snoozeTimers = new Set();

  function check() {
    const data = getData();
    if (!data) return;
    const now = Date.now();

    for (const [id, s] of snoozed) {
      if (s.at > now) continue;
      snoozed.delete(id);
      // Drop it if the event was deleted in the meantime.
      if ((data.events || []).some((e) => e.id === s.info.eventId)) onDue(s.info);
    }

    const due = dueReminders(data.events || [], { since, now, weekStartsOn: data.settings?.weekStartsOn ?? 1 });
    since = now;
    for (const { occ, lead } of due) {
      const key = `${occ.id}|${lead}`;
      if (fired.has(key)) continue;
      fired.add(key);
      onDue(reminderInfo(occ, data));
    }
  }

  const timer = setInterval(check, CHECK_EVERY_MS);
  check();

  return {
    check,
    /** Shows the reminder again in `minutes`. */
    snooze(info, minutes) {
      snoozed.set(info.occurrenceId, { at: Date.now() + minutes * MIN, info });
      // Come back on time rather than at the next 15-second check.
      const t = setTimeout(() => {
        snoozeTimers.delete(t);
        check();
      }, minutes * MIN + 50);
      snoozeTimers.add(t);
    },
    stop() {
      clearInterval(timer);
      for (const t of snoozeTimers) clearTimeout(t);
      snoozeTimers.clear();
    },
  };
}
