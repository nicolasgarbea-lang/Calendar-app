process.env.TZ = 'Europe/Paris';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateKey } from '../src/renderer/lib/dates.js';
import { describeRecurrence, expandEvent, occurrencesInRange } from '../src/renderer/lib/recurrence.js';
import { layoutColumns, layoutLanes } from '../src/renderer/lib/layout.js';

const local = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min);
const timed = (start, end, recurrence = null, extra = {}) => ({
  id: 'e1',
  calendarId: 'c1',
  title: 'Test',
  allDay: false,
  start: start.toISOString(),
  end: end.toISOString(),
  recurrence,
  exdates: [],
  ...extra,
});
const keys = (occs) => occs.map((o) => dateKey(o.start));

test('single event appears only when it overlaps the range', () => {
  const ev = timed(local(2026, 12, 1, 9), local(2026, 12, 1, 10));
  assert.equal(expandEvent(ev, local(2026, 12, 1), local(2026, 12, 2)).length, 1);
  assert.equal(expandEvent(ev, local(2026, 12, 2), local(2026, 12, 3)).length, 0);
  // An event ending exactly at the range start does not overlap.
  assert.equal(expandEvent(ev, local(2026, 12, 1, 10), local(2026, 12, 2)).length, 0);
});

test('daily every 2 days with a count', () => {
  const ev = timed(local(2026, 12, 1, 9), local(2026, 12, 1, 10), { freq: 'daily', interval: 2, count: 3 });
  assert.deepEqual(keys(expandEvent(ev, local(2026, 11, 1), local(2027, 1, 31))), ['2026-12-01', '2026-12-03', '2026-12-05']);
});

test('weekly on several days, with exception and end date', () => {
  const ev = timed(local(2026, 11, 30, 9, 30), local(2026, 11, 30, 9, 45), { freq: 'weekly', interval: 1, byDay: [1, 3, 5], until: '2026-12-09' }, { exdates: ['2026-12-04'] });
  assert.deepEqual(keys(expandEvent(ev, local(2026, 11, 1), local(2027, 1, 1))), [
    '2026-11-30',
    '2026-12-02',
    '2026-12-07',
    '2026-12-09',
  ]);
});

test('exdates still count towards COUNT', () => {
  const ev = timed(local(2026, 12, 1, 9), local(2026, 12, 1, 10), { freq: 'daily', interval: 1, count: 3 }, { exdates: ['2026-12-02'] });
  assert.deepEqual(keys(expandEvent(ev, local(2026, 11, 1), local(2027, 1, 1))), ['2026-12-01', '2026-12-03']);
});

test('every 2 weeks respects the week start', () => {
  const ev = timed(local(2026, 12, 1, 9), local(2026, 12, 1, 10), { freq: 'weekly', interval: 2, byDay: [2] });
  assert.deepEqual(keys(expandEvent(ev, local(2026, 12, 1), local(2027, 1, 1), { weekStartsOn: 1 })), [
    '2026-12-01',
    '2026-12-15',
    '2026-12-29',
  ]);
});

test('monthly on day 31 skips shorter months', () => {
  const ev = timed(local(2027, 1, 31, 12), local(2027, 1, 31, 13), { freq: 'monthly', interval: 1, monthlyMode: 'day' });
  assert.deepEqual(keys(expandEvent(ev, local(2027, 1, 1), local(2027, 6, 1))), ['2027-01-31', '2027-03-31', '2027-05-31']);
});

test('monthly on the 2nd Tuesday and on the last Friday', () => {
  const second = timed(local(2026, 11, 10, 16), local(2026, 11, 10, 17), { freq: 'monthly', interval: 1, monthlyMode: 'weekday', byDay: [2], nth: 2 });
  assert.deepEqual(keys(expandEvent(second, local(2026, 11, 1), local(2027, 2, 1))), ['2026-11-10', '2026-12-08', '2027-01-12']);
  const last = timed(local(2026, 11, 27, 16), local(2026, 11, 27, 17), { freq: 'monthly', interval: 1, monthlyMode: 'weekday', byDay: [5], nth: -1 });
  assert.deepEqual(keys(expandEvent(last, local(2026, 11, 1), local(2027, 2, 1))), ['2026-11-27', '2026-12-25', '2027-01-29']);
});

test('yearly on Feb 29 only occurs in leap years', () => {
  const ev = { id: 'b', calendarId: 'c', allDay: true, start: '2024-02-29', end: '2024-03-01', recurrence: { freq: 'yearly', interval: 1 }, exdates: [] };
  assert.deepEqual(keys(expandEvent(ev, local(2024, 1, 1), local(2033, 1, 1))), ['2024-02-29', '2028-02-29', '2032-02-29']);
});

