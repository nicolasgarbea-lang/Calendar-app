// Day / Work week / Week view: an all-day row plus a scrollable 24-hour grid.

import {
  addDays,
  addMinutes,
  dateKey,
  diffDays,
  format,
  isSameDay,
  minutesIntoDay,
} from '../lib/dates.js';
import { layoutColumns, layoutLanes } from '../lib/layout.js';
import { todoProgress } from '../lib/todos.js';
import { attachDayInteractions } from './daydrag.js';
import { clear, h } from './dom.js';
import { icons } from './icons.js';
import { displayTitle, labelChips } from './labels-ui.js';

export const HOUR_HEIGHT = 48;
const SELECT_STEP = 30; // minutes, for creating events
const MOVE_STEP = 15; // minutes, for moving/resizing
const MIN_VISUAL_MINUTES = 22;
const DRAG_THRESHOLD = 4;
const LANE_HEIGHT = 24;

let savedScrollTop = null;

const pxPerMinute = HOUR_HEIGHT / 60;

/** Splits an occurrence into contiguous runs of visible day indexes. */
function dayRuns(occ, days) {
  const runs = [];
  let run = null;
  days.forEach((d, i) => {
    const dayEnd = addDays(d, 1);
    const covers = occ.end > occ.start ? occ.start < dayEnd && occ.end > d : occ.start >= d && occ.start < dayEnd;
    if (covers) {
      if (run && run.endIdx === i - 1) run.endIdx = i;
      else runs.push((run = { startIdx: i, endIdx: i }));
    } else {
      run = null;
    }
  });
  return runs;
}

function eventClasses(occ) {
  const showAs = occ.event.showAs || 'busy';
  return `show-${showAs}`;
}

/**
 * @param {HTMLElement} root
 * @param {object} p { days, occurrences, calendars (Map), settings, now, handlers }
 */
