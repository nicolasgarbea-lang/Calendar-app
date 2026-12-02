// Focus page: a Pomodoro timer that can be attached to a calendar event.
// The timer keeps running while you use other pages (or with the window closed),
// records focused time for the Productivity page, and pops up an alert with a
// sound when a focus period or break ends.

import { focusAlert } from '../lib/alerts.js';
import { addDays, format, startOfDay } from '../lib/dates.js';
import { advance, idleTimer, pause, phaseLength, remainingMs, skip, start, stop } from '../lib/pomodoro.js';
import { occurrencesInRange } from '../lib/recurrence.js';
import { playSound } from '../lib/sounds.js';
import { formatDuration } from '../lib/stats.js';
import { todosFor } from '../lib/todos.js';
import { store } from '../store.js';
import { clear, h } from './dom.js';
import { toast } from './dialog.js';
import { icons } from './icons.js';
import { displayTitle, eventLabels, labelChips } from './labels-ui.js';
import { todoChecklist } from './todolist.js';

const api = window.calendarApi;
const PHASE_NAMES = { work: 'Focus', short: 'Short break', long: 'Long break' };
const RING_R = 118;
const RING_LEN = 2 * Math.PI * RING_R;

let live = null; // references to elements updated every second
let onStructureChange = () => {};

const cfg = () => store.settings.pomodoro;
const timer = () => store.data.timer;

// ---------- Timer engine ----------

/** Starts the once-a-second ticker. `onChange` re-renders the app when the timer state changes. */
export function initFocus({ onChange }) {
  onStructureChange = onChange;
  // A phase that ended while the app was closed is completed and recorded, but
  // nothing is auto-started in the past.
  const t = timer();
  if (t.status === 'running' && t.endsAt <= Date.now()) {
    const r = advance(t, Date.now(), { ...cfg(), autoStartBreaks: false, autoStartWork: false });
    store.addFocusSessions(r.logs);
    store.setTimer(r.timer);
  }
  setInterval(tick, 1000);
  tick();

  // Buttons pressed on the pop-up alert. Checked against the current state, in
  // case the timer was already started from the window in the meantime.
  api?.onFocusAction?.((action) => {
    const t = timer();
    if (action === 'start' && t.status !== 'running') toggle();
    else if (action === 'skip' && t.phase !== 'work') {
      skipPhase();
      if (timer().status !== 'running') toggle();
    }
  });
}

function tick() {
  const t = timer();
  if (t.status === 'running' && t.endsAt <= Date.now()) {
    const r = advance(t, Date.now(), cfg());
    commit(r.timer, r.logs);
    // If several periods ended at once (e.g. the computer was asleep), only the latest matters.
    const last = r.alerts.at(-1);
    if (last) announce(last);
  }
  updateLive();
}

function commit(next, logs = []) {
  store.addFocusSessions(logs);
  store.setTimer(next);
  onStructureChange();
}

/** The user is handling the timer themselves, so its pop-up alert is no longer needed. */
function clearAlert() {
  api?.dismissAlert?.('focus');
}

export function isActive() {
  return timer().status !== 'idle';
}

export function toggle() {
  const t = timer();
  clearAlert();
  commit(t.status === 'running' ? pause(t, Date.now()) : start(t, Date.now(), cfg()));
}

export function skipPhase() {
  clearAlert();
  const r = skip(timer(), Date.now(), cfg());
  commit(r.timer, r.logs);
}

export function stopSession() {
  clearAlert();
  const r = stop(timer(), Date.now());
  commit(r.timer, r.logs);
  if (r.logs.length) toast(`Recorded ${formatDuration(r.logs[0].minutes)} of focus`);
}

function targetFor(occ) {
  return {
    eventId: occ.event.id,
    occurrenceKey: occ.key,
    occurrenceId: occ.id,
    title: displayTitle(occ.event),
    labelIds: eventLabels(occ.event).map((l) => l.id),
  };
}

