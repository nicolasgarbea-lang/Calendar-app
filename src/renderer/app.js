// App controller: pages, navigation, rendering, and event actions.

import {
  addDays,
  addMinutes,
  addMonths,
  ceilToMinutes,
  dateKey,
  format,
  isSameDay,
  minutesIntoDay,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from './lib/dates.js';
import { eventsToIcs } from './lib/ics-export.js';
import { eventEnd, eventStart, occurrencesInRange } from './lib/recurrence.js';
import { dueReminders, startsIn } from './lib/reminders.js';
import { DEFAULT_REMINDER_SOUND, playSound } from './lib/sounds.js';
import { todosFor } from './lib/todos.js';
import { store } from './store.js';
import { $, h, isTyping } from './ui/dom.js';
import {
  closePopover,
  closeTopModal,
  confirmDialog,
  hasOpenModal,
  hasPopover,
  promptDialog,
  toast,
} from './ui/dialog.js';
import { openEditor } from './ui/editor.js';
import { icons } from './ui/icons.js';
import { MiniCalendar } from './ui/minical.js';
import { monthGridRange, renderMonth } from './ui/month.js';
import { openPeek, openQuickCreate } from './ui/popups.js';
import { attachSearch } from './ui/search.js';
import { applyBackground, openSettings } from './ui/settings.js';
import { renderCalendarList } from './ui/sidebar.js';
import { HOUR_HEIGHT, renderTimeGrid } from './ui/timegrid.js';
import { renderTodoPage, todoRange, todoRangeTitle } from './ui/todopage.js';
import { displayTitle } from './ui/labels-ui.js';
import { initFocus, isActive as focusActive, renderFocusPage, startForOccurrence, toggle as toggleFocus } from './ui/focus.js';
import { prodRange, prodRangeTitle, renderProductivity } from './ui/productivity.js';

const api = window.calendarApi;

const VIEWS = ['day', 'workweek', 'week', 'month'];
const TODO_RANGES = ['day', 'week', 'month'];
const PROD_RANGES = ['week', 'month', 'year'];
const PAGES = ['calendar', 'todo', 'focus', 'productivity'];

const state = {
  date: startOfDay(new Date()),
  today: startOfDay(new Date()),
};

let appInfo = null;
let viewHandle = null;
let peek = null; // { occ, pop, dirty }
let minical = null;
let lastCalendarId = null;

const page = () => (PAGES.includes(store.settings.page) ? store.settings.page : 'calendar');

// ---------- Ranges ----------

function visibleDays() {
  const s = store.settings;
  if (s.view === 'day') return [state.date];
  const weekStart = startOfWeek(state.date, s.weekStartsOn);
  const all = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  if (s.view === 'week') return all;
  const work = new Set(s.workDays);
  const days = all.filter((d) => work.has(d.getDay()));
  return days.length ? days : all;
}

function visibleRange() {
  const s = store.settings;
  if (page() === 'todo') return todoRange(state.date, s.todoRange, s.weekStartsOn);
  if (page() === 'productivity') return prodRange(state.date, s.productivityRange, s.weekStartsOn);
  if (page() === 'focus') return { start: startOfDay(new Date()), end: addDays(startOfDay(new Date()), 1) };
  if (s.view === 'month') {
    const { start, end } = monthGridRange(state.date, s.weekStartsOn);
    return { start, end };
  }
  const days = visibleDays();
  return { start: days[0], end: addDays(days[days.length - 1], 1) };
}

function rangeTitle() {
  const s = store.settings;
  if (page() === 'todo') return todoRangeTitle(state.date, s.todoRange, s.weekStartsOn);
  if (page() === 'productivity') return prodRangeTitle(state.date, s.productivityRange, s.weekStartsOn);
  if (page() === 'focus') return 'Focus';
  if (s.view === 'month') return format.monthYear(state.date);
  if (s.view === 'day') return format.fullDate(state.date);
  const days = visibleDays();
  const f = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  return f.formatRange ? f.formatRange(days[0], days[days.length - 1]) : `${f.format(days[0])} – ${f.format(days[days.length - 1])}`;
}

function navigate(direction) {
  const s = store.settings;
  const unit = page() === 'todo' ? s.todoRange : page() === 'productivity' ? s.productivityRange : s.view;
  if (page() === 'focus') return;
  if (direction === 0) state.date = startOfDay(new Date());
  else if (unit === 'year') state.date = new Date(state.date.getFullYear() + direction, 0, 1);
  else if (unit === 'month') state.date = addMonths(startOfMonth(state.date), direction);
  else if (unit === 'day') state.date = addDays(state.date, direction);
  else state.date = addDays(state.date, 7 * direction);
  minical.showMonthOf(state.date);
  render();
}

function goToDate(d, view) {
  state.date = startOfDay(d);
  minical.showMonthOf(state.date);
  if (view && view !== store.settings.view) store.updateSettings({ view });
  else render();
}

function setView(view) {
  if (!VIEWS.includes(view)) return;
  store.updateSettings({ view, page: 'calendar' });
}

function setTodoRange(range) {
  if (!TODO_RANGES.includes(range)) return;
  store.updateSettings({ todoRange: range });
}

function setPage(name) {
  if (name !== page()) store.updateSettings({ page: name });
}

function setProdRange(range) {
  if (!PROD_RANGES.includes(range)) return;
  store.updateSettings({ productivityRange: range });
}

/** "Start focus session" on an event happening now. */
async function startFocusFor(occ) {
  const t = store.data.timer;
  if (focusActive() && t.target?.occurrenceId !== occ.id) {
    const ok = await confirmDialog({
      title: 'Start a new focus session?',
      message: 'This ends the session that is running now (its focused time is kept).',
      buttons: [
        { label: 'Cancel', value: false },
        { label: 'Start new session', value: true, variant: 'primary' },
      ],
    });
    if (!ok) return;
  }
  if (!(focusActive() && t.target?.occurrenceId === occ.id)) startForOccurrence(occ);
  setPage('focus');
}

// ---------- Rendering ----------

function visibleCalendarIds() {
  return new Set(store.calendars.filter((c) => c.visible !== false).map((c) => c.id));
}

function render() {
  closePopover();
  const s = store.settings;
  const current = page();
  const calendars = new Map(store.calendars.map((c) => [c.id, c]));
  const visible = visibleCalendarIds();
  const range = visibleRange();
  const opts = { weekStartsOn: s.weekStartsOn };

  for (const name of PAGES) document.body.classList.toggle(`page-${name}`, current === name);
  document.body.classList.toggle('sidebar-collapsed', !s.sidebarOpen);
  applyTheme();
  applyBackground(s);

  // Left rail
  for (const btn of document.querySelectorAll('.rail-btn')) {
    const active = btn.dataset.page === current;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-current', active ? 'page' : 'false');
  }

  // Command bar
  $('#range-title').textContent = rangeTitle();
  for (const btn of document.querySelectorAll('#view-switcher button')) {
    const active = btn.dataset.view === s.view;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  for (const btn of document.querySelectorAll('#todo-switcher button')) {
    const active = btn.dataset.range === s.todoRange;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  for (const btn of document.querySelectorAll('#prod-switcher button')) {
    const active = btn.dataset.range === s.productivityRange;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  const hideDoneBtn = $('#hide-done-btn');
  hideDoneBtn.setAttribute('aria-pressed', String(!!s.hideDoneTodos));
  hideDoneBtn.lastChild.textContent = s.hideDoneTodos ? 'Show completed' : 'Hide completed';

  // Left pane
  const miniStart = startOfWeek(minical.month, s.weekStartsOn);
  const busyDays = new Set(
    occurrencesInRange(store.events, visible, miniStart, addDays(miniStart, 42), opts).flatMap((o) => {
      const keys = [];
      const last = o.allDay ? addDays(o.end, -1) : o.end;
      for (let d = startOfDay(o.start); d <= last && keys.length < 42; d = addDays(d, 1)) keys.push(dateKey(d));
      return keys;
    }),
  );
  const highlightRange = (current === 'calendar' && s.view === 'month') || current === 'focus' || s.productivityRange === 'year' && current === 'productivity' ? null : range;
  minical.render({
    selected: state.date,
    rangeStart: highlightRange ? highlightRange.start : range.start,
    rangeEnd: highlightRange ? highlightRange.end : range.start,
    weekStartsOn: s.weekStartsOn,
    busyDays,
  });
  renderCalendarList($('#calendar-list'), { onExport: exportCalendar });

  const root = $('#view');
  root.dataset.view = current === 'calendar' ? s.view : current;

  if (current === 'focus') {
    viewHandle = null;
    renderFocusPage(root, {
      onOpenOccurrence: (occ) => openOccurrence(occ.id, occ.start),
      onOpenProductivity: () => setPage('productivity'),
    });
    return;
  }
  if (current === 'productivity') {
    viewHandle = null;
    renderProductivity(root, { date: state.date, range: s.productivityRange, settings: s, onStartFocus: () => setPage('focus') });
    return;
  }

  if (current === 'todo') {
    viewHandle = null;
    renderTodoPage(root, {
      date: state.date,
      range: s.todoRange,
      events: store.events,
      calendars,
      visible,
      settings: s,
      hideDone: !!s.hideDoneTodos,
      handlers: {
        onToggle: (occ, todoId, done) => store.setTodoDone(occ.event.id, occ.key, todoId, done),
        onAdd: (occ, text) => store.addTodo(occ.event.id, text),
        onRemove: (occ, todoId) => store.removeTodo(occ.event.id, todoId),
        onOpen: (occ) => openOccurrence(occ.id, occ.start),
        onCreate: () => newEvent(),
      },
    });
    return;
  }

  const occurrences = occurrencesInRange(store.events, visible, range.start, range.end, opts);
  const handlers = {
    onSelectRange,
    onOpen: showPeek,
    onEdit: editOccurrence,
    onMove: moveOccurrence,
    onDayHeader: (d) => goToDate(d, 'day'),
  };
  if (s.view === 'month') {
    viewHandle = renderMonth(root, { date: state.date, occurrences, calendars, settings: s, handlers });
  } else {
    viewHandle = renderTimeGrid(root, { days: visibleDays(), occurrences, calendars, settings: s, handlers });
  }
}

function applyTheme() {
  const theme = store.settings.theme;
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  if (applyTheme.last !== theme) {
    applyTheme.last = theme;
    api?.setTheme(theme);
  }
}

/** Shows an occurrence on the calendar page and opens its card. */
function openOccurrence(occurrenceId, date) {
  state.date = startOfDay(date);
  minical.showMonthOf(state.date);
  if (page() !== 'calendar') store.updateSettings({ page: 'calendar' });
  else render();
  requestAnimationFrame(() => {
    const range = visibleRange();
    const occ = occurrencesInRange(store.events, null, range.start, range.end, {
      weekStartsOn: store.settings.weekStartsOn,
    }).find((o) => o.id === occurrenceId);
    if (!occ) return;
    if (!occ.allDay) viewHandle?.scrollToTime?.(occ.start);
    const el = document.querySelector(`[data-occ="${CSS.escape(occ.id)}"]`);
    if (el) {
      el.classList.add('flash');
      showPeek(occ, el.getBoundingClientRect());
    }
  });
}

// ---------- Event helpers ----------

function toStoredTimes({ allDay, start, end }) {
  if (allDay) return { allDay: true, start: dateKey(start), end: dateKey(end > start ? end : addDays(start, 1)) };
  return { allDay: false, start: start.toISOString(), end: (end >= start ? end : start).toISOString() };
}

function defaultCalendarId() {
  const visible = store.calendars.filter((c) => c.visible !== false);
  if (lastCalendarId && store.calendar(lastCalendarId)) return lastCalendarId;
  return (visible[0] || store.calendars[0]).id;
}

function draftFromEvent(ev, occ) {
  return {
    title: ev.title,
    calendarId: ev.calendarId,
    allDay: !!ev.allDay,
    start: occ ? occ.start : eventStart(ev),
    end: occ ? occ.end : eventEnd(ev),
    location: ev.location || '',
    description: ev.description || '',
    reminder: ev.reminder ?? null,
    showAs: ev.showAs || 'busy',
    recurrence: occ ? null : ev.recurrence,
    // One occurrence: its tasks with their done state. A series: the task template.
    todos: occ ? todosFor(ev, occ.key) : (ev.todos || []).map((t) => ({ id: t.id, text: t.text, done: !ev.recurrence && !!t.done })),
  };
}

function eventFieldsFromDraft(d) {
  return {
    title: d.title,
    calendarId: d.calendarId,
    ...toStoredTimes(d),
    location: d.location || '',
    description: d.description || '',
    reminder: d.reminder ?? null,
    showAs: d.showAs || 'busy',
    recurrence: d.recurrence || null,
    todos: d.todos || [],
  };
}

function createFromDraft(d) {
  lastCalendarId = d.calendarId;
  const ev = store.addEvent(eventFieldsFromDraft(d));
  const tasks = (ev.todos || []).length;
  toast(`Created "${displayTitle(ev)}"${tasks ? ` with ${tasks} to-do${tasks === 1 ? '' : 's'}` : ''}`, {
    action: { label: 'Undo', onClick: () => store.undo() },
    duration: 3500,
  });
}

function newDraft({ start, end, allDay }) {
  const s = store.settings;
  return {
    title: '',
    calendarId: defaultCalendarId(),
    allDay,
    start,
    end,
    location: '',
    description: '',
    reminder: allDay ? null : s.defaultReminder,
    showAs: allDay ? 'free' : 'busy',
    recurrence: null,
    todos: [],
  };
}

function newEvent(start, end, allDay = false) {
  const s = store.settings;
  let st = start;
  if (!st) {
    const now = new Date();
    st = isSameDay(state.date, now) ? ceilToMinutes(now, 30) : new Date(state.date.getFullYear(), state.date.getMonth(), state.date.getDate(), 9);
  }
  const en = end || (allDay ? addDays(st, 1) : addMinutes(st, s.defaultDuration || 30));
  openEditor({ heading: 'New event', draft: newDraft({ start: st, end: en, allDay }), onSave: createFromDraft });
}

// ---------- View callbacks ----------

function onSelectRange({ start, end, allDay, rect, clear }) {
  const draft = newDraft({ start, end, allDay });
  openQuickCreate({
    rect,
    start,
    end,
    allDay,
    calendarId: draft.calendarId,
    reminder: draft.reminder,
    onClose: clear,
    onSave: (f) => createFromDraft({ ...draft, ...f }),
    onMore: (f) => {
      clear();
      lastCalendarId = f.calendarId;
      openEditor({ heading: 'New event', draft: { ...draft, ...f }, onSave: createFromDraft });
    },
  });
}

function showPeek(occ, rect) {
  const entry = { occ, dirty: false };
  const pop = openPeek({
    rect,
    occurrence: occ,
    onEdit: () => editOccurrence(occ),
    onDelete: () => deleteOccurrence(occ),
    onStartFocus: () => startFocusFor(occ),
    onTodosChanged: () => {
      entry.dirty = true;
    },
  });
  entry.pop = pop;
  peek = entry;
  const origClose = pop.close;
  pop.close = () => {
    origClose();
    if (peek === entry) peek = null;
    // Ticking tasks in the card doesn't redraw the calendar while it's open.
    if (entry.dirty) requestAnimationFrame(() => !hasPopover() && render());
  };
}

async function askSeriesScope(verb) {
  return confirmDialog({
    title: `${verb} recurring event`,
    message: 'This event is part of a series.',
    buttons: [
      { label: 'Cancel', value: null },
      { label: 'Just this one', value: 'one' },
      { label: 'The entire series', value: 'series', variant: 'primary' },
    ],
  });
}

async function editOccurrence(occ) {
  closePopover();
  const master = store.event(occ.event.id);
  if (!master) return;

  if (!occ.recurring) {
    openEditor({
      heading: 'Edit event',
      draft: draftFromEvent(master),
      onSave: (d) => {
        lastCalendarId = d.calendarId;
        store.updateEvent(master.id, eventFieldsFromDraft(d));
      },
      onDelete: () => deleteOccurrence(occ),
    });
    return;
  }

  const scope = await askSeriesScope('Edit');
  if (scope === 'one') {
    openEditor({
      heading: 'Edit this occurrence',
      draft: draftFromEvent(master, occ),
      allowRecurrence: false,
      onSave: (d) => {
        const fields = eventFieldsFromDraft(d);
        delete fields.recurrence;
        store.detachOccurrence(master.id, occ.key, fields);
      },
      onDelete: () => store.deleteOccurrence(master.id, occ.key),
    });
  } else if (scope === 'series') {
    openEditor({
      heading: 'Edit series',
      draft: draftFromEvent(master),
      todosShowDone: false,
      onSave: (d) => store.updateEvent(master.id, eventFieldsFromDraft(d)),
      onDelete: () => {
        store.deleteEvent(master.id);
        toast('Deleted series', { action: { label: 'Undo', onClick: () => store.undo() } });
      },
    });
  }
}

async function deleteOccurrence(occ) {
  closePopover();
  const ev = store.event(occ.event.id);
  if (!ev) return;
  const name = displayTitle(ev);
  const undo = { label: 'Undo', onClick: () => store.undo() };

  if (!occ.recurring) {
    store.deleteEvent(ev.id);
    toast(`Deleted "${name}"`, { action: undo });
    return;
  }
  const choice = await confirmDialog({
    title: 'Delete recurring event',
    message: `"${name}" is part of a series.`,
    buttons: [
      { label: 'Cancel', value: null },
      { label: 'This event', value: 'one' },
      { label: 'This and following', value: 'following' },
      { label: 'All events', value: 'all', variant: 'danger' },
    ],
  });
  if (choice === 'one') {
    store.deleteOccurrence(ev.id, occ.key);
    toast('Deleted this occurrence', { action: undo });
  } else if (choice === 'following') {
    if (occ.key <= dateKey(eventStart(ev))) store.deleteEvent(ev.id);
    else store.endSeriesBefore(ev.id, dateKey(addDays(occ.start, -1)));
    toast('Deleted this and following events', { action: undo });
  } else if (choice === 'all') {
    store.deleteEvent(ev.id);
    toast(`Deleted series "${name}"`, { action: undo });
  }
}

function moveOccurrence(occ, start, end) {
  const times = toStoredTimes({ allDay: occ.allDay, start, end });
  if (!occ.recurring) {
    store.updateEvent(occ.event.id, times);
  } else {
    store.detachOccurrence(occ.event.id, occ.key, times);
    toast('Moved this occurrence only', { action: { label: 'Undo', onClick: () => store.undo() } });
  }
}

// ---------- Import / export ----------

async function importIcs() {
  if (!api) {
    toast('Importing .ics files is available in the desktop app.');
    return;
  }
  const results = await api.importIcs();
  for (const r of results) {
    if (r.error) {
      toast(`Couldn't import ${r.file}: ${r.error}`, { duration: 8000 });
      continue;
    }
    if (!r.events.length) {
      toast(`No events found in ${r.file}`);
      continue;
    }
    const suggested = r.name || r.file.replace(/\.[^.]+$/, '');
    const name = await promptDialog({
      title: 'Import calendar',
      label: `${r.events.length} event${r.events.length === 1 ? '' : 's'} found in ${r.file}. Name the new calendar:`,
      value: suggested,
      okLabel: 'Import',
    });
    if (!name) continue;
    store.importCalendar(name, r.events);
    toast(`Imported ${r.events.length} event${r.events.length === 1 ? '' : 's'} into "${name}"`, {
      action: { label: 'Undo', onClick: () => store.undo() },
      duration: 7000,
    });
  }
}

async function saveIcs(content, filename) {
  if (api) {
    const saved = await api.exportIcs(content, filename);
    if (saved) toast(`Exported to ${saved}`);
    return;
  }
  const url = URL.createObjectURL(new Blob([content], { type: 'text/calendar' }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFileName(name) {
  return `${name.replace(/[\\/:*?"<>|]+/g, '').trim() || 'calendar'}.ics`;
}

function exportCalendar(cal) {
  const events = store.events.filter((e) => e.calendarId === cal.id);
  saveIcs(eventsToIcs(events, { calendarName: cal.name, weekStartsOn: store.settings.weekStartsOn }), safeFileName(cal.name));
}

function exportVisible() {
  const visible = visibleCalendarIds();
  const cals = store.calendars.filter((c) => visible.has(c.id));
  if (cals.length === 1) return exportCalendar(cals[0]);
  const events = store.events.filter((e) => visible.has(e.calendarId));
  saveIcs(eventsToIcs(events, { calendarName: 'Calendar App', weekStartsOn: store.settings.weekStartsOn }), 'calendar.ics');
}

// ---------- Reminders ----------
// In the desktop app, reminders are handled by the background process (so they
// work with the window closed). This browser fallback only runs without it.

let lastReminderCheck = Date.now() - 60 * 1000;

function checkRemindersInBrowser() {
  const now = Date.now();
  const due = dueReminders(store.events, { since: lastReminderCheck, now, weekStartsOn: store.settings.weekStartsOn });
  lastReminderCheck = now;
  for (const { occ } of due) {
    const title = displayTitle(occ.event);
    const body = `${startsIn(occ.start, now)} · ${occ.allDay ? 'All day' : `${format.time(occ.start)} – ${format.time(occ.end)}`}`;
    toast(`🔔 ${title} · ${body}`, { duration: 15000 });
    playSound(store.settings.reminderSound ?? DEFAULT_REMINDER_SOUND, store.settings.alertVolume);
    if ('Notification' in window && Notification.permission === 'granted') {
      const n = new Notification(title, { body });
      n.onclick = () => {
        window.focus();
        openOccurrence(occ.id, occ.start);
      };
    }
  }
}

// ---------- Clock ----------

function tick() {
  const today = startOfDay(new Date());
  if (today.getTime() !== state.today.getTime()) {
    // The date changed (e.g. past midnight): refresh "today" highlights.
    state.today = today;
    if (!document.querySelector('.dragging') && !hasOpenModal() && !hasPopover()) render();
  } else {
    const line = document.querySelector('.now-line');
    if (line) line.style.top = `${minutesIntoDay(new Date()) * (HOUR_HEIGHT / 60)}px`;
  }
  if (!api) checkRemindersInBrowser();
}

// ---------- Keyboard ----------

function onKeyDown(e) {
  if (e.key === 'Escape') {
    if (hasPopover()) closePopover();
    else if (hasOpenModal()) closeTopModal();
    return;
  }
  if (hasOpenModal()) return;

  const ctrl = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();

  if (ctrl && key === 'z' && !isTyping()) {
    e.preventDefault();
    if (store.undo()) toast('Undone');
    return;
  }
  if (ctrl && key === 'n') {
    e.preventDefault();
    newEvent();
    return;
  }
  if ((ctrl && key === 'e') || (key === '/' && !isTyping())) {
    e.preventDefault();
    $('#search').focus();
    return;
  }
  // Like Outlook: Ctrl+2 calendar, Ctrl+4 tasks; plus Ctrl+5 focus, Ctrl+6 productivity.
  const pageKeys = { 2: 'calendar', 4: 'todo', 5: 'focus', 6: 'productivity' };
  if (ctrl && !e.altKey && pageKeys[e.key]) {
    e.preventDefault();
    setPage(pageKeys[e.key]);
    return;
  }
  if (ctrl && e.altKey && ['1', '2', '3', '4'].includes(e.key)) {
    e.preventDefault();
    setView(VIEWS[Number(e.key) - 1]);
    return;
  }
  if (isTyping() || ctrl || e.altKey) return;

  if (peek && (e.key === 'Delete' || e.key === 'Backspace')) {
    e.preventDefault();
    deleteOccurrence(peek.occ);
  } else if (peek && e.key === 'Enter') {
    e.preventDefault();
    editOccurrence(peek.occ);
  } else if (key === 'n') {
    newEvent();
  } else if (key === 't') {
    navigate(0);
  } else if (e.key === 'ArrowLeft' || key === 'k') {
    navigate(-1);
  } else if (e.key === 'ArrowRight' || key === 'j') {
    navigate(1);
  } else if (page() === 'focus') {
    // Space pauses/resumes, unless a button or checkbox has focus (Space acts on it then).
    const a = document.activeElement;
    const onControl = a && a !== document.body && a.matches('button, input, select, textarea, a, summary, [tabindex]');
    if (e.key === ' ' && !onControl) {
      e.preventDefault();
      toggleFocus();
    }
  } else if (page() === 'productivity') {
    if (key === 'w') setProdRange('week');
    else if (key === 'm') setProdRange('month');
    else if (key === 'y') setProdRange('year');
  } else if (page() === 'todo') {
    if (key === 'd') setTodoRange('day');
    else if (key === 'w') setTodoRange('week');
    else if (key === 'm') setTodoRange('month');
  } else if (key === 'd' || e.key === '1') {
    setView('day');
  } else if (key === 'o' || e.key === '2') {
    setView('workweek');
  } else if (key === 'w' || e.key === '3') {
    setView('week');
  } else if (key === 'm' || e.key === '4') {
    setView('month');
  }
}

// ---------- Updates ----------

let lastUpdateStatus = null;
let lastUpdateError = null;

function showUpdateState(u) {
  if (!u) return;
  const btn = $('#update-btn');
  btn.hidden = u.status !== 'ready';
  if (u.status === 'ready') {
    btn.textContent = u.installing ? 'Installing…' : 'Restart to update';
    btn.disabled = !!u.installing;
    btn.title = `Version ${u.version} has been downloaded. Restart the app to install it.${u.needsAdmin ? ' Windows will ask for permission.' : ''}`;
    if (u.error && !u.installing && u.error !== lastUpdateError) toast(`Version ${u.version} couldn't be installed: ${u.error}. See Settings → About.`, { duration: 15000 });
    if (lastUpdateStatus !== 'ready') {
      toast(`Version ${u.version} is ready to install`, { action: { label: 'Restart now', onClick: installUpdate }, duration: 15000 });
    }
  }
  lastUpdateStatus = u.status;
  lastUpdateError = u.error;
}

async function installUpdate() {
  await store.flush(); // make sure everything is saved first
  api.installUpdate();
}

// ---------- Startup ----------

function wireChrome() {
  const icon = (sel, name) => {
    const el = $(sel);
    el.insertAdjacentHTML('afterbegin', icons[name]);
    return el;
  };
  icon('#toggle-sidebar', 'menu').addEventListener('click', () => store.updateSettings({ sidebarOpen: !store.settings.sidebarOpen }));
  $('#app-logo').innerHTML = icons.logo;
  icon('#new-event', 'add').addEventListener('click', () => newEvent());
  $('#today-btn').addEventListener('click', () => navigate(0));
  icon('#prev-btn', 'chevronLeft').addEventListener('click', () => navigate(-1));
  icon('#next-btn', 'chevronRight').addEventListener('click', () => navigate(1));
  icon('#import-btn', 'import').addEventListener('click', importIcs);
  icon('#export-btn', 'export').addEventListener('click', exportVisible);
  icon('#settings-btn', 'settings').addEventListener('click', () => openSettings({ appInfo }));
  icon('#rail-calendar', 'calendar').addEventListener('click', () => setPage('calendar'));
  icon('#rail-todo', 'todo').addEventListener('click', () => setPage('todo'));
  icon('#rail-focus', 'timer').addEventListener('click', () => setPage('focus'));
  icon('#rail-productivity', 'chart').addEventListener('click', () => setPage('productivity'));
  for (const btn of document.querySelectorAll('#prod-switcher button')) {
    btn.addEventListener('click', () => setProdRange(btn.dataset.range));
  }
  icon('#hide-done-btn', 'check').addEventListener('click', () => store.updateSettings({ hideDoneTodos: !store.settings.hideDoneTodos }));
  $('#search-icon').innerHTML = icons.search;
  icon('#add-calendar', 'add').addEventListener('click', async () => {
    const name = await promptDialog({ title: 'New calendar', label: 'Calendar name', placeholder: 'e.g. Work, Family, Gym', okLabel: 'Create' });
    if (name) store.addCalendar({ name });
  });
  for (const btn of document.querySelectorAll('#view-switcher button')) {
    btn.addEventListener('click', () => setView(btn.dataset.view));
  }
  for (const btn of document.querySelectorAll('#todo-switcher button')) {
    btn.addEventListener('click', () => setTodoRange(btn.dataset.range));
  }
  attachSearch($('#search'), $('#search-results'), { onPick: (occ) => openOccurrence(occ.id, occ.start) });

  minical = new MiniCalendar($('#minical'), { onSelect: (d) => goToDate(d) });

  document.addEventListener('keydown', onKeyDown);

  // Month view needs a re-layout when the window size changes.
  let resizeTimer;
  new ResizeObserver(() => {
    if (store.settings.view !== 'month' || page() !== 'calendar') return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!hasPopover()) render();
    }, 80);
  }).observe($('#view'));

  window.addEventListener('beforeunload', () => store.flush());

  if (api) {
    // Messages from the background process (tray menu, buttons on the alert pop-up).
    api.onOpenOccurrence((info) => openOccurrence(info.occurrenceId, new Date(info.start)));
    api.onShowPage((name) => PAGES.includes(name) && setPage(name));
    api.onNewEvent(() => newEvent());
    api.onUpdate(showUpdateState);
    api.updateStatus().then(showUpdateState);
    $('#update-btn').addEventListener('click', installUpdate);
  }
}

async function main() {
  await store.load();
  appInfo = api ? await api.appInfo() : null;
  if (appInfo?.customTitleBar) document.body.classList.add('custom-titlebar');
  if (appInfo?.platform) document.body.dataset.platform = appInfo.platform;
  wireChrome();
  store.subscribe(render);
  initFocus({ onChange: () => page() === 'focus' && !hasOpenModal() && render() });
  render();
  setInterval(tick, 20 * 1000);
  if (!api) checkRemindersInBrowser();
}

main().catch((err) => {
  console.error(err);
  document.body.append(h('pre', { class: 'fatal' }, `Something went wrong while starting:\n${err.stack || err}`));
});