export function renderTimeGrid(root, p) {
  const { days, occurrences, calendars, settings, handlers } = p;
  const now = p.now || new Date();
  const n = days.length;
  const occById = new Map(occurrences.map((o) => [o.id, o]));

  const prevScroll = root.querySelector('.tg-scroll');
  if (prevScroll) savedScrollTop = prevScroll.scrollTop;

  const colorOf = (occ) => calendars.get(occ.event.calendarId)?.color || '#0f6cbd';

  // ----- Header -----
  const head = h(
    'div',
    { class: 'tg-head' },
    h('div', { class: 'tg-gutter' }),
    days.map((d) =>
      h(
        'button',
        {
          class: `tg-dayhead${isSameDay(d, now) ? ' today' : ''}`,
          title: format.fullDate(d),
          onclick: () => handlers.onDayHeader(d),
        },
        h('span', { class: 'num' }, d.getDate()),
        h('span', { class: 'dow' }, n === 1 ? format.weekdayLong(d) : format.weekdayShort(d)),
      ),
    ),
  );

  // ----- All-day row -----
  const allDayOccs = occurrences.filter((o) => o.allDay);
  const barItems = [];
  for (const occ of allDayOccs) {
    for (const run of dayRuns(occ, days)) {
      barItems.push({ occ, ...run, allDay: true, start: occ.start });
    }
  }
  const { items: lanedBars, laneCount } = layoutLanes(barItems);
  const allDayCells = h(
    'div',
    { class: 'tg-allday-cells', style: { height: `${Math.max(1, laneCount) * LANE_HEIGHT + 6}px` } },
    days.map((d) => h('div', { class: 'tg-allday-cell', dataset: { date: dateKey(d) } })),
  );
  for (const b of lanedBars) {
    const occ = b.occ;
    const startsBefore = occ.start < days[b.startIdx];
    const endsAfter = occ.end > addDays(days[b.endIdx], 1);
    allDayCells.append(
      h(
        'div',
        {
          class: `bar allday ${eventClasses(occ)}${startsBefore ? ' cont-left' : ''}${endsAfter ? ' cont-right' : ''}`,
          dataset: { occ: occ.id },
          style: {
            '--ev': colorOf(occ),
            left: `calc(${(b.startIdx / n) * 100}% + 2px)`,
            width: `calc(${((b.endIdx - b.startIdx + 1) / n) * 100}% - 5px)`,
            top: `${3 + b.lane * LANE_HEIGHT}px`,
          },
          title: occ.event.title,
        },
        occ.recurring ? h('span', { class: 'bar-icon', html: icons.repeat }) : null,
        h('span', { class: 'bar-title' }, displayTitle(occ.event)),
      ),
    );
  }
  attachDayInteractions(allDayCells, {
    occById,
    onSelectRange: ({ start, end, rect, clear }) => handlers.onSelectRange({ start, end, allDay: true, rect, clear }),
    onOpen: handlers.onOpen,
    onEdit: handlers.onEdit,
    onMove: handlers.onMove,
  });
  const allDay = h('div', { class: 'tg-allday' }, h('div', { class: 'tg-gutter tg-allday-label' }, 'All day'), allDayCells);

  // ----- Time grid -----
  const hours = h('div', { class: 'tg-hours' });
  for (let hr = 1; hr < 24; hr++) {
    const d = new Date(2000, 0, 1, hr);
    hours.append(h('div', { class: 'tg-hour-label', style: { top: `${hr * HOUR_HEIGHT}px` } }, format.hour(d)));
  }

  const workDays = new Set(settings.workDays);
  const cols = days.map((d) => {
    const col = h('div', {
      class: `tg-col${isSameDay(d, now) ? ' today' : ''}${workDays.has(d.getDay()) ? '' : ' off-day'}`,
      dataset: { date: dateKey(d) },
    });
    if (workDays.has(d.getDay())) {
      col.append(
        h('div', {
          class: 'tg-work',
          style: {
            top: `${settings.workStart * HOUR_HEIGHT}px`,
            height: `${(settings.workEnd - settings.workStart) * HOUR_HEIGHT}px`,
          },
        }),
      );
    }
    return col;
  });

  // Timed events, split per day and laid out side by side when overlapping.
  const timed = occurrences.filter((o) => !o.allDay);
  days.forEach((d, i) => {
    const dayEnd = addDays(d, 1);
    const segs = [];
    for (const occ of timed) {
      const overlaps = occ.end > occ.start ? occ.start < dayEnd && occ.end > d : occ.start >= d && occ.start < dayEnd;
      if (!overlaps) continue;
      const top = occ.start > d ? minutesIntoDay(occ.start) : 0;
      const bottom = occ.end < dayEnd ? minutesIntoDay(occ.end) || (occ.end > d ? 1440 : 0) : 1440;
      segs.push({
        occ,
        top,
        realBottom: Math.max(bottom, top),
        bottom: Math.max(bottom, top + MIN_VISUAL_MINUTES),
        contBefore: occ.start < d,
        contAfter: occ.end > dayEnd,
      });
    }
    for (const s of layoutColumns(segs)) {
      const occ = s.occ;
      const heightPx = Math.max((s.realBottom - s.top) * pxPerMinute, MIN_VISUAL_MINUTES * pxPerMinute) - 2;
      const compact = heightPx < 40;
      const timeText = `${format.time(occ.start)} – ${format.time(occ.end)}`;
      const tasks = todoProgress(occ.event, occ.key);
      const taskBadge = tasks.total
        ? h(
            'span',
            { class: `ev-tasks${tasks.done === tasks.total ? ' all-done' : ''}`, title: `${tasks.done} of ${tasks.total} to-dos done` },
            h('span', { html: icons.checklist }),
            `${tasks.done}/${tasks.total}`,
          )
        : null;
      const el = h(
        'div',
        {
          class: `ev ${eventClasses(occ)}${compact ? ' compact' : ''}${s.contBefore ? ' cont-top' : ''}${s.contAfter ? ' cont-bottom' : ''}`,
          dataset: { occ: occ.id },
          role: 'button',
          tabindex: '0',
          'aria-label': `${displayTitle(occ.event)}, ${timeText}`,
          style: {
            '--ev': colorOf(occ),
            top: `${s.top * pxPerMinute + 1}px`,
            height: `${heightPx}px`,
            left: `calc(${(s.col / s.cols) * 100}% + 1px)`,
            width: `calc(${(s.span / s.cols) * 100}% - ${s.col + s.span === s.cols ? 8 : 3}px)`,
          },
        },
        h(
          'div',
          { class: 'ev-title' },
          occ.recurring ? h('span', { class: 'ev-icon', html: icons.repeat }) : null,
          displayTitle(occ.event),
          compact ? null : labelChips(occ.event, { className: 'ev-labels' }),
          compact && occ.event.location ? h('span', { class: 'ev-loc-inline' }, `, ${occ.event.location}`) : null,
        ),
        compact ? null : h('div', { class: 'ev-time' }, timeText, taskBadge),
        !compact && occ.event.location ? h('div', { class: 'ev-loc' }, occ.event.location) : null,
        s.contAfter ? null : h('div', { class: 'ev-resize', title: 'Drag to change the end time' }),
      );
      cols[i].append(el);
    }
  });

  // Current time indicator.
  const todayIdx = days.findIndex((d) => isSameDay(d, now));
  if (todayIdx >= 0) {
    cols[todayIdx].append(h('div', { class: 'now-line', style: { top: `${minutesIntoDay(now) * pxPerMinute}px` } }));
  }

  const colsWrap = h('div', { class: 'tg-cols' }, cols);
  const grid = h('div', { class: 'tg-grid', style: { height: `${24 * HOUR_HEIGHT}px` } }, hours, colsWrap);
  const scroll = h('div', { class: 'tg-scroll' }, grid);

  const view = h('div', { class: 'tg', style: { '--days': n } }, head, allDay, scroll);
  clear(root).append(view);

  // Keep header columns aligned with the grid when a scrollbar is present.
  const sbw = scroll.offsetWidth - scroll.clientWidth;
  view.style.setProperty('--scrollbar', `${sbw}px`);

  scroll.scrollTop = savedScrollTop ?? Math.max(0, (settings.workStart - 0.5) * HOUR_HEIGHT);

  attachGridInteractions({ colsWrap, cols, scroll, days, occById, handlers });

  return {
    /** Scrolls so that the given time is visible. */
    scrollToTime(date) {
      scroll.scrollTop = Math.max(0, minutesIntoDay(date) * pxPerMinute - HOUR_HEIGHT);
    },
    resetScroll() {
      savedScrollTop = null;
    },
  };
}