/** Starts a focus period for an event occurrence (ends any current session first). */
export function startForOccurrence(occ) {
  clearAlert();
  const now = Date.now();
  const stopped = stop(timer(), now);
  store.addFocusSessions(stopped.logs);
  commit(start(idleTimer(targetFor(occ)), now, cfg()));
}

function setTarget(target) {
  commit({ ...timer(), target });
}

function setPhase(phase) {
  const t = timer();
  if (t.status === 'running' || t.status === 'paused') return;
  clearAlert();
  commit({ ...idleTimer(t.target), cycle: t.cycle, phase, status: 'waiting', remainingMs: phaseLength(phase, cfg()) });
}

// ---------- Alerts ----------

/** Pops up an alert (with a sound) when a focus period or break ends. */
function announce(change) {
  const c = cfg();
  const sound = c.sound !== false;
  const alert = focusAlert(change, c, timer().target);
  if (api?.showAlert) {
    api.showAlert({ ...alert, sound });
    return;
  }
  // Running in a plain browser (development): toast, sound and a browser notification.
  toast(`⏱ ${alert.title}. ${alert.body}`, { duration: 8000 });
  if (sound) playSound(alert.tone === 'break' ? 'break' : 'focus', store.settings.alertVolume);
  if ('Notification' in window && Notification.permission === 'granted') new Notification(alert.title, { body: alert.body });
}

// ---------- Live display (every second) ----------

