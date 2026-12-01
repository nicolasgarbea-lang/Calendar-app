// Parses .ics files (from Outlook, Google Calendar, Apple Calendar, ...) into
// the app's event format. Runs in the main process because it uses ical.js.

import ICAL from 'ical.js';

const WEEKDAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const pad = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// How far around "now" to expand recurring events whose rules we can't store natively.
const EXPAND_PAST_DAYS = 365;
const EXPAND_FUTURE_DAYS = 730;
const EXPAND_MAX = 1500;

/** Offset (ms) of an IANA zone from UTC at a given instant. */
function zoneOffset(tz, date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - date.getTime();
}

function isIanaZone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Converts an ICAL.Time (date-time) into a JS Date, handling unregistered IANA TZIDs. */
function toJsDate(t) {
  const tzid = t.timezone;
  const known = t.zone && t.zone !== ICAL.Timezone.localTimezone && t.zone.tzid !== 'floating';
  if (tzid && !known && tzid !== 'Z' && isIanaZone(tzid)) {
    const guess = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
    let ts = guess - zoneOffset(tzid, new Date(guess));
    ts = guess - zoneOffset(tzid, new Date(ts)); // second pass settles DST edges
    return new Date(ts);
  }
  return t.toJSDate();
}

/** Converts an ICAL.Time into either a 'YYYY-MM-DD' key (dates) or a JS Date. */
function timeToLocal(t) {
  if (t.isDate) return { date: new Date(t.year, t.month - 1, t.day), isDate: true };
  return { date: toJsDate(t), isDate: false };
}

function keyForTime(t) {
  return keyOf(timeToLocal(t).date);
}

function parseByDay(token) {
  const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(token);
  if (!m) return null;
  return { nth: m[1] ? Number(m[1]) : null, day: WEEKDAYS[m[2]] };
}

/**
 * Converts an ICAL.Recur into the app's recurrence format, or returns null if
 * the rule uses features the app can't represent (it will then be expanded).
 */
export function convertRule(recur, start) {
  const parts = recur.parts || {};
  const allowed = new Set(['BYDAY', 'BYMONTHDAY', 'BYMONTH', 'BYSETPOS']);
  if (Object.keys(parts).some((k) => !allowed.has(k))) return null;

  const rule = { freq: recur.freq.toLowerCase(), interval: recur.interval || 1 };
  const byDay = (parts.BYDAY || []).map(parseByDay);
  if (byDay.some((d) => d === null)) return null;
  const byMonthDay = parts.BYMONTHDAY || [];
  const byMonth = parts.BYMONTH || [];
  const bySetPos = parts.BYSETPOS || [];

  switch (rule.freq) {
    case 'daily':
      if (byMonthDay.length || byMonth.length || bySetPos.length) return null;
      if (byDay.length) {
        // "Every weekday" is often written as FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR.
        if (rule.interval !== 1 || byDay.some((d) => d.nth !== null)) return null;
        rule.freq = 'weekly';
        rule.byDay = byDay.map((d) => d.day);
      }
      break;
    case 'weekly':
      if (byMonthDay.length || byMonth.length || bySetPos.length) return null;
      if (byDay.some((d) => d.nth !== null)) return null;
      rule.byDay = byDay.length ? byDay.map((d) => d.day) : [start.getDay()];
      break;
    case 'monthly':
      if (byMonth.length) return null;
      if (byDay.length) {
        if (byDay.length !== 1 || byMonthDay.length) return null;
        const nth = byDay[0].nth ?? (bySetPos.length === 1 ? bySetPos[0] : null);
        if (byDay[0].nth !== null && bySetPos.length) return null;
        if (![1, 2, 3, 4, -1].includes(nth)) return null;
        rule.monthlyMode = 'weekday';
        rule.byDay = [byDay[0].day];
        rule.nth = nth;
      } else {
        if (bySetPos.length) return null;
        if (byMonthDay.length > 1 || (byMonthDay.length === 1 && byMonthDay[0] !== start.getDate())) return null;
        rule.monthlyMode = 'day';
      }
      break;
    case 'yearly':
      if (byDay.length || bySetPos.length) return null;
      if (byMonth.length > 1 || (byMonth.length === 1 && byMonth[0] !== start.getMonth() + 1)) return null;
      if (byMonthDay.length > 1 || (byMonthDay.length === 1 && byMonthDay[0] !== start.getDate())) return null;
      break;
    default:
      return null; // HOURLY, MINUTELY, SECONDLY
  }

  if (recur.until) rule.until = keyForTime(recur.until);
  else if (recur.count) rule.count = recur.count;
  return rule;
}