test('multi-day all-day recurring event overlapping the start of the range', () => {
  const ev = { id: 'x', calendarId: 'c', allDay: true, start: '2026-11-27', end: '2026-12-01', recurrence: { freq: 'weekly', interval: 4, byDay: [5] }, exdates: [] };
  const occs = expandEvent(ev, local(2026, 11, 30), local(2026, 12, 7), { weekStartsOn: 1 });
  assert.deepEqual(keys(occs), ['2026-11-27']);
  assert.equal(dateKey(occs[0].end), '2026-12-01');
});

test('ranges far from the series start still line up with the interval', () => {
  const ev = timed(local(2020, 1, 1, 8), local(2020, 1, 1, 9), { freq: 'daily', interval: 3 });
  const occs = expandEvent(ev, local(2030, 6, 1), local(2030, 6, 10));
  assert.ok(occs.length >= 3);
  for (const o of occs) {
    const days = Math.round((Date.UTC(o.start.getFullYear(), o.start.getMonth(), o.start.getDate()) - Date.UTC(2020, 0, 1)) / 86400000);
    assert.equal(days % 3, 0);
  }
});

test('recurring events keep their local time across DST changes', () => {
  const ev = timed(local(2027, 3, 22, 9), local(2027, 3, 22, 10), { freq: 'weekly', interval: 1, byDay: [1] });
  const occs = expandEvent(ev, local(2027, 3, 20), local(2027, 4, 6));
  assert.deepEqual(occs.map((o) => o.start.getHours()), [9, 9, 9]);
});

test('occurrencesInRange filters hidden calendars and sorts', () => {
  const a = timed(local(2026, 12, 1, 11), local(2026, 12, 1, 12), null, { id: 'a', calendarId: 'c1' });
  const b = timed(local(2026, 12, 1, 9), local(2026, 12, 1, 10), null, { id: 'b', calendarId: 'c1' });
  const c = timed(local(2026, 12, 1, 8), local(2026, 12, 1, 9), null, { id: 'c', calendarId: 'hidden' });
  const occs = occurrencesInRange([a, b, c], new Set(['c1']), local(2026, 12, 1), local(2026, 12, 2));
  assert.deepEqual(occs.map((o) => o.event.id), ['b', 'a']);
});

test('describeRecurrence produces readable text', () => {
  const start = local(2026, 12, 1, 9); // a Tuesday
  assert.equal(describeRecurrence({ freq: 'daily', interval: 1 }, start), 'Every day');
  assert.equal(describeRecurrence({ freq: 'weekly', interval: 1, byDay: [1, 2, 3, 4, 5] }, start), 'Every weekday');
  assert.equal(describeRecurrence({ freq: 'weekly', interval: 2, byDay: [1, 3] }, start), 'Every 2 weeks on Monday and Wednesday');
  assert.equal(describeRecurrence({ freq: 'monthly', interval: 1, monthlyMode: 'weekday', byDay: [2], nth: 1 }, start), 'On the first Tuesday of every month');
  assert.match(describeRecurrence({ freq: 'daily', interval: 1, count: 5 }, start), /5 times$/);
});

test('layoutColumns puts overlapping events side by side', () => {
  const items = layoutColumns([
    { id: 1, top: 540, bottom: 600 },
    { id: 2, top: 570, bottom: 630 },
    { id: 3, top: 600, bottom: 660 },
    { id: 4, top: 720, bottom: 780 },
  ]);
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  assert.equal(byId[1].cols, 2);
  assert.equal(byId[1].col, 0);
  assert.equal(byId[2].col, 1);
  assert.equal(byId[3].col, 0);
  assert.equal(byId[4].cols, 1);
  assert.equal(byId[4].span, 1);
});

test('layoutLanes stacks overlapping bars', () => {
  const { items, laneCount } = layoutLanes([
    { id: 'a', startIdx: 0, endIdx: 2, start: 0 },
    { id: 'b', startIdx: 1, endIdx: 1, start: 1 },
    { id: 'c', startIdx: 3, endIdx: 4, start: 2 },
  ]);
  const lane = Object.fromEntries(items.map((i) => [i.id, i.lane]));
  assert.equal(laneCount, 2);
  assert.equal(lane.a, 0);
  assert.equal(lane.b, 1);
  assert.equal(lane.c, 0);
});
