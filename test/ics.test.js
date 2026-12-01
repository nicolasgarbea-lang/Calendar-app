process.env.TZ = 'Europe/Paris';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIcs } from '../src/main/ics-import.js';
import { eventsToIcs, foldLine } from '../src/renderer/lib/ics-export.js';
import { expandEvent } from '../src/renderer/lib/recurrence.js';
import { dateKey } from '../src/renderer/lib/dates.js';

const sample = readFileSync(new URL('./fixtures/outlook-sample.ics', import.meta.url), 'utf8');
const now = new Date(2026, 11, 1);
const { name, events, stats } = parseIcs(sample, { now });
const find = (title) => events.find((e) => e.title === title);

test('reads the calendar name', () => {
  assert.equal(name, 'Outlook Work');
});

test('imports a single timed event in an Outlook (Windows) time zone', () => {
  const ev = find('Dentist, check-up');
  assert.ok(ev);
  assert.equal(ev.allDay, false);
  assert.equal(new Date(ev.start).getHours(), 14);
  assert.equal(new Date(ev.start).getMinutes(), 30);
  assert.equal(ev.location, 'Rue de Rivoli 10');
  assert.equal(ev.description, 'Bring insurance card.\nArrive 10 min early.');
  assert.equal(ev.reminder, 15);
  assert.equal(ev.showAs, 'busy');
});

test('imports multi-day all-day events with an exclusive end', () => {
  const ev = find('Company offsite');
  assert.equal(ev.allDay, true);
  assert.equal(ev.start, '2026-12-07');
  assert.equal(ev.end, '2026-12-10');
  assert.equal(ev.showAs, 'oof');
});

test('converts weekly rules, exceptions and moved occurrences', () => {
  const ev = find('Team stand-up');
  assert.deepEqual(ev.recurrence, { freq: 'weekly', interval: 1, byDay: [1, 3, 5], until: '2027-03-01' });
  assert.ok(ev.exdates.includes('2026-12-04'), 'EXDATE is kept');
  assert.ok(ev.exdates.includes('2026-12-07'), 'the moved occurrence is removed from the series');
  const moved = find('Team stand-up (moved)');
  assert.equal(new Date(moved.start).getHours(), 11);

  const occs = expandEvent(ev, new Date(2026, 11, 1), new Date(2026, 11, 12));
  assert.deepEqual(occs.map((o) => dateKey(o.start)), ['2026-12-02', '2026-12-09', '2026-12-11']);
});

test('converts "second Tuesday of the month" (BYSETPOS) rules', () => {
  const ev = find('Monthly review');
  assert.deepEqual(ev.recurrence, { freq: 'monthly', interval: 1, monthlyMode: 'weekday', byDay: [2], nth: 2, count: 6 });
});

test('converts yearly all-day birthdays', () => {
  const ev = find("Mum's birthday");
  assert.equal(ev.allDay, true);
  assert.deepEqual(ev.recurrence, { freq: 'yearly', interval: 1 });
  assert.equal(ev.showAs, 'free');
});

test('converts DAILY;BYDAY=MO..FR into a weekday rule', () => {
  const ev = find('Gym');
  assert.deepEqual(ev.recurrence, { freq: 'weekly', interval: 1, byDay: [1, 2, 3, 4, 5], count: 10 });
});

test('expands rules the app cannot store into individual events', () => {
  const occs = events.filter((e) => e.title === 'Last Mon or Tue of the month');
  assert.equal(occs.length, 4);
  assert.ok(occs.every((e) => e.recurrence === null && e.seriesUid === 'complex-1'));
  assert.deepEqual(occs.map((e) => e.start.slice(0, 10)), ['2026-11-30', '2026-12-29', '2027-01-26', '2027-02-23'].map((d) => new Date(`${d}T08:00:00+01:00`).toISOString().slice(0, 10)));
  assert.equal(stats.expandedSeries, 1);
});

test('handles IANA time zones without a VTIMEZONE block', () => {
  const ev = find('Call with Sam');
  // 10:00 in New York is 16:00 in Paris in December.
  assert.equal(new Date(ev.start).getHours(), 16);
});

test('skips cancelled events', () => {
  assert.equal(find('Cancelled thing'), undefined);
});

test('export → import round trip keeps events intact', () => {
  const stored = events.filter((e) => e.recurrence || !e.seriesUid).map((e, i) => ({ ...e, id: `id${i}`, calendarId: 'c' }));
  const ics = eventsToIcs(stored, { calendarName: 'Round trip', timeZone: 'Europe/Paris', now });
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, `line too long: ${line}`);
  const back = parseIcs(ics, { now });
  assert.equal(back.name, 'Round trip');
  assert.equal(back.events.length, stored.length);
  for (const orig of stored) {
    const again = back.events.find((e) => e.title === orig.title);
    assert.ok(again, `missing ${orig.title}`);
    assert.equal(again.allDay, orig.allDay);
    assert.equal(new Date(again.start).getTime(), new Date(orig.start).getTime(), orig.title);
    assert.equal(new Date(again.end).getTime(), new Date(orig.end).getTime(), orig.title);
    assert.deepEqual(again.recurrence, orig.recurrence, orig.title);
    assert.deepEqual([...again.exdates].sort(), [...orig.exdates].sort(), orig.title);
    assert.equal(again.reminder, orig.reminder, orig.title);
    assert.equal(again.location, orig.location, orig.title);
    assert.equal(again.description, orig.description, orig.title);
  }
});

test('folds long lines without splitting multi-byte characters', () => {
  const folded = foldLine(`DESCRIPTION:${'é'.repeat(80)}`);
  for (const part of folded.split('\r\n')) assert.ok(new TextEncoder().encode(part).length <= 75);
  assert.equal(folded.split('\r\n').map((p, i) => (i ? p.slice(1) : p)).join(''), `DESCRIPTION:${'é'.repeat(80)}`);
});
