// "To Do" page: every to-do from the events in the chosen day, week or month,
// grouped by day and by event.

import { addDays, addMonths, dateKey, format, isSameDay, startOfMonth, startOfWeek } from '../lib/dates.js';
import { occurrencesInRange } from '../lib/recurrence.js';
import { todosFor } from '../lib/todos.js';
import { clear, h } from './dom.js';
import { icons } from './icons.js';
import { displayTitle, labelChips } from './labels-ui.js';

let savedScroll = 0;
let pendingFocus = null; // occurrence id whose "add" box should get focus after re-render

export function todoRange(date, range, weekStartsOn) {
  if (range === 'day') return { start: date, end: addDays(date, 1) };
  if (range === 'month') {
    const start = startOfMonth(date);
    return { start, end: addMonths(start, 1) };
  }
  const start = startOfWeek(date, weekStartsOn);
  return { start, end: addDays(start, 7) };
}

export function todoRangeTitle(date, range, weekStartsOn) {
  if (range === 'day') return format.fullDate(date);
  if (range === 'month') return format.monthYear(date);
  const { start, end } = todoRange(date, range, weekStartsOn);
  const f = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  return f.formatRange ? f.formatRange(start, addDays(end, -1)) : `${f.format(start)} – ${f.format(addDays(end, -1))}`;
}

/**
 * @param {HTMLElement} root
 * @param {object} p { date, range, events, calendars (Map), visible (Set), settings, hideDone, handlers }
 *   handlers: onToggle(occ, todoId, done), onAdd(occ, text), onRemove(occ, todoId), onOpen(occ), onCreate()
 */
export function renderTodoPage(root, p) {
  const { date, range, events, calendars, visible, settings, hideDone, handlers } = p;
  const prev = root.querySelector('.todo-page');
  if (prev) savedScroll = prev.scrollTop;

  const { start, end } = todoRange(date, range, settings.weekStartsOn);
  const occs = occurrencesInRange(events, visible, start, end, { weekStartsOn: settings.weekStartsOn })
    .filter((o) => (o.event.todos || []).length)
    // Group multi-day events under the first visible day.
    .map((o) => ({ occ: o, day: o.start < start ? start : o.start, tasks: todosFor(o.event, o.key) }));

  let total = 0;
  let done = 0;
  for (const o of occs) {
    total += o.tasks.length;
    done += o.tasks.filter((t) => t.done).length;
  }

  // ----- Summary -----
  const pct = total ? Math.round((done / total) * 100) : 0;
  const rangeWord = { day: 'today', week: 'this week', month: 'this month' }[range];
  const isCurrent = date && isSameDay(todoRange(new Date(), range, settings.weekStartsOn).start, start);
  const summary = h(
    'div',
    { class: 'todo-summary' },
    h(
      'div',
      { class: 'ts-text' },
      h('div', { class: 'ts-big' }, total ? `${done} of ${total}` : 'No to-dos'),
      h('div', { class: 'ts-sub' }, total ? `to-dos done ${isCurrent ? rangeWord : 'in this period'}` : `Nothing planned ${isCurrent ? rangeWord : 'in this period'}`),
    ),
    total
      ? h(
          'div',
          { class: 'ts-progress' },
          h('div', { class: 'ts-bar' }, h('div', { class: 'ts-fill', style: { width: `${pct}%` } })),
          h('span', { class: 'ts-pct' }, `${pct}%`),
        )
      : null,
  );

  // ----- Days -----
  const byDay = new Map();
  for (const o of occs) {
    const k = dateKey(o.day);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(o);
  }

  const days = [...byDay.entries()].map(([key, items]) => {
    const day = items[0].day;
    const dayDone = items.reduce((n, o) => n + o.tasks.filter((t) => t.done).length, 0);
    const dayTotal = items.reduce((n, o) => n + o.tasks.length, 0);
    const cards = items
      .map((o) => eventCard(o, { calendars, hideDone, handlers }))
      .filter(Boolean);
    if (!cards.length) return null;
    return h(
      'section',
      { class: `todo-day${isSameDay(day, new Date()) ? ' today' : ''}`, dataset: { date: key } },
      h(
        'h3',
        { class: 'todo-day-title' },
        h('span', null, isSameDay(day, new Date()) ? `Today · ${format.fullDate(day)}` : format.fullDate(day)),
        h('span', { class: 'todo-count' }, `${dayDone}/${dayTotal}`),
      ),
      cards,
    );
  }).filter(Boolean);

  const empty = h(
    'div',
    { class: 'todo-empty' },
    h('div', { class: 'todo-empty-icon', html: icons.checklist }),
    h('div', { class: 'todo-empty-title' }, total && hideDone ? 'All done. Nice work!' : 'No to-dos here yet'),
    h(
      'div',
      { class: 'todo-empty-text' },
      total && hideDone
        ? 'Completed to-dos are hidden. Use "Show completed" to see them.'
        : 'Drag on the calendar to create an event and add its to-do list, or add tasks to an existing event.',
    ),
    total && hideDone ? null : h('button', { class: 'btn primary', onclick: handlers.onCreate }, h('span', { html: icons.add }), 'New event'),
  );

  const page = h('div', { class: 'todo-page' }, h('div', { class: 'todo-inner' }, summary, days.length ? days : empty));
  clear(root).append(page);
  page.scrollTop = savedScroll;

  if (pendingFocus) {
    const input = page.querySelector(`.todo-add-input[data-occ="${CSS.escape(pendingFocus)}"]`);
    pendingFocus = null;
    input?.focus();
  }
}

