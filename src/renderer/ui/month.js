// Month view: weeks of day cells with event bars stacked in lanes.

import { addDays, dateKey, diffDays, format, isSameDay, startOfMonth, startOfWeek } from '../lib/dates.js';
import { layoutLanes } from '../lib/layout.js';
import { todoProgress } from '../lib/todos.js';
import { attachDayInteractions } from './daydrag.js';
import { clear, h } from './dom.js';
import { icons } from './icons.js';
import { displayTitle } from './labels-ui.js';

const LANE_HEIGHT = 22;
const CELL_HEADER = 28;

/** The dates shown for a month: whole weeks covering the month. */
export function monthGridRange(date, weekStartsOn) {
  const first = startOfMonth(date);
  const start = startOfWeek(first, weekStartsOn);
  const nextMonth = new Date(first.getFullYear(), first.getMonth() + 1, 1);
  const weeks = Math.ceil(diffDays(start, nextMonth) / 7);
  return { start, end: addDays(start, weeks * 7), weeks };
}

export function renderMonth(root, p) {
  const { date, occurrences, calendars, settings, handlers } = p;
  const now = p.now || new Date();
  const { start, weeks } = monthGridRange(date, settings.weekStartsOn);
  const occById = new Map(occurrences.map((o) => [o.id, o]));
  const colorOf = (occ) => calendars.get(occ.event.calendarId)?.color || '#0f6cbd';
  const workDays = new Set(settings.workDays);

  const head = h(
    'div',
    { class: 'mv-head' },
    Array.from({ length: 7 }, (_, i) => h('div', { class: 'mv-dow' }, format.weekdayLong(addDays(start, i)))),
  );

  const body = h('div', { class: 'mv-body', style: { gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` } });
  const weekEls = [];
  for (let w = 0; w < weeks; w++) {
    const weekStart = addDays(start, w * 7);
    const cells = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(weekStart, i);
      const label = d.getDate() === 1 ? `${format.monthShort(d)} ${d.getDate()}` : String(d.getDate());
      return h(
        'div',
        {
          class: [
            'mv-cell',
            d.getMonth() !== date.getMonth() && 'other-month',
            isSameDay(d, now) && 'today',
            !workDays.has(d.getDay()) && 'off-day',
          ]
            .filter(Boolean)
            .join(' '),
          dataset: { date: dateKey(d) },
        },
        h(
          'button',
          { class: 'mv-daynum', title: `Open ${format.fullDate(d)}`, onclick: () => handlers.onDayHeader(d) },
          label,
        ),
      );
    });
    const weekEl = h('div', { class: 'mv-week' }, cells);
    weekEls.push({ el: weekEl, weekStart });
    body.append(weekEl);
  }

  clear(root).append(h('div', { class: 'mv' }, head, body));

  // Now that the grid is in the DOM we know how many lanes fit in a cell.
  const cellHeight = weekEls[0].el.clientHeight;
  const maxLanes = Math.max(1, Math.floor((cellHeight - CELL_HEADER - 2) / LANE_HEIGHT));

  for (const { el, weekStart } of weekEls) {
    const weekEnd = addDays(weekStart, 7);
    const items = [];
    for (const occ of occurrences) {
      const overlaps = occ.end > occ.start ? occ.start < weekEnd && occ.end > weekStart : occ.start >= weekStart && occ.start < weekEnd;
      if (!overlaps) continue;
      const lastMoment = occ.end > occ.start ? new Date(occ.end.getTime() - 1) : occ.start;
      const startIdx = Math.max(0, diffDays(weekStart, occ.start));
      const endIdx = Math.min(6, diffDays(weekStart, lastMoment));
      items.push({ occ, startIdx, endIdx, allDay: occ.allDay, start: occ.start });
    }
    const { items: laned, laneCount } = layoutLanes(items);
    const visibleLanes = laneCount > maxLanes ? maxLanes - 1 : maxLanes;
    const hiddenPerDay = new Array(7).fill(0);

    for (const it of laned) {
      if (it.lane >= visibleLanes) {
        for (let i = it.startIdx; i <= it.endIdx; i++) hiddenPerDay[i]++;
        continue;
      }
      const occ = it.occ;
      const multiDay = it.endIdx > it.startIdx || occ.allDay;
      const startsBefore = occ.start < addDays(weekStart, it.startIdx);
      const endsAfter = occ.end > addDays(weekStart, it.endIdx + 1);
      el.append(
        h(
          'div',
          {
            class: [
              'bar',
              multiDay ? 'filled' : 'timed',
              `show-${occ.event.showAs || 'busy'}`,
              startsBefore && 'cont-left',
              endsAfter && 'cont-right',
            ]
              .filter(Boolean)
              .join(' '),
            dataset: { occ: occ.id },
            title: `${occ.allDay ? '' : `${format.time(occ.start)} `}${displayTitle(occ.event)}`,
            style: {
              '--ev': colorOf(occ),
              left: `calc(${(it.startIdx / 7) * 100}% + 3px)`,
              width: `calc(${((it.endIdx - it.startIdx + 1) / 7) * 100}% - 7px)`,
              top: `${CELL_HEADER + it.lane * LANE_HEIGHT}px`,
            },
          },
          multiDay ? null : h('span', { class: 'dot' }),
          !occ.allDay && !startsBefore ? h('span', { class: 'bar-time' }, format.time(occ.start)) : null,
          occ.recurring ? h('span', { class: 'bar-icon', html: icons.repeat }) : null,
          h('span', { class: 'bar-title' }, displayTitle(occ.event)),
          (() => {
            const t = todoProgress(occ.event, occ.key);
            return t.total ? h('span', { class: 'bar-tasks', title: `${t.done} of ${t.total} to-dos done` }, `${t.done}/${t.total}`) : null;
          })(),
        ),
      );
    }

    hiddenPerDay.forEach((count, i) => {
      if (!count) return;
      const d = addDays(weekStart, i);
      el.append(
        h(
          'button',
          {
            class: 'mv-more no-drag',
            style: {
              left: `calc(${(i / 7) * 100}% + 3px)`,
              width: `calc(${100 / 7}% - 7px)`,
              top: `${CELL_HEADER + visibleLanes * LANE_HEIGHT}px`,
            },
            onclick: () => handlers.onDayHeader(d),
          },
          `+${count} more`,
        ),
      );
    });
  }

  attachDayInteractions(body, {
    occById,
    onSelectRange: ({ start: s, end, rect, clear: c }) => handlers.onSelectRange({ start: s, end, allDay: true, rect, clear: c }),
    onOpen: handlers.onOpen,
    onEdit: handlers.onEdit,
    onMove: handlers.onMove,
  });

  return {};
}
