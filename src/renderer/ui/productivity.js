// Productivity page: focused time, pomodoros, to-dos done and calendar time,
// over a week, month or year, with a breakdown by label.

import { addDays, addMonths, format, startOfMonth, startOfWeek } from '../lib/dates.js';
import { LABEL_COLORS, UNLABELED, colorPair } from '../lib/labels.js';
import { NO_LABEL, formatDuration, productivityStats } from '../lib/stats.js';
import { store } from '../store.js';
import { MINUTE_STEPS, columnChart } from './charts.js';
import { clear, h } from './dom.js';
import { icons } from './icons.js';
import { labelColorStyle } from './labels-ui.js';

let savedScroll = 0;
let resizeObserver = null;

export function prodRange(date, range, weekStartsOn) {
  if (range === 'year') {
    const start = new Date(date.getFullYear(), 0, 1);
    return { start, end: new Date(date.getFullYear() + 1, 0, 1), unit: 'month' };
  }
  if (range === 'month') {
    const start = startOfMonth(date);
    return { start, end: addMonths(start, 1), unit: 'day' };
  }
  const start = startOfWeek(date, weekStartsOn);
  return { start, end: addDays(start, 7), unit: 'day' };
}

function previousRange({ start }, range, weekStartsOn) {
  if (range === 'year') return prodRange(new Date(start.getFullYear() - 1, 0, 1), range, weekStartsOn);
  if (range === 'month') return prodRange(addMonths(start, -1), range, weekStartsOn);
  return prodRange(addDays(start, -7), range, weekStartsOn);
}

export function prodRangeTitle(date, range, weekStartsOn) {
  if (range === 'year') return String(date.getFullYear());
  if (range === 'month') return format.monthYear(date);
  const { start, end } = prodRange(date, range, weekStartsOn);
  const f = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  return f.formatRange ? f.formatRange(start, addDays(end, -1)) : `${f.format(start)} – ${f.format(addDays(end, -1))}`;
}

const PERIOD_WORD = { week: 'last week', month: 'last month', year: 'last year' };

function statTile(label, value, sub, delta) {
  return h(
    'div',
    { class: 'stat-tile' },
    h('div', { class: 'stat-label' }, label),
    h('div', { class: 'stat-value' }, value),
    sub ? h('div', { class: 'stat-sub' }, sub) : null,
    delta,
  );
}

function deltaLine(current, previous, period, fmt) {
  const diff = current - previous;
  if (!previous && !current) return null;
  const dir = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
  const arrow = { up: '▲', down: '▼', flat: '–' }[dir];
  const text = dir === 'flat' ? `Same as ${period}` : `${fmt(Math.abs(diff))} ${dir === 'up' ? 'more' : 'less'} than ${period}`;
  return h('div', { class: `stat-delta ${dir}` }, h('span', { class: 'delta-arrow', 'aria-hidden': 'true' }, arrow), text);
}

/**
 * @param {HTMLElement} root
 * @param {object} p { date, range, settings, onStartFocus }
 */