const mmss = (ms) => {
  const total = Math.ceil(ms / 1000);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

function updateLive() {
  const t = timer();
  const now = Date.now();
  const rem = remainingMs(t, now, cfg());
  const total = phaseLength(t.phase, cfg());

  // Small timer in the left rail, and in the window title (shown in the taskbar).
  const pill = document.querySelector('#rail-focus .rail-timer');
  if (pill) {
    pill.hidden = t.status === 'idle';
    pill.textContent = t.status === 'waiting' ? 'Ready' : mmss(rem);
    pill.classList.toggle('paused', t.status !== 'running');
    pill.dataset.phase = t.phase;
  }
  document.title = t.status === 'running' ? `${mmss(rem)} · ${PHASE_NAMES[t.phase]} – Calendar` : 'Calendar';

  if (!live || !live.time.isConnected) return;
  live.time.textContent = mmss(rem);
  const progress = t.status === 'idle' ? 0 : 1 - rem / total;
  live.arc.style.strokeDashoffset = String(RING_LEN * (1 - Math.min(1, Math.max(0, progress))));
}

// ---------- Page ----------

function todaysOccurrences() {
  const today = startOfDay(new Date());
  const visible = new Set(store.calendars.filter((c) => c.visible !== false).map((c) => c.id));
  return occurrencesInRange(store.events, visible, today, addDays(today, 1), {
    weekStartsOn: store.settings.weekStartsOn,
  }).filter((o) => !o.allDay);
}

function findOccurrence(target) {
  if (!target?.eventId) return null;
  const ev = store.event(target.eventId);
  if (!ev) return null;
  const day = target.occurrenceKey ? new Date(`${target.occurrenceKey}T00:00`) : startOfDay(new Date());
  return (
    occurrencesInRange([ev], null, addDays(day, -1), addDays(day, 2), { weekStartsOn: store.settings.weekStartsOn }).find(
      (o) => o.id === target.occurrenceId || o.key === target.occurrenceKey,
    ) || null
  );
}

export function renderFocusPage(root, { onOpenOccurrence, onOpenProductivity }) {
  const t = timer();
  const c = cfg();
  const occ = findOccurrence(t.target);
  const status = t.status;

  // ----- Timer card -----
  const phaseTabs = h(
    'div',
    { class: 'phase-tabs', role: 'group', 'aria-label': 'Phase' },
    ['work', 'short', 'long'].map((p) =>
      h(
        'button',
        {
          class: `phase-tab${t.phase === p ? ' active' : ''}`,
          dataset: { phase: p },
          disabled: status === 'running' || status === 'paused' ? t.phase !== p : false,
          title: status === 'running' || status === 'paused' ? '' : `Switch to ${PHASE_NAMES[p].toLowerCase()}`,
          onclick: () => setPhase(p),
        },
        PHASE_NAMES[p],
      ),
    ),
  );

  const arc = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ring.setAttribute('viewBox', '0 0 280 280');
  ring.setAttribute('class', 'focus-ring');
  ring.setAttribute('aria-hidden', 'true');
  const track = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  for (const el of [track, arc]) {
    el.setAttribute('cx', '140');
    el.setAttribute('cy', '140');
    el.setAttribute('r', String(RING_R));
  }
  track.setAttribute('class', 'ring-track');
  arc.setAttribute('class', 'ring-arc');
  arc.style.strokeDasharray = String(RING_LEN);
  ring.append(track, arc);

  const time = h('div', { class: 'focus-time', role: 'timer', 'aria-live': 'off' });
  const statusText = {
    idle: 'Ready when you are',
    running: t.phase === 'work' ? 'Stay focused' : 'Relax and recharge',
    paused: 'Paused',
    waiting: t.phase === 'work' ? 'Break finished' : 'Focus period finished',
  }[status];
  const cycleInRound = t.phase === 'long' ? c.longEvery : t.cycle % c.longEvery;
  const dots = h(
    'div',
    { class: 'cycle-dots', title: `${cycleInRound} of ${c.longEvery} focus sessions before a long break` },
    Array.from({ length: c.longEvery }, (_, i) => h('span', { class: `cycle-dot${i < cycleInRound ? ' done' : ''}${i === cycleInRound && t.phase === 'work' && status !== 'idle' ? ' current' : ''}` })),
  );

  const mainLabel = {
    running: 'Pause',
    paused: 'Resume',
    idle: 'Start focus',
    waiting: t.phase === 'work' ? 'Start focus' : 'Start break',
  }[status];
  const controls = h(
    'div',
    { class: 'focus-controls' },
    h('button', {
      class: 'icon-btn round',
      title: 'Stop and record the session',
      'aria-label': 'Stop',
      html: icons.stop,
      disabled: status === 'idle',
      onclick: stopSession,
    }),
    h(
      'button',
      { class: 'btn primary focus-main-btn', onclick: toggle, title: 'Space' },
      h('span', { html: status === 'running' ? icons.pause : icons.play }),
      mainLabel,
    ),
    h('button', {
      class: 'icon-btn round',
      title: t.phase === 'work' ? 'Skip to break' : 'Skip break',
      'aria-label': 'Skip',
      html: icons.skip,
      onclick: skipPhase,
    }),
  );

  const timerCard = h(
    'section',
    { class: `focus-card focus-timer phase-${t.phase} status-${status}` },
    phaseTabs,
    h('div', { class: 'ring-wrap' }, ring, h('div', { class: 'ring-center' }, time, h('div', { class: 'focus-status' }, statusText), dots)),
    controls,
  );

  // ----- Working on -----
  const occs = todaysOccurrences();
  const now = new Date();
  const picker = h(
    'select',
    {
      class: 'input',
      'aria-label': 'Working on',
      onchange: (e) => {
        const chosen = occs.find((o) => o.id === e.target.value);
        setTarget(chosen ? targetFor(chosen) : { labelIds: t.target?.eventId ? [] : t.target?.labelIds || [] });
      },
    },
    h('option', { value: '', selected: !occ }, 'Nothing specific'),
    occs.map((o) =>
      h(
        'option',
        { value: o.id, selected: occ?.id === o.id },
        `${format.time(o.start)}  ${displayTitle(o.event)}${o.start <= now && now < o.end ? '  (now)' : ''}`,
      ),
    ),
    occ && !occs.some((o) => o.id === occ.id) ? h('option', { value: occ.id, selected: true }, displayTitle(occ.event)) : null,
  );

  let workingOn;
  if (occ) {
    workingOn = h(
      'div',
      { class: 'working-event' },
      h(
        'button',
        { class: 'working-title', title: 'Show in calendar', onclick: () => onOpenOccurrence(occ) },
        displayTitle(occ.event),
      ),
      h('div', { class: 'working-time' }, `${format.time(occ.start)} – ${format.time(occ.end)}`),
      labelChips(occ.event) || h('div', { class: 'field-hint' }, 'No label. Add one by typing @work in the event title.'),
    );
  } else {
    const labelSelect = h(
      'select',
      {
        class: 'input',
        'aria-label': 'Count this time as',
        onchange: (e) => setTarget({ labelIds: e.target.value ? [e.target.value] : [] }),
      },
      h('option', { value: '' }, 'No label'),
      store.labels.map((l) => h('option', { value: l.id, selected: t.target?.labelIds?.[0] === l.id }, `@${l.name}`)),
    );
    workingOn = h('label', { class: 'settings-field' }, h('span', { class: 'field-label' }, 'Count this time as'), labelSelect);
  }

  const tasks = occ ? todosFor(occ.event, occ.key) : [];
  const workingCard = h(
    'section',
    { class: 'focus-card' },
    h('h3', null, 'Working on'),
    picker,
    workingOn,
    tasks.length
      ? todoChecklist(tasks, (todoId, done) => store.setTodoDone(occ.event.id, occ.key, todoId, done, { quiet: true }))
      : null,
  );

  // ----- Today -----
  const today = startOfDay(new Date());
  const todays = store.data.focusSessions.filter((s) => new Date(s.start) >= today);
  const focusedToday = todays.reduce((n, s) => n + s.minutes, 0);
  const pomodorosToday = todays.filter((s) => s.completed).length;
  const todayCard = h(
    'section',
    { class: 'focus-card focus-today' },
    h('h3', null, 'Today'),
    h(
      'div',
      { class: 'today-stats' },
      h('div', null, h('div', { class: 'stat-value' }, formatDuration(focusedToday)), h('div', { class: 'stat-label' }, 'Focused')),
      h('div', null, h('div', { class: 'stat-value' }, String(pomodorosToday)), h('div', { class: 'stat-label' }, pomodorosToday === 1 ? 'Pomodoro' : 'Pomodoros')),
    ),
    h('button', { class: 'btn link', onclick: onOpenProductivity }, 'See your productivity →'),
  );

  // ----- Timer settings -----
  const num = (key, label, min, max, unit) =>
    h(
      'label',
      { class: 'pomo-field' },
      h('span', null, label),
      h(
        'span',
        { class: 'pomo-input' },
        h('input', {
          class: 'input narrow',
          type: 'number',
          min,
          max,
          value: c[key],
          onchange: (e) => {
            const v = Math.min(max, Math.max(min, Math.round(Number(e.target.value) || min)));
            store.updateSettings({ pomodoro: { ...cfg(), [key]: v } });
          },
        }),
        unit ? h('span', { class: 'unit' }, unit) : null,
      ),
    );
  const toggleField = (key, label) =>
    h(
      'label',
      { class: 'checkbox pomo-check' },
      h('input', {
        type: 'checkbox',
        checked: c[key] !== false,
        onchange: (e) => store.updateSettings({ pomodoro: { ...cfg(), [key]: e.target.checked } }),
      }),
      label,
    );
  const settingsCard = h(
    'section',
    { class: 'focus-card' },
    h('h3', null, 'Timer settings'),
    h(
      'div',
      { class: 'pomo-grid' },
      num('work', 'Focus', 1, 180, 'min'),
      num('short', 'Short break', 1, 60, 'min'),
      num('long', 'Long break', 1, 90, 'min'),
      num('longEvery', 'Long break after', 1, 12, 'sessions'),
    ),
    toggleField('autoStartBreaks', 'Start breaks automatically'),
    toggleField('autoStartWork', 'Start the next focus session automatically'),
    toggleField('sound', 'Play a sound when a period ends'),
    h('div', { class: 'field-hint' }, 'Changes apply from the next period.'),
  );

  const page = h(
    'div',
    { class: 'focus-page' },
    h('div', { class: 'focus-layout' }, h('div', { class: 'focus-col focus-primary' }, timerCard, todayCard), h('div', { class: 'focus-col focus-side' }, workingCard, settingsCard)),
  );
  clear(root).append(page);
  live = { time, arc };
  updateLive();
}

