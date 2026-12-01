process.env.TZ = 'Europe/Paris';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  countLabel,
  labelQueryAt,
  nextLabelColor,
  normalizeLabelName,
  parseLabels,
  removeLabelFromText,
  renameLabelInText,
} from '../src/renderer/lib/labels.js';
import { advance, idleTimer, pause, remainingMs, skip, start, stop } from '../src/renderer/lib/pomodoro.js';
import { formatDuration, productivityStats } from '../src/renderer/lib/stats.js';

const LABELS = [
  { id: 'w', name: 'work', color: '#257de0' },
  { id: 'l', name: 'Lecture', color: '#f47230' },
];
const MIN = 60 * 1000;

// ---------- Labels ----------

test('finds known @labels in titles and hides them from the display title', () => {
  assert.deepEqual(parseLabels('Quarterly report @work', LABELS), { cleanTitle: 'Quarterly report', labelIds: ['w'] });
  assert.deepEqual(parseLabels('@lecture Physics 101 @WORK', LABELS), { cleanTitle: 'Physics 101', labelIds: ['l', 'w'] });
  assert.deepEqual(parseLabels('Email bob@example.com', LABELS), { cleanTitle: 'Email bob@example.com', labelIds: [] }, 'emails are not labels');
  assert.deepEqual(parseLabels('Party @unknown', LABELS), { cleanTitle: 'Party @unknown', labelIds: [] }, 'undefined labels stay as text');
});

test('renames and removes labels inside titles', () => {
  assert.equal(renameLabelInText('Sync @work and more @Work', 'work', 'job'), 'Sync @job and more @job');
  assert.equal(removeLabelFromText('Sync @work today', 'work'), 'Sync today');
  assert.equal(countLabel('a @work b @work c @lecture', 'WORK'), 2);
});

test('autocomplete query and label helpers', () => {
  assert.deepEqual(labelQueryAt('Physics @lec', 12), { query: 'lec', start: 8 });
  assert.deepEqual(labelQueryAt('Physics @', 9), { query: '', start: 8 });
  assert.equal(labelQueryAt('bob@exa', 7), null);
  assert.equal(normalizeLabelName('  @Deep work '), 'Deep-work');
  assert.equal(nextLabelColor(LABELS), '#00b894');
});

// ---------- Pomodoro ----------

const CFG = { work: 25, short: 5, long: 15, longEvery: 2, autoStartBreaks: true, autoStartWork: false };

test('a focus period runs, completes, and auto-starts the break', () => {
  const t0 = 1_000_000;
  let t = start(idleTimer({ labelIds: ['w'] }), t0, CFG);
  assert.equal(remainingMs(t, t0 + 5 * MIN, CFG), 20 * MIN);
  const r = advance(t, t0 + 26 * MIN, CFG);
  assert.equal(r.logs.length, 1);
  assert.equal(r.logs[0].minutes, 25);
  assert.equal(r.logs[0].completed, true);
  assert.deepEqual(r.alerts.map((a) => [a.ended, a.next]), [['work', 'short']]);
  assert.equal(r.timer.phase, 'short');
  assert.equal(r.timer.status, 'running');
  // The break started exactly when focus ended, not when it was processed.
  assert.equal(r.timer.endsAt, t0 + 30 * MIN);
  // When the break ends, focus waits for the user (autoStartWork is off).
  const r2 = advance(r.timer, t0 + 31 * MIN, CFG);
  assert.equal(r2.timer.phase, 'work');
  assert.equal(r2.timer.status, 'waiting');
  assert.equal(r2.logs.length, 0);
});

test('pausing excludes the paused time from focused minutes', () => {
  const t0 = 0;
  let t = start(idleTimer(), t0, CFG);
  t = pause(t, t0 + 10 * MIN);
  assert.equal(t.remainingMs, 15 * MIN);
  t = start(t, t0 + 40 * MIN, CFG); // 30-minute pause
  const r = advance(t, t0 + 60 * MIN, CFG);
  assert.equal(r.logs[0].minutes, 25);
  assert.equal(r.logs[0].start, new Date(t0).toISOString());
});

