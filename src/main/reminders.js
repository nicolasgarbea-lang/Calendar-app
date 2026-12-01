// Background reminder service: runs in the main process so native Windows
// notifications appear even when the app window is closed (app in the tray).

import { Notification } from 'electron';
import { dueReminders, startsIn } from '../renderer/lib/reminders.js';
import { parseLabels } from '../renderer/lib/labels.js';

const CHECK_EVERY_MS = 15 * 1000;
// On startup, also show reminders that came due in the last few minutes
// (e.g. while the computer was starting up), as long as the event isn't over.
const STARTUP_LOOKBACK_MS = 10 * 60 * 1000;

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

function describe(occ, now) {
  const when = occ.allDay
    ? `All day · ${dayFmt.format(occ.start)}`
    : `${timeFmt.format(occ.start)} – ${timeFmt.format(occ.end)}`;
  return [startsIn(occ.start, now), when, occ.event.location].filter(Boolean).join(' · ');
}

/**
 * @param {object} o
 *   getData(): current app data ({ events, settings }) or null
 *   iconPath: image shown in the notification
 *   onClick(occurrence): called when a notification is clicked
 *   onFired(info): called for every reminder shown
 */
export function startReminderService({ getData, iconPath, onClick, onFired }) {
  let since = Date.now() - STARTUP_LOOKBACK_MS;
  const fired = new Set();
  const live = new Set(); // keep references so click handlers aren't garbage-collected

  function show({ title, body, onclick }) {
    if (!Notification.isSupported()) return false;
    const n = new Notification({ title, body, icon: iconPath, silent: false, timeoutType: 'never' });
    live.add(n);
    const done = () => live.delete(n);
    n.on('click', () => {
      done();
      onclick?.();
    });
    n.on('close', done);
    n.on('failed', done);
    n.show();
    return true;
  }

  function check() {
    const data = getData();
    if (!data) return;
    const now = Date.now();
    const due = dueReminders(data.events || [], { since, now, weekStartsOn: data.settings?.weekStartsOn ?? 1 });
    since = now;
    for (const { occ, lead } of due) {
      const key = `${occ.id}|${lead}`;
      if (fired.has(key)) continue;
      fired.add(key);
      const info = {
        eventId: occ.event.id,
        occurrenceId: occ.id,
        title: parseLabels(occ.event.title, data.labels).cleanTitle || occ.event.title || '(No title)',
        body: describe(occ, now),
        start: occ.start.toISOString(),
      };
      show({ title: info.title, body: info.body, onclick: () => onClick(info) });
      onFired?.(info);
    }
  }

  const timer = setInterval(check, CHECK_EVERY_MS);
  check();

  return {
    check,
    stop: () => clearInterval(timer),
    test: () =>
      show({
        title: 'Notifications are working',
        body: 'This is how event reminders will look.',
        onclick: () => onClick(null),
      }),
    notify: (title, body) => show({ title, body, onclick: () => onClick(null) }),
  };
}
