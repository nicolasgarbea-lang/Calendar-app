process.env.TZ = 'Europe/Paris';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replaceTodos, setTodoDone, todoProgress, todosFor } from '../src/renderer/lib/todos.js';
import { dueReminders, reminderLabel, startsIn } from '../src/renderer/lib/reminders.js';

const local = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min);
const MIN = 60 * 1000;

const oneOff = () => ({
  id: 'e1',
  start: local(2026, 12, 1, 10).toISOString(),
  end: local(2026, 12, 1, 11).toISOString(),
  allDay: false,
  recurrence: null,
  exdates: [],
  todos: [
    { id: 'a', text: 'Slides', done: false },
    { id: 'b', text: 'Agenda', done: true },
  ],
});

const series = () => ({
  ...oneOff(),
  id: 'e2',
  recurrence: { freq: 'weekly', interval: 1, byDay: [2] },
  todos: [
    { id: 'a', text: 'Prepare' },
    { id: 'b', text: 'Follow up' },
  ],
});

test('one-off events keep the done state on each task', () => {
  const ev = oneOff();
  assert.deepEqual(todoProgress(ev, '2026-12-01'), { done: 1, total: 2 });
  setTodoDone(ev, '2026-12-01', 'a', true);
  assert.deepEqual(todoProgress(ev, '2026-12-01'), { done: 2, total: 2 });
});

test('recurring events track done tasks per occurrence', () => {
  const ev = series();
  setTodoDone(ev, '2026-12-01', 'a', true);
  assert.deepEqual(todosFor(ev, '2026-12-01').map((t) => t.done), [true, false]);
  assert.deepEqual(todosFor(ev, '2026-12-08').map((t) => t.done), [false, false], 'next week is untouched');
  setTodoDone(ev, '2026-12-01', 'a', false);
  assert.equal(ev.todoDone['2026-12-01'], undefined, 'empty entries are cleaned up');
});

test('replacing a series task list drops completion of removed tasks', () => {
  const ev = series();
  setTodoDone(ev, '2026-12-01', 'a', true);
  setTodoDone(ev, '2026-12-01', 'b', true);
  replaceTodos(ev, [{ id: 'b', text: ' Follow up ' }, { id: 'c', text: '' }]);
  assert.deepEqual(ev.todos, [{ id: 'b', text: 'Follow up' }], 'trims text and drops empty tasks');
  assert.deepEqual(ev.todoDone, { '2026-12-01': ['b'] });
});

test('reminders fire once their time has come, not before', () => {
  const ev = { ...oneOff(), reminder: 15 };
  const fireAt = local(2026, 12, 1, 9, 45).getTime();
  assert.equal(dueReminders([ev], { since: fireAt - 2 * MIN, now: fireAt - MIN }).length, 0);
  const due = dueReminders([ev], { since: fireAt - MIN, now: fireAt + 10 * 1000 });
  assert.equal(due.length, 1);
  assert.equal(due[0].lead, 15);
  // The next check window doesn't fire it again.
  assert.equal(dueReminders([ev], { since: fireAt + 10 * 1000, now: fireAt + 25 * 1000 }).length, 0);
});

test('custom reminders days ahead and recurring events', () => {
  const ev = { ...series(), reminder: 2 * 1440 }; // 2 days before, every Tuesday 10:00
  const fireAt = local(2026, 12, 6, 10).getTime(); // Sunday before Tue 8 Dec
  const due = dueReminders([ev], { since: fireAt - 30 * 1000, now: fireAt + 30 * 1000 });
  assert.equal(due.length, 1);
  assert.equal(due[0].occ.key, '2026-12-08');
});

test('missed reminders still show while the event is on, but not after it ended', () => {
  const ev = { ...oneOff(), reminder: 10 };
  // Computer was asleep from 09:00 to 10:30: the event (10:00–11:00) is still on.
  assert.equal(dueReminders([ev], { since: local(2026, 12, 1, 9).getTime(), now: local(2026, 12, 1, 10, 30).getTime() }).length, 1);
  // Asleep until 11:30: the event is over, so no reminder.
  assert.equal(dueReminders([ev], { since: local(2026, 12, 1, 9).getTime(), now: local(2026, 12, 1, 11, 30).getTime() }).length, 0);
});

test('events without a reminder never fire', () => {
  const ev = { ...oneOff(), reminder: null };
  assert.equal(dueReminders([ev], { since: 0, now: local(2026, 12, 1, 10).getTime() }).length, 0);
});

test('reminder labels and relative times', () => {
  assert.equal(reminderLabel(null), "Don't remind me");
  assert.equal(reminderLabel(0), 'At time of event');
  assert.equal(reminderLabel(15), '15 minutes before');
  assert.equal(reminderLabel(90), '90 minutes before');
  assert.equal(reminderLabel(120), '2 hours before');
  assert.equal(reminderLabel(2880), '2 days before');
  assert.equal(reminderLabel(10080), '1 week before');
  const start = local(2026, 12, 1, 10);
  assert.equal(startsIn(start, start.getTime() - 15 * MIN), 'In 15 minutes');
  assert.equal(startsIn(start, start.getTime() - 3 * 60 * MIN), 'In 3 hours');
  assert.equal(startsIn(start, start.getTime()), 'Starting now');
});
