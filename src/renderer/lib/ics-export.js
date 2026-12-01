// Generates iCalendar (.ics, RFC 5545) text from stored events, so calendars
// can be opened in Outlook, Google Calendar, Apple Calendar, etc.

import { addDays, parseDateKey } from './dates.js';

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const pad = (n) => String(n).padStart(2, '0');

export function escapeText(s) {
  return String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Folds a content line to 75 octets per RFC 5545 §3.1. */
export function foldLine(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const len = enc.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74; // continuation lines start with a space
    if (bytes + len > limit) {
      parts.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += len;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

const dateValue = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const localDateTime = (d) => `${dateValue(d)}T${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const utcDateTime = (d) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T` +
  `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

const BUSY = { busy: 'BUSY', free: 'FREE', tentative: 'TENTATIVE', oof: 'OOF' };

function rruleFor(ev, start, weekStartsOn) {
  const r = ev.recurrence;
  const parts = [`FREQ=${r.freq.toUpperCase()}`];
  if (r.interval && r.interval > 1) parts.push(`INTERVAL=${r.interval}`);
  if (r.freq === 'weekly') {
    const days = r.byDay && r.byDay.length ? r.byDay : [start.getDay()];
    parts.push(`BYDAY=${days.map((d) => WEEKDAYS[d]).join(',')}`);
    if (r.interval > 1) parts.push(`WKST=${WEEKDAYS[weekStartsOn]}`);
  } else if (r.freq === 'monthly') {
    if (r.monthlyMode === 'weekday') {
      const wd = r.byDay && r.byDay.length ? r.byDay[0] : start.getDay();
      const nth = r.nth ?? Math.ceil(start.getDate() / 7);
      parts.push(`BYDAY=${nth}${WEEKDAYS[wd]}`);
    } else {
      parts.push(`BYMONTHDAY=${start.getDate()}`);
    }
  } else if (r.freq === 'yearly') {
    parts.push(`BYMONTH=${start.getMonth() + 1}`, `BYMONTHDAY=${start.getDate()}`);
  }
  if (r.until) {
    const until = parseDateKey(r.until);
    if (ev.allDay) {
      parts.push(`UNTIL=${dateValue(until)}`);
    } else {
      // Last moment of the "until" day, in UTC as required when DTSTART has a TZID.
      const endOfDay = new Date(until.getFullYear(), until.getMonth(), until.getDate(), 23, 59, 59);
      parts.push(`UNTIL=${utcDateTime(endOfDay)}`);
    }
  } else if (r.count) {
    parts.push(`COUNT=${r.count}`);
  }
  return `RRULE:${parts.join(';')}`;
}

/**
 * @param {Array} events stored events
 * @param {object} opts { calendarName, timeZone, now, weekStartsOn }
 */
export function eventsToIcs(events, { calendarName = 'Calendar', timeZone, now = new Date(), weekStartsOn = 1 } = {}) {
  const tz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Calendar App//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(calendarName)}`,
    `X-WR-TIMEZONE:${tz}`,
  ];

  for (const ev of events) {
    const recurring = !!ev.recurrence;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeText(ev.uid || `${ev.id}@calendar-app`)}`);
    lines.push(`DTSTAMP:${utcDateTime(now)}`);

    let start;
    if (ev.allDay) {
      start = parseDateKey(ev.start);
      const end = ev.end ? parseDateKey(ev.end) : addDays(start, 1);
      lines.push(`DTSTART;VALUE=DATE:${dateValue(start)}`);
      lines.push(`DTEND;VALUE=DATE:${dateValue(end)}`);
    } else {
      start = new Date(ev.start);
      const end = new Date(ev.end);
      if (recurring) {
        // Recurring events keep their wall-clock time across DST changes.
        lines.push(`DTSTART;TZID=${tz}:${localDateTime(start)}`);
        lines.push(`DTEND;TZID=${tz}:${localDateTime(end)}`);
      } else {
        lines.push(`DTSTART:${utcDateTime(start)}`);
        lines.push(`DTEND:${utcDateTime(end)}`);
      }
    }

    lines.push(`SUMMARY:${escapeText(ev.title || '(No title)')}`);
    if (ev.location) lines.push(`LOCATION:${escapeText(ev.location)}`);
    if (ev.description) lines.push(`DESCRIPTION:${escapeText(ev.description)}`);

    if (recurring) {
      lines.push(rruleFor(ev, start, weekStartsOn));
      for (const key of ev.exdates || []) {
        const d = parseDateKey(key);
        if (ev.allDay) {
          lines.push(`EXDATE;VALUE=DATE:${dateValue(d)}`);
        } else {
          d.setHours(start.getHours(), start.getMinutes(), start.getSeconds());
          lines.push(`EXDATE;TZID=${tz}:${localDateTime(d)}`);
        }
      }
    }

    const showAs = ev.showAs || 'busy';
    lines.push(`TRANSP:${showAs === 'free' ? 'TRANSPARENT' : 'OPAQUE'}`);
    lines.push(`X-MICROSOFT-CDO-BUSYSTATUS:${BUSY[showAs] || 'BUSY'}`);

    if (Number.isFinite(ev.reminder) && ev.reminder !== null) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder');
      lines.push(`TRIGGER:-PT${ev.reminder}M`);
      lines.push('END:VALARM');
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