function readReminder(vevent) {
  const alarm = vevent.getFirstSubcomponent('valarm');
  if (!alarm) return null;
  const trigger = alarm.getFirstPropertyValue('trigger');
  if (!trigger || typeof trigger.toSeconds !== 'function') return null;
  const seconds = trigger.toSeconds();
  if (seconds > 0) return null;
  return Math.round(-seconds / 60);
}

function readShowAs(vevent) {
  const ms = String(vevent.getFirstPropertyValue('x-microsoft-cdo-busystatus') || '').toUpperCase();
  if (ms === 'FREE') return 'free';
  if (ms === 'TENTATIVE') return 'tentative';
  if (ms === 'OOF') return 'oof';
  if (ms === 'BUSY') return 'busy';
  return String(vevent.getFirstPropertyValue('transp') || '').toUpperCase() === 'TRANSPARENT' ? 'free' : 'busy';
}

const text = (v) => (v == null ? '' : String(v)).trim();

function baseFields(vevent, event) {
  return {
    uid: event.uid || undefined,
    title: text(event.summary) || '(No title)',
    location: text(event.location),
    description: text(event.description),
    reminder: readReminder(vevent),
    showAs: readShowAs(vevent),
  };
}

/** Start/end in app format from ICAL.Time values. */
function times(startT, endT) {
  const s = timeToLocal(startT);
  if (s.isDate) {
    let e = endT ? timeToLocal(endT).date : null;
    if (!e || e <= s.date) e = new Date(s.date.getFullYear(), s.date.getMonth(), s.date.getDate() + 1);
    return { allDay: true, start: keyOf(s.date), end: keyOf(e), startDate: s.date };
  }
  let e = endT ? timeToLocal(endT).date : s.date;
  if (e < s.date) e = s.date;
  return { allDay: false, start: s.date.toISOString(), end: e.toISOString(), startDate: s.date };
}

function collectCalendars(parsed) {
  // ICAL.parse returns one jCal component, or an array of them for multi-calendar files.
  const list = Array.isArray(parsed) && typeof parsed[0] !== 'string' ? parsed : [parsed];
  return list.map((j) => new ICAL.Component(j));
}

/**
 * @returns {{ name: string|null, events: object[], stats: object }}
 * Events have no `id`/`calendarId` yet; the renderer assigns those.
 */