function attachGridInteractions({ colsWrap, cols, scroll, days, occById, handlers }) {
  const minutesAt = (clientY) => {
    const r = colsWrap.getBoundingClientRect();
    return Math.min(1440, Math.max(0, (clientY - r.top) / pxPerMinute));
  };
  const colIndexAt = (clientX) => {
    const r = colsWrap.getBoundingClientRect();
    const idx = Math.floor(((clientX - r.left) / r.width) * cols.length);
    return Math.min(cols.length - 1, Math.max(0, idx));
  };
  const autoScroll = (clientY) => {
    const r = scroll.getBoundingClientRect();
    if (clientY < r.top + 30) scroll.scrollTop -= 12;
    else if (clientY > r.bottom - 30) scroll.scrollTop += 12;
  };

  colsWrap.addEventListener('dblclick', (e) => {
    const evEl = e.target.closest('.ev');
    if (evEl) handlers.onEdit(occById.get(evEl.dataset.occ));
  });

  colsWrap.addEventListener('keydown', (e) => {
    const evEl = e.target.closest('.ev');
    if (evEl && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      handlers.onOpen(occById.get(evEl.dataset.occ), evEl.getBoundingClientRect());
    }
  });

  colsWrap.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const evEl = e.target.closest('.ev');
    e.preventDefault();
    colsWrap.setPointerCapture(e.pointerId);
    if (evEl) startEventDrag(e, evEl);
    else startSelection(e);
  });

  function track(onMove, onUp) {
    const move = (ev) => {
      autoScroll(ev.clientY);
      onMove(ev);
    };
    const up = (ev) => {
      colsWrap.removeEventListener('pointermove', move);
      colsWrap.removeEventListener('pointerup', up);
      colsWrap.removeEventListener('pointercancel', up);
      onUp(ev);
    };
    colsWrap.addEventListener('pointermove', move);
    colsWrap.addEventListener('pointerup', up);
    colsWrap.addEventListener('pointercancel', up);
  }

  function startSelection(e) {
    const idx = colIndexAt(e.clientX);
    const anchor = Math.floor(minutesAt(e.clientY) / SELECT_STEP) * SELECT_STEP;
    const sel = h('div', { class: 'tg-selection' });
    cols[idx].append(sel);
    let from = anchor;
    let to = Math.min(1440, anchor + SELECT_STEP);
    const paint = () => {
      sel.style.top = `${from * pxPerMinute}px`;
      sel.style.height = `${(to - from) * pxPerMinute}px`;
      sel.textContent = `${format.time(addMinutes(days[idx], from))} – ${format.time(addMinutes(days[idx], to))}`;
    };
    paint();
    track(
      (ev) => {
        const m = minutesAt(ev.clientY);
        if (m >= anchor) {
          from = anchor;
          to = Math.min(1440, Math.max(anchor + SELECT_STEP, Math.ceil(m / SELECT_STEP) * SELECT_STEP));
        } else {
          from = Math.floor(m / SELECT_STEP) * SELECT_STEP;
          to = anchor + SELECT_STEP;
        }
        paint();
      },
      () => {
        const start = addMinutes(days[idx], from);
        const end = addMinutes(days[idx], to);
        handlers.onSelectRange({
          start,
          end,
          allDay: false,
          rect: sel.getBoundingClientRect(),
          clear: () => sel.remove(),
        });
      },
    );
  }

  function startEventDrag(e, evEl) {
    const occ = occById.get(evEl.dataset.occ);
    if (!occ) return;
    const resizing = !!e.target.closest('.ev-resize');
    const x0 = e.clientX;
    const y0 = e.clientY;
    const originIdx = colIndexAt(e.clientX);
    const originMin = minutesAt(e.clientY);
    const origTop = parseFloat(evEl.style.top);
    const origHeight = parseFloat(evEl.style.height);
    const origParent = evEl.parentElement;
    let dragging = false;
    let newStart = occ.start;
    let newEnd = occ.end;

    track(
      (ev) => {
        if (!dragging) {
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_THRESHOLD) return;
          dragging = true;
          evEl.classList.add('dragging');
        }
        const deltaMin = Math.round((minutesAt(ev.clientY) - originMin) / MOVE_STEP) * MOVE_STEP;
        if (resizing) {
          newEnd = addMinutes(occ.end, deltaMin);
          const minEnd = addMinutes(occ.start, MOVE_STEP);
          if (newEnd < minEnd) newEnd = minEnd;
          const visibleDelta = (newEnd - occ.end) / 60000;
          evEl.style.height = `${Math.max(12, origHeight + visibleDelta * pxPerMinute)}px`;
        } else {
          const idx = colIndexAt(ev.clientX);
          const dayDelta = diffDays(days[originIdx], days[idx]);
          newStart = addMinutes(addDays(occ.start, dayDelta), deltaMin);
          newEnd = addMinutes(addDays(occ.end, dayDelta), deltaMin);
          if (evEl.parentElement !== cols[idx]) cols[idx].append(evEl);
          evEl.style.top = `${origTop + deltaMin * pxPerMinute}px`;
        }
        const t = evEl.querySelector('.ev-time');
        if (t) t.textContent = `${format.time(newStart)} – ${format.time(newEnd)}`;
      },
      () => {
        if (!dragging) {
          handlers.onOpen(occ, evEl.getBoundingClientRect());
          return;
        }
        evEl.classList.remove('dragging');
        if (newStart.getTime() !== occ.start.getTime() || newEnd.getTime() !== occ.end.getTime()) {
          handlers.onMove(occ, newStart, newEnd);
        } else {
          origParent.append(evEl);
          evEl.style.top = `${origTop}px`;
          evEl.style.height = `${origHeight}px`;
        }
      },
    );
  }
}