function eventCard({ occ, tasks }, { calendars, hideDone, handlers }) {
  const cal = calendars.get(occ.event.calendarId);
  const shown = hideDone ? tasks.filter((t) => !t.done) : tasks;
  if (!shown.length && hideDone) return null;
  const doneCount = tasks.filter((t) => t.done).length;
  const when = occ.allDay ? 'All day' : `${format.time(occ.start)} – ${format.time(occ.end)}`;

  const addInput = h('input', {
    class: 'todo-add-input',
    type: 'text',
    placeholder: occ.recurring ? 'Add a to-do (to every occurrence)' : 'Add a to-do',
    'aria-label': `Add a to-do to ${displayTitle(occ.event)}`,
    dataset: { occ: occ.id },
    onkeydown: (e) => {
      if (e.key !== 'Enter') return;
      const text = e.target.value.trim();
      if (!text) return;
      e.preventDefault();
      pendingFocus = occ.id;
      handlers.onAdd(occ, text);
    },
  });

  return h(
    'article',
    { class: 'todo-card', style: { '--ev': cal?.color || '#0f6cbd' } },
    h(
      'header',
      { class: 'todo-card-head' },
      h('span', { class: 'todo-card-time' }, when),
      h(
        'button',
        { class: 'todo-card-title', title: 'Open in calendar', onclick: () => handlers.onOpen(occ) },
        occ.recurring ? h('span', { class: 'ev-icon', html: icons.repeat }) : null,
        displayTitle(occ.event),
      ),
      labelChips(occ.event),
      h('span', { class: `todo-card-progress${doneCount === tasks.length ? ' all-done' : ''}` }, `${doneCount}/${tasks.length}`),
    ),
    h(
      'ul',
      { class: 'todo-card-list' },
      shown.map((t) =>
        h(
          'li',
          { class: 'todo-card-item' },
          h(
            'label',
            { class: 'todo-check' },
            h('input', { type: 'checkbox', checked: t.done, onchange: (e) => handlers.onToggle(occ, t.id, e.target.checked) }),
            h('span', { class: `todo-label${t.done ? ' done' : ''}` }, t.text),
          ),
          h('button', {
            class: 'icon-btn small todo-remove',
            title: occ.recurring ? 'Delete this to-do from every occurrence' : 'Delete to-do',
            'aria-label': `Delete ${t.text}`,
            html: icons.close,
            onclick: () => handlers.onRemove(occ, t.id),
          }),
        ),
      ),
    ),
    h('div', { class: 'todo-add' }, h('span', { class: 'todo-add-icon', html: icons.add }), addInput),
  );
}