test('every Nth focus period is followed by a long break', () => {
  let t = start(idleTimer(), 0, { ...CFG, autoStartWork: true });
  const r = advance(t, 69 * MIN, { ...CFG, autoStartWork: true }); // 25 focus + 5 break + 25 focus, long break until 70
  assert.deepEqual(r.alerts.map((a) => a.next), ['short', 'work', 'long']);
  assert.equal(r.logs.length, 2);
  assert.equal(r.timer.phase, 'long');
});

test('stopping or skipping records partial focus of at least a minute', () => {
  let t = start(idleTimer(), 0, CFG);
  let r = stop(t, 12 * MIN);
  assert.equal(r.logs.length, 1);
  assert.equal(r.logs[0].minutes, 12);
  assert.equal(r.logs[0].completed, false);
  assert.equal(r.timer.status, 'idle');

  t = start(idleTimer(), 0, CFG);
  r = skip(t, 30 * 1000, CFG);
  assert.equal(r.logs.length, 0, 'under a minute is not recorded');
  assert.equal(r.timer.phase, 'short');
  assert.equal(r.timer.status, 'running');
});

// ---------- Stats ----------

test('productivity stats per day and per label', () => {
  const d = (day, h, m = 0) => new Date(2026, 11, day, h, m);
  const events = [
    { id: 'a', title: 'Report @work', allDay: false, start: d(1, 9).toISOString(), end: d(1, 11).toISOString(), recurrence: null, exdates: [], todos: [{ id: 't1', text: 'x', done: true }, { id: 't2', text: 'y', done: false }] },
    { id: 'b', title: 'Physics @lecture', allDay: false, start: d(2, 14).toISOString(), end: d(2, 15, 30).toISOString(), recurrence: null, exdates: [], todos: [] },
    { id: 'c', title: 'Holiday', allDay: true, start: '2026-12-03', end: '2026-12-04', recurrence: null, exdates: [], todos: [] },
  ];
  const sessions = [
    { start: d(1, 9).toISOString(), end: d(1, 9, 25).toISOString(), minutes: 25, completed: true, target: { labelIds: ['w'] } },
    { start: d(1, 10).toISOString(), end: d(1, 10, 10).toISOString(), minutes: 10, completed: false, target: { labelIds: ['w'] } },
    { start: d(2, 20).toISOString(), end: d(2, 20, 25).toISOString(), minutes: 25, completed: true, target: null },
    { start: d(9, 9).toISOString(), end: d(9, 9, 25).toISOString(), minutes: 25, completed: true, target: null }, // outside
  ];
  const s = productivityStats({ events, sessions, labels: LABELS, start: d(1, 0), end: d(8, 0) });
  assert.equal(s.buckets.length, 7);
  assert.deepEqual(s.totals, { focusMinutes: 60, pomodoros: 2, sessions: 3, tasksDone: 1, tasksTotal: 2, eventMinutes: 210 });
  assert.equal(s.buckets[0].focus.get('w'), 35);
  assert.equal(s.buckets[1].focus.get('none'), 25);
  const work = s.byLabel.find((r) => r.id === 'w');
  assert.deepEqual(work, { id: 'w', focusMinutes: 35, eventMinutes: 120, tasksDone: 1, tasksTotal: 2 });
  assert.equal(s.byLabel.find((r) => r.id === 'l').eventMinutes, 90);
  assert.deepEqual(s.byLabel.map((r) => r.id), ['w', 'l', 'none'], 'labels in defined order, then no label');
});

test('durations read naturally', () => {
  assert.equal(formatDuration(45), '45m');
  assert.equal(formatDuration(125), '2h 05m');
  assert.equal(formatDuration(120), '2h');
});

test('sessions whose label was deleted count as "no label"', () => {
  const d = (h) => new Date(2026, 11, 1, h);
  const sessions = [{ start: d(9).toISOString(), end: d(10).toISOString(), minutes: 25, completed: true, target: { labelIds: ['gone'] } }];
  const s = productivityStats({ events: [], sessions, labels: LABELS, start: d(0), end: d(24) });
  assert.equal(s.buckets[0].focus.get('none'), 25);
  assert.deepEqual(s.byLabel.map((r) => r.id), ['none']);
});
