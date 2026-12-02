// The on-screen alert pop-up (a small window of its own; see src/main/alerts.js).
// Shows reminders and focus timer announcements, and plays their sounds.

import { SNOOZE_CHOICES, snoozeLabel } from './lib/alerts.js';
import { addDays, format, formatRange, isSameDay, startOfDay } from './lib/dates.js';
import { startsIn } from './lib/reminders.js';
import { playSound } from './lib/sounds.js';
import { clear, h } from './ui/dom.js';
import { icons } from './ui/icons.js';

const api = window.alertApi;
const root = document.getElementById('alerts');

let items = [];
const snoozeOpen = new Set(); // reminders showing their snooze choices
let live = []; // [{ el, item }] countdowns updated every second

const act = (item, action, arg) => api.act(item?.id ?? null, action, arg);

// ---------- Text ----------

function dayName(d, now) {
  const today = startOfDay(now);
  if (isSameDay(d, today)) return 'Today';
  if (isSameDay(d, addDays(today, 1))) return 'Tomorrow';
  return null;
}

/** "Today · 10:00 – 10:30", or the full date when it isn't today or tomorrow. */
function whenText(item, now) {
  const start = new Date(item.start);
  const end = new Date(item.end);
  const day = dayName(start, now);
  if (item.allDay) return day ? `${day} · All day` : formatRange(start, end, true);
  if (day && isSameDay(start, end)) return `${day} · ${format.time(start)} – ${format.time(end)}`;
  return formatRange(start, end, false);
}

const mmss = (ms) => {
  const total = Math.ceil(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

function countdownText(item, now) {
  if (item.kind === 'reminder') return item.allDay ? '' : startsIn(new Date(item.start), now.getTime());
  if (item.kind === 'focus' && item.endsAt) {
    return `${item.tone === 'break' ? 'Break' : 'Focus session'} ends in ${mmss(Math.max(0, item.endsAt - now.getTime()))}`;
  }
  return '';
}

// ---------- Cards ----------

const KIND = {
  reminder: { label: 'Reminder', icon: () => icons.bell, open: 'Open event' },
  focus: { label: 'Focus timer', icon: (item) => (item.tone === 'break' ? icons.coffee : icons.timer), open: 'Open the focus timer' },
  info: { label: 'Calendar App', icon: () => icons.calendar, open: 'Open Calendar App' },
};

function button(label, onclick, { primary = false } = {}) {
  return h('button', { type: 'button', class: `btn${primary ? ' primary' : ''}`, onclick }, label);
}

function reminderActions(item) {
  if (snoozeOpen.has(item.id)) {
    const back = () => {
      snoozeOpen.delete(item.id);
      render();
    };
    return h(
      'div',
      { class: 'card-actions snooze', role: 'group', 'aria-label': 'Snooze for' },
      h('div', { class: 'snooze-head' }, h('span', null, 'Snooze for'), h('button', { type: 'button', class: 'btn link', onclick: back }, 'Cancel')),
      SNOOZE_CHOICES.map((m) => h('button', { type: 'button', class: 'btn chip', onclick: () => act(item, 'snooze', m) }, snoozeLabel(m))),
    );
  }
  return h(
    'div',
    { class: 'card-actions' },
    button('Open', () => act(item, 'open')),
    button('Snooze', () => {
      snoozeOpen.add(item.id);
      render();
      root.querySelector(`[data-id="${CSS.escape(item.id)}"] .chip`)?.focus();
    }),
    h('span', { class: 'spacer' }),
    button('Dismiss', () => act(item, 'dismiss'), { primary: true }),
  );
}

function focusActions(item) {
  const actions = item.actions?.length ? item.actions : [{ id: 'dismiss', label: 'OK', primary: true }];
  return h(
    'div',
    { class: 'card-actions' },
    actions.filter((a) => !a.primary).map((a) => button(a.label, () => act(item, a.id))),
    h('span', { class: 'spacer' }),
    actions.filter((a) => a.primary).map((a) => button(a.label, () => act(item, a.id), { primary: true })),
  );
}

function card(item, now) {
  const kind = KIND[item.kind] || KIND.info;
  const countdown = h('div', { class: 'card-countdown' }, countdownText(item, now));
  if (countdown.textContent) live.push({ el: countdown, item });
  else countdown.hidden = true;

  const meta =
    item.kind === 'reminder'
      ? [
          h('div', { class: 'card-meta' }, h('span', { html: icons.clock }), whenText(item, now)),
          item.location ? h('div', { class: 'card-meta' }, h('span', { html: icons.location }), item.location) : null,
        ]
      : [
          item.body ? h('div', { class: 'card-body' }, item.body) : null,
          item.meta ? h('div', { class: 'card-meta' }, item.meta) : null,
        ];

  return h(
    'article',
    {
      class: `card kind-${item.kind}${item.tone ? ` tone-${item.tone}` : ''}`,
      dataset: { id: item.id },
      style: item.color ? { '--card-color': item.color } : null,
      'aria-label': `${kind.label}: ${item.title}`,
    },
    h(
      'div',
      { class: 'card-head' },
      h('span', { class: 'card-kind' }, h('span', { html: kind.icon(item) }), kind.label),
      h('button', { type: 'button', class: 'icon-btn small', title: 'Dismiss', 'aria-label': `Dismiss ${item.title}`, html: icons.close, onclick: () => act(item, 'dismiss') }),
    ),
    h('button', { type: 'button', class: 'card-title', title: kind.open, onclick: () => act(item, 'open') }, item.title),
    countdown,
    meta,
    item.kind === 'reminder' ? reminderActions(item) : item.kind === 'focus' ? focusActions(item) : null,
  );
}

function render() {
  const now = new Date();
  live = [];
  for (const id of snoozeOpen) if (!items.some((i) => i.id === id)) snoozeOpen.delete(id);
  const head =
    items.length > 1
      ? h(
          'div',
          { class: 'alerts-head' },
          h('span', null, `${items.length} alerts`),
          h('button', { type: 'button', class: 'btn link', onclick: () => act(null, 'dismiss-all') }, 'Dismiss all'),
        )
      : null;
  clear(root).append(...[head, ...items.map((item) => card(item, now))].filter(Boolean));
}

// ---------- Wiring ----------

api.onItems((list) => {
  items = Array.isArray(list) ? list : [];
  render();
});

api.onPlay(({ sound, volume } = {}) => playSound(sound, volume));

// Tell the main process how tall the content is so the window fits it.
new ResizeObserver(() => api.resize(Math.ceil(root.getBoundingClientRect().height))).observe(root);

setInterval(() => {
  const now = new Date();
  for (const { el, item } of live) el.textContent = countdownText(item, now);
}, 1000);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && items[0]) act(items[0], 'dismiss');
});

api.ready();