export function renderProductivity(root, { date, range, settings, onStartFocus }) {
  const prev = root.querySelector('.prod-page');
  if (prev) savedScroll = prev.scrollTop;
  resizeObserver?.disconnect();

  const r = prodRange(date, range, settings.weekStartsOn);
  const pr = previousRange(r, range, settings.weekStartsOn);
  const common = { events: store.events, sessions: store.data.focusSessions, labels: store.labels, weekStartsOn: settings.weekStartsOn };
  const stats = productivityStats({ ...common, ...r });
  const before = productivityStats({ ...common, ...pr });
  const t = stats.totals;
  const period = PERIOD_WORD[range];

  // Series for the focus chart: labels in their defined (fixed) order, then "No label".
  const labelById = new Map(store.labels.map((l) => [l.id, l]));
  const usedIds = new Set(stats.buckets.flatMap((b) => [...b.focus.keys()]));
  const series = [
    ...store.labels.filter((l) => usedIds.has(l.id)).map((l) => {
      const { light, dark } = colorPair(l.color);
      return { id: l.id, name: `@${l.name}`, light, dark };
    }),
    ...(usedIds.has(NO_LABEL) ? [{ id: NO_LABEL, name: 'No label', ...UNLABELED }] : []),
  ];

  const categories = stats.buckets.map((b, i) => {
    let label;
    if (r.unit === 'month') label = format.monthShort(b.start);
    else if (range === 'week') label = `${format.weekdayShort(b.start)} ${b.start.getDate()}`;
    else label = b.start.getDate() === 1 || (i + 1) % 5 === 0 ? String(b.start.getDate()) : '';
    const title = r.unit === 'month' ? format.monthYear(b.start) : format.fullDate(b.start);
    return { label, title };
  });

  const tiles = h(
    'div',
    { class: 'stat-tiles' },
    statTile('Focused time', formatDuration(t.focusMinutes), `${t.sessions} session${t.sessions === 1 ? '' : 's'}`, deltaLine(t.focusMinutes, before.totals.focusMinutes, period, formatDuration)),
    statTile('Pomodoros completed', String(t.pomodoros), `${settings.pomodoro.work}-minute focus periods`, deltaLine(t.pomodoros, before.totals.pomodoros, period, String)),
    statTile(
      'To-dos done',
      t.tasksTotal ? `${t.tasksDone} of ${t.tasksTotal}` : '0',
      t.tasksTotal ? `${Math.round((t.tasksDone / t.tasksTotal) * 100)}% complete` : 'No to-dos in this period',
      deltaLine(t.tasksDone, before.totals.tasksDone, period, String),
    ),
    statTile('Time in calendar events', formatDuration(t.eventMinutes), 'Timed events, all labels'),
  );

  const focusChart = h('div', { class: 'chart-host' });
  const taskChart = h('div', { class: 'chart-host' });
  const noFocus = !t.focusMinutes;
  const unitWord = r.unit === 'month' ? 'month' : 'day';

  const focusCard = h(
    'section',
    { class: 'prod-card' },
    h('h3', null, 'Focused time'),
    h('div', { class: 'card-sub' }, `Per ${unitWord}, by label`),
    noFocus
      ? h(
          'div',
          { class: 'prod-empty' },
          h('span', { html: icons.timer }),
          h('div', null, 'No focus sessions in this period yet. Open an event that is happening now and press "Start focus session", or start one from the Focus page.'),
          h('button', { class: 'btn', onclick: onStartFocus }, 'Go to Focus'),
        )
      : focusChart,
  );
  const taskCard = h(
    'section',
    { class: 'prod-card' },
    h('h3', null, 'To-dos completed'),
    h('div', { class: 'card-sub' }, `Per ${unitWord}, counted on the day of their event`),
    t.tasksTotal ? taskChart : h('div', { class: 'prod-empty' }, h('span', { html: icons.checklist }), h('div', null, 'No to-dos in this period.')),
  );

  // By label
  const labelName = (id) => (id === NO_LABEL ? 'No label' : `@${labelById.get(id)?.name ?? '?'}`);
  const labelSwatch = (id) => {
    const l = labelById.get(id);
    return h('span', { class: 'label-dot', style: l ? labelColorStyle(l.color) : { '--label-light': UNLABELED.light, '--label-dark': UNLABELED.dark } });
  };
  const byLabelCard = h(
    'section',
    { class: 'prod-card' },
    h('h3', null, 'By label'),
    h('div', { class: 'card-sub' }, 'Label events by typing @work, @lecture… in their title. Manage labels in Settings.'),
    stats.byLabel.length
      ? h(
          'table',
          { class: 'prod-table' },
          h('thead', null, h('tr', null, h('th', null, 'Label'), h('th', null, 'Focused'), h('th', null, 'In calendar'), h('th', null, 'To-dos done'))),
          h(
            'tbody',
            null,
            stats.byLabel.map((row) =>
              h(
                'tr',
                null,
                h('th', null, h('span', { class: 'label-cell' }, labelSwatch(row.id), labelName(row.id))),
                h('td', null, formatDuration(row.focusMinutes)),
                h('td', null, formatDuration(row.eventMinutes)),
                h('td', null, row.tasksTotal ? `${row.tasksDone} of ${row.tasksTotal}` : '–'),
              ),
            ),
          ),
        )
      : h('div', { class: 'prod-empty' }, h('div', null, 'Nothing recorded in this period.')),
    stats.byLabel.length ? h('div', { class: 'field-hint' }, 'An event with several labels counts toward each of them.') : null,
  );

  // Recent sessions
  const recent = stats.sessions.slice(0, 8);
  const recentCard = h(
    'section',
    { class: 'prod-card' },
    h('h3', null, 'Focus sessions'),
    recent.length
      ? h(
          'ul',
          { class: 'session-list' },
          recent.map((s) => {
            const start = new Date(s.start);
            const lbls = (s.target?.labelIds || []).map((id) => labelById.get(id)).filter(Boolean);
            return h(
              'li',
              null,
              h('span', { class: 'session-when' }, `${format.dayMonth(start)} · ${format.time(start)}`),
              h('span', { class: 'session-what' }, s.target?.title || (lbls.length ? 'Focus' : 'Free focus'), ...lbls.map((l) => h('span', { class: 'label-chip', style: labelColorStyle(l.color) }, h('span', { class: 'label-dot' }), l.name))),
              h('span', { class: 'session-mins' }, formatDuration(s.minutes)),
              h('span', { class: `session-state ${s.completed ? 'done' : ''}` }, s.completed ? '✓ Completed' : 'Stopped early'),
            );
          }),
        )
      : h('div', { class: 'prod-empty' }, h('div', null, 'Your focus sessions will appear here.')),
  );

  const page = h('div', { class: 'prod-page' }, h('div', { class: 'prod-inner' }, tiles, h('div', { class: 'prod-grid' }, focusCard, taskCard, byLabelCard, recentCard)));
  clear(root).append(page);
  page.scrollTop = savedScroll;

  const draw = () => {
    if (!noFocus && focusChart.isConnected) {
      columnChart(focusChart, {
        categories,
        series,
        value: (i, id) => stats.buckets[i].focus.get(id) || 0,
        format: formatDuration,
        tick: (v) => (v === 0 ? '0' : v % 60 === 0 ? `${v / 60}h` : `${v}m`),
        steps: MINUTE_STEPS,
        tooltipExtra: (i) => {
          const p = stats.buckets[i].pomodoros;
          return p ? `${p} pomodoro${p === 1 ? '' : 's'} completed` : '';
        },
        ariaLabel: `Focused time per ${unitWord}`,
      });
    }
    if (t.tasksTotal && taskChart.isConnected) {
      const blue = LABEL_COLORS[0];
      columnChart(taskChart, {
        categories,
        series: [{ id: 'done', name: 'To-dos done', light: blue.light, dark: blue.dark }],
        value: (i) => stats.buckets[i].tasksDone,
        tooltipExtra: (i) => (stats.buckets[i].tasksTotal ? `${stats.buckets[i].tasksDone} of ${stats.buckets[i].tasksTotal} done` : 'No to-dos'),
        ariaLabel: `To-dos completed per ${unitWord}`,
      });
    }
  };
  draw();

  // Redraw the charts when the window is resized.
  let lastWidth = page.clientWidth;
  let timer;
  resizeObserver = new ResizeObserver(() => {
    if (Math.abs(page.clientWidth - lastWidth) < 4) return;
    lastWidth = page.clientWidth;
    clearTimeout(timer);
    timer = setTimeout(draw, 80);
  });
  resizeObserver.observe(page);
}