export function parseIcs(icsText, { now = new Date() } = {}) {
  const roots = collectCalendars(ICAL.parse(icsText));
  const events = [];
  const stats = { imported: 0, expandedSeries: 0, skipped: 0 };
  let name = null;

  for (const root of roots) {
    name ||= text(root.getFirstPropertyValue('x-wr-calname')) || null;
    for (const vtz of root.getAllSubcomponents('vtimezone')) {
      try {
        ICAL.TimezoneService.register(vtz);
      } catch {
        /* malformed timezone: times fall back to floating/local */
      }
    }

    const vevents = root.getAllSubcomponents('vevent');
    const masters = new Map(); // uid -> app event
    const overrides = [];
    const overrideKeys = new Map(); // uid -> Set of 'YYYY-MM-DD' keys replaced by overrides
    for (const vevent of vevents) {
      if (!vevent.hasProperty('recurrence-id')) continue;
      try {
        const uid = vevent.getFirstPropertyValue('uid');
        const key = keyForTime(vevent.getFirstPropertyValue('recurrence-id'));
        if (!overrideKeys.has(uid)) overrideKeys.set(uid, new Set());
        overrideKeys.get(uid).add(key);
      } catch {
        /* ignore malformed RECURRENCE-ID */
      }
    }

    for (const vevent of vevents) {
      try {
        if (vevent.hasProperty('recurrence-id')) {
          overrides.push(vevent);
          continue;
        }
        if (String(vevent.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED') {
          stats.skipped++;
          continue;
        }
        const ev = new ICAL.Event(vevent);
        if (!ev.startDate) {
          stats.skipped++;
          continue;
        }
        const base = baseFields(vevent, ev);
        const t = times(ev.startDate, vevent.hasProperty('dtend') || vevent.hasProperty('duration') ? ev.endDate : null);
        const recur = vevent.getFirstPropertyValue('rrule');

        if (!recur) {
          events.push({ ...base, allDay: t.allDay, start: t.start, end: t.end, recurrence: null, exdates: [] });
          stats.imported++;
          continue;
        }

        const rule = convertRule(recur, t.startDate);
        if (rule && !vevent.hasProperty('rdate')) {
          const exdates = [];
          for (const prop of vevent.getAllProperties('exdate')) {
            for (const v of prop.getValues()) exdates.push(keyForTime(v));
          }
          const out = { ...base, allDay: t.allDay, start: t.start, end: t.end, recurrence: rule, exdates };
          events.push(out);
          if (ev.uid) masters.set(ev.uid, out);
          stats.imported++;
        } else {
          // Rule too complex to store: expand into individual events around today.
          const from = new Date(now.getTime() - EXPAND_PAST_DAYS * 86400000);
          const to = new Date(now.getTime() + EXPAND_FUTURE_DAYS * 86400000);
          const durationMs = t.allDay ? 0 : new Date(t.end) - new Date(t.start);
          const durationDays = t.allDay
            ? Math.round((new Date(t.end + 'T00:00') - new Date(t.start + 'T00:00')) / 86400000)
            : 0;
          const it = ev.iterator();
          let next;
          let n = 0;
          while ((next = it.next()) && n < EXPAND_MAX) {
            const s = timeToLocal(next).date;
            if (s > to) break;
            if (s < from) continue;
            if (overrideKeys.get(ev.uid)?.has(keyOf(s))) continue;
            let occ;
            if (t.allDay) {
              const e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + Math.max(1, durationDays));
              occ = { allDay: true, start: keyOf(s), end: keyOf(e) };
            } else {
              occ = { allDay: false, start: s.toISOString(), end: new Date(s.getTime() + durationMs).toISOString() };
            }
            events.push({ ...base, uid: undefined, seriesUid: ev.uid, ...occ, recurrence: null, exdates: [] });
            n++;
          }
          stats.expandedSeries++;
          stats.imported += n;
        }
      } catch {
        stats.skipped++;
      }
    }

    // Modified or cancelled single occurrences of a series.
    for (const vevent of overrides) {
      try {
        const ev = new ICAL.Event(vevent);
        const master = masters.get(ev.uid);
        const recurrenceKey = keyForTime(vevent.getFirstPropertyValue('recurrence-id'));
        if (master && !master.exdates.includes(recurrenceKey)) master.exdates.push(recurrenceKey);
        if (String(vevent.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED') continue;
        if (!ev.startDate) continue;
        const base = baseFields(vevent, ev);
        const t = times(ev.startDate, vevent.hasProperty('dtend') || vevent.hasProperty('duration') ? ev.endDate : null);
        events.push({ ...base, uid: undefined, seriesUid: ev.uid, allDay: t.allDay, start: t.start, end: t.end, recurrence: null, exdates: [] });
        stats.imported++;
      } catch {
        stats.skipped++;
      }
    }
  }

  return { name, events, stats };
}
