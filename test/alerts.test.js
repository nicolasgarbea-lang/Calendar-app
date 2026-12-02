process.env.TZ = 'Europe/Paris';

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { focusAlert, reminderAlert, sanitizeFocusAlert, snoozeLabel, AUTO_CLOSE_MS } from '../src/renderer/lib/alerts.js';
import { startsIn } from '../src/renderer/lib/reminders.js';
import { clampVolume, DEFAULT_VOLUME, REMINDER_SOUNDS, SOUND_IDS } from '../src/renderer/lib/sounds.js';
import { startReminderService } from '../src/main/reminders.js';

const local = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min);
const MIN = 60 * 1000;
const cfg = { work: 25, short: 5, long: 15, longEvery: 4 };

test('focus alert when a break starts by itself', () => {
  const a = focusAlert({ ended: 'work', next: 'short', autoStarted: true, at: 1000 }, cfg, { title: 'Essay' });
  assert.equal(a.tone, 'break');
  assert.equal(a.title, 'Focus session complete');
  assert.equal(a.body, 'Your 5-minute break has started.');
  assert.equal(a.meta, 'Working on Essay');
  assert.equal(a.endsAt, 1000 + 5 * MIN);
  assert.equal(a.autoCloseMs, AUTO_CLOSE_MS);
  assert.deepEqual(a.actions.map((x) => x.id), ['skip', 'dismiss']);
});

test('focus alert when a long break waits to be started', () => {
  const a = focusAlert({ ended: 'work', next: 'long', autoStarted: false, at: 0 }, cfg);
  assert.equal(a.body, 'Time for a 15-minute long break.');
  assert.equal(a.endsAt, null);
  assert.equal(a.autoCloseMs, null); // stays until you press something
  assert.deepEqual(a.actions.map((x) => x.id), ['skip', 'start']);
  assert.equal(a.actions.find((x) => x.primary).label, 'Start break');
  assert.equal(a.meta, '');
});

test("focus alert when a break is over", () => {
  const waiting = focusAlert({ ended: 'short', next: 'work', autoStarted: false, at: 0 }, cfg);
  assert.equal(waiting.tone, 'work');
  assert.equal(waiting.title, "Break's over");
  assert.deepEqual(waiting.actions.map((x) => x.id), ['dismiss', 'start']);
  const auto = focusAlert({ ended: 'long', next: 'work', autoStarted: true, at: 0 }, cfg);
  assert.equal(auto.body, 'Your next 25-minute focus session has started.');
  assert.equal(auto.endsAt, 25 * MIN);
});

test('focus alerts from the window are checked before they are shown', () => {
  assert.equal(sanitizeFocusAlert(null), null);
  assert.equal(sanitizeFocusAlert({ body: 'no title' }), null);
  const a = sanitizeFocusAlert({
    id: 'something-else',
    kind: 'reminder',
    tone: 'party',
    title: 'x'.repeat(500),
    actions: [{ id: 'start', label: 'Go', primary: true }, { id: 'delete-everything', label: 'Bad' }, null],
    endsAt: 'soon',
    autoCloseMs: -5,
  });
  assert.equal(a.id, 'focus');
  assert.equal(a.kind, 'focus');
  assert.equal(a.tone, 'work');
  assert.equal(a.title.length, 120);
  assert.deepEqual(a.actions, [{ id: 'start', label: 'Go', primary: true }]);
  assert.equal(a.endsAt, null);
  assert.equal(a.autoCloseMs, null);
});

test('reminder cards and snooze labels', () => {
  const card = reminderAlert({
    occurrenceId: 'e1@2026-12-01',
    title: 'Standup',
    start: '2026-12-01T09:00:00.000Z',
    end: '2026-12-01T09:15:00.000Z',
    allDay: false,
    location: 'Room 4',
    color: '#038387',
  });
  assert.equal(card.id, 'reminder:e1@2026-12-01');
  assert.equal(card.start, Date.parse('2026-12-01T09:00:00.000Z'));
  assert.equal(card.location, 'Room 4');
  assert.deepEqual([5, 30, 60, 120].map(snoozeLabel), ['5 min', '30 min', '1 hour', '2 hours']);
});

test('relative times after the start (snoozed reminders)', () => {
  const start = local(2026, 12, 1, 10);
  assert.equal(startsIn(start, start.getTime() + 5 * MIN), 'Started 5 minutes ago');
  assert.equal(startsIn(start, start.getTime() + 1 * MIN), 'Started 1 minute ago');
  assert.equal(startsIn(start, start.getTime() + 2 * 60 * MIN), 'Started 2 hours ago');
  assert.equal(startsIn(start, start.getTime() + 20 * 1000), 'Starting now');
});

test('sound settings', () => {
  assert.equal(clampVolume(150), 100);
  assert.equal(clampVolume(-3), 0);
  assert.equal(clampVolume('abc'), DEFAULT_VOLUME);
  // Every reminder sound (except "None") can be played.
  for (const s of REMINDER_SOUNDS) if (s.id !== 'none') assert.ok(SOUND_IDS.includes(s.id), s.id);
  assert.ok(SOUND_IDS.includes('break') && SOUND_IDS.includes('focus'));
});

test('reminder service fires once, and again after a snooze', (t) => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: local(2026, 12, 1, 9, 30).getTime() });
  t.after(() => mock.timers.reset());

  const data = {
    calendars: [{ id: 'c1', color: '#038387' }],
    labels: [{ id: 'l1', name: 'work' }],
    events: [
      {
        id: 'e1',
        calendarId: 'c1',
        title: 'Standup @work',
        location: 'Room 4',
        start: local(2026, 12, 1, 10).toISOString(),
        end: local(2026, 12, 1, 10, 15).toISOString(),
        allDay: false,
        recurrence: null,
        exdates: [],
        reminder: 15,
      },
    ],
    settings: { weekStartsOn: 1 },
  };
  const shown = [];
  const service = startReminderService({ getData: () => data, onDue: (info) => shown.push({ at: Date.now(), info }) });
  t.after(() => service.stop());

  assert.equal(shown.length, 0); // due at 09:45
  mock.timers.tick(15 * MIN + 15 * 1000);
  assert.equal(shown.length, 1);
  const info = shown[0].info;
  assert.equal(info.title, 'Standup'); // @labels are left out
  assert.equal(info.color, '#038387');
  assert.equal(info.location, 'Room 4');

  // Further checks don't repeat it...
  mock.timers.tick(2 * MIN);
  assert.equal(shown.length, 1);

  // ...but a snooze brings it back after the chosen time.
  service.snooze(info, 5);
  mock.timers.tick(5 * MIN - 1000);
  assert.equal(shown.length, 1);
  mock.timers.tick(1000);
  assert.equal(shown.length, 2);
  assert.equal(shown[1].info.occurrenceId, info.occurrenceId);

  // A snoozed reminder for an event deleted in the meantime is dropped.
  service.snooze(info, 5);
  data.events = [];
  mock.timers.tick(6 * MIN);
  assert.equal(shown.length, 2);
});
