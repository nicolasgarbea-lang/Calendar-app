// Search box in the title bar: finds events by title, location or notes.

import { addDays, format, startOfDay } from '../lib/dates.js';
import { expandEvent, eventStart } from '../lib/recurrence.js';
import { store } from '../store.js';
import { clear, h } from './dom.js';
import { displayTitle, labelChips } from './labels-ui.js';

const MAX_RESULTS = 25;

/** Finds the next occurrence of an event from `from`, or its most recent one. */
function relevantOccurrence(ev, from, weekStartsOn) {
  if (!ev.recurrence) {
    const [occ] = expandEvent(ev, new Date(-8.64e15), new Date(8.64e15), { weekStartsOn });
    return occ;
  }
  const upcoming = expandEvent(ev, from, addDays(from, 366 * 2), { weekStartsOn });
  if (upcoming.length) return upcoming[0];
  const past = expandEvent(ev, eventStart(ev), from, { weekStartsOn });
  return past[past.length - 1];
}

export function attachSearch(input, resultsEl, { onPick }) {
  let selected = -1;
  let results = [];

  const close = () => {
    resultsEl.hidden = true;
    selected = -1;
  };

  const run = () => {
    const q = input.value.trim().toLowerCase();
    if (!q) {
      close();
      return;
    }
    const today = startOfDay(new Date());
    const ws = store.settings.weekStartsOn;
    const visible = new Set(store.calendars.filter((c) => c.visible !== false).map((c) => c.id));
    results = store.events
      .filter((e) => visible.has(e.calendarId))
      .filter((e) => [e.title, e.location, e.description, ...(e.todos || []).map((t) => t.text)].some((f) => f && f.toLowerCase().includes(q)))
      .map((e) => relevantOccurrence(e, today, ws))
      .filter(Boolean)
      // Upcoming first (soonest first), then past (most recent first).
      .sort((a, b) => {
        const af = a.end >= today;
        const bf = b.end >= today;
        if (af !== bf) return af ? -1 : 1;
        return af ? a.start - b.start : b.start - a.start;
      })
      .slice(0, MAX_RESULTS);

    clear(resultsEl);
    if (!results.length) {
      resultsEl.append(h('div', { class: 'search-empty' }, 'No events found'));
    }
    results.forEach((occ, i) => {
      const cal = store.calendar(occ.event.calendarId);
      resultsEl.append(
        h(
          'button',
          {
            class: 'search-result',
            dataset: { index: i },
            onmousedown: (e) => e.preventDefault(),
            onclick: () => pick(i),
          },
          h('span', { class: 'cal-dot', style: { background: cal?.color } }),
          h(
            'span',
            { class: 'sr-text' },
            h('span', { class: 'sr-title' }, displayTitle(occ.event), labelChips(occ.event)),
            h('span', { class: 'sr-meta' }, `${format.mediumDate(occ.start)}${occ.allDay ? '' : ` · ${format.time(occ.start)}`}${occ.event.location ? ` · ${occ.event.location}` : ''}`),
          ),
        ),
      );
    });
    resultsEl.hidden = false;
    selected = -1;
  };

  const highlight = () => {
    [...resultsEl.querySelectorAll('.search-result')].forEach((el, i) => el.classList.toggle('active', i === selected));
  };

  const pick = (i) => {
    const occ = results[i];
    if (!occ) return;
    close();
    input.blur();
    onPick(occ);
  };

  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(run, 120);
  });
  input.addEventListener('focus', () => {
    if (input.value.trim()) run();
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      input.value = '';
      close();
      input.blur();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      selected = Math.min(results.length - 1, selected + 1);
      highlight();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selected = Math.max(0, selected - 1);
      highlight();
    } else if (e.key === 'Enter') {
      pick(selected >= 0 ? selected : 0);
    }
  });
}
