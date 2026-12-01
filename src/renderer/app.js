// App controller: navigation, rendering, and event actions.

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
import { openSettings } from './ui/settings.js';
import { renderCalendarList } from './ui/sidebar.js';
import { HOUR_HEIGHT, renderTimeGrid } from './ui/timegrid.js';

const api = window.calendarApi;

const VIEWS = ['day', 'workweek', 'week', 'month'];

const state = {
  date: startOfDay(new Date()),
  today: startOfDay(new Date()),
};

let appInfo = null;
let viewHandle = null;
let peek = null; // { occ, pop }
let minical = null;
let lastCalendarId = null;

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
  if (store.settings.view === 'month') {
    const { start, end } = monthGridRange(state.date, store.settings.weekStartsOn);
    return { start, end };
  }
  const days = visibleDays();
  return { start: days[0], end: addDays(days[days.length - 1], 1) };
}

function rangeTitle() {
  const view = store.settings.view;
  if (view === 'month') return format.monthYear(state.date);
  if (view === 'day') return format.fullDate(state.date);
  const days = visibleDays();
  const f = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  return f.formatRange ? f.formatRange(days[0], days[days.length - 1]) : `${f.format(days[0])} – ${f.format(days[days.length - 1])}`;
}

function navigate(direction) {
  const view = store.settings.view;
  if (direction === 0) state.date = startOfDay(new Date());
  else if (view === 'month') state.date = addMonths(startOfMonth(state.date), direction);
  else if (view === 'day') state.date = addDays(state.date, direction);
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
  store.updateSettings({ view });
}

// ---------- Rendering ----------

function visibleCalendarIds() {
  return new Set(store.calendars.filter((c) => c.visible !== false).map((c) => c.id));
}

function render() {
  closePopover();
  const s = store.settings;
  const calendars = new Map(store.calendars.map((c) => [c.id, c]));
  const visible = visibleCalendarIds();
  const range = visibleRange();
  const opts = { weekStartsOn: s.weekStartsOn };
  const occurrences = occurrencesInRange(store.events, visible, range.start, range.end, opts);

  // Command bar
  $('#range-title').textContent = rangeTitle();
  for (const btn of document.querySelectorAll('#view-switcher button')) {
    const active = btn.dataset.view === s.view;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  document.body.classList.toggle('sidebar-collapsed', !s.sidebarOpen);
  applyTheme();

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
  minical.render({
    selected: state.date,
    rangeStart: range.start,
    rangeEnd: s.view === 'month' ? addDays(range.start, 0) : range.end,
    weekStartsOn: s.weekStartsOn,
    busyDays,
  });
  renderCalendarList($('#calendar-list'), { onExport: exportCalendar });

  // Main view
  const handlers = {
    onSelectRange,
    onOpen: showPeek,
    onEdit: editOccurrence,
    onMove: moveOccurrence,
    onDayHeader: (d) => goToDate(d, 'day'),
  };
  const root = $('#view');
  root.dataset.view = s.view;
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
  };
}

function eventFieldsFromDraft(d) {
  return {
    title: d.title,
    calendarId: d.calendarId,
    ...toStoredTimes(d),
    location: d.location,
    description: d.description,
    reminder: d.reminder,
    showAs: d.showAs,
    recurrence: d.recurrence,
  };
}

function createFromDraft(d) {
  lastCalendarId = d.calendarId;
  const ev = store.addEvent(eventFieldsFromDraft(d));
  toast(`Created "${ev.title || '(No title)'}"`, { action: { label: 'Undo', onClick: () => store.undo() }, duration: 3500 });
}

function newEvent(start, end, allDay = false) {
  const s = store.settings;
  let st = start;
  if (!st) {
    const now = new Date();
    st = isSameDay(state.date, now) ? ceilToMinutes(now, 30) : new Date(state.date.getFullYear(), state.date.getMonth(), state.date.getDate(), 9);
  }
  const en = end || (allDay ? addDays(st, 1) : addMinutes(st, s.defaultDuration || 30));
  openEditor({
    heading: 'New event',
    draft: {
      title: '',
      calendarId: defaultCalendarId(),
      allDay,
      start: st,
      end: en,
      location: '',
      description: '',
      reminder: allDay ? null : s.defaultReminder,
      showAs: allDay ? 'free' : 'busy',
      recurrence: null,
    },
    onSave: createFromDraft,
  });
}

// ---------- View callbacks ----------

function onSelectRange({ start, end, allDay, rect, clear }) {
  openQuickCreate({
    rect,
    start,
    end,
    allDay,
    calendarId: defaultCalendarId(),
    onClose: clear,
    onSave: (f) =>
      createFromDraft({
        ...f,
        location: '',
        description: '',
        reminder: allDay ? null : store.settings.defaultReminder,
        showAs: allDay ? 'free' : 'busy',
        recurrence: null,
      }),
    onMore: (f) => {
      clear();
      lastCalendarId = f.calendarId;
      openEditor({
        heading: 'New event',
        draft: {
          ...f,
          location: '',
          description: '',
          reminder: allDay ? null : store.settings.defaultReminder,
          showAs: allDay ? 'free' : 'busy',
          recurrence: null,
        },
        onSave: createFromDraft,
      });
    },
  });
}

function showPeek(occ, rect) {
  const pop = openPeek({
    rect,
    occurrence: occ,
    onEdit: () => editOccurrence(occ),
    onDelete: () => deleteOccurrence(occ),
  });
  peek = { occ, pop };
  const origClose = pop.close;
  pop.close = () => {
    origClose();
    if (peek?.pop === pop) peek = null;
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
  const name = ev.title || '(No title)';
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

const firedReminders = new Set();
let lastReminderCheck = Date.now() - 60 * 1000;

function checkReminders() {
  const now = Date.now();
  const occs = occurrencesInRange(
    store.events,
    visibleCalendarIds(),
    new Date(now - 60 * 60 * 1000),
    new Date(now + 8 * 24 * 60 * 60 * 1000),
    { weekStartsOn: store.settings.weekStartsOn },
  );
  for (const occ of occs) {
    const minutes = occ.event.reminder;
    if (minutes == null) continue;
    const fireAt = occ.start.getTime() - minutes * 60 * 1000;
    if (fireAt > lastReminderCheck && fireAt <= now && !firedReminders.has(occ.id)) {
      firedReminders.add(occ.id);
      notify(occ);
    }
  }
  lastReminderCheck = now;
}

function notify(occ) {
  const when = occ.allDay ? 'All day' : `${format.time(occ.start)} – ${format.time(occ.end)}`;
  const body = [when, occ.event.location].filter(Boolean).join(' · ');
  const title = occ.event.title || '(No title)';
  toast(`🔔 ${title} · ${when}`, { duration: 15000 });
  if (!('Notification' in window)) return;
  const show = () => {
    const n = new Notification(title, { body });
    n.onclick = () => {
      window.focus();
      goToDate(occ.start);
    };
  };
  if (Notification.permission === 'granted') show();
  else if (Notification.permission !== 'denied') Notification.requestPermission().then((p) => p === 'granted' && show());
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
  checkReminders();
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
  $('#search-icon').innerHTML = icons.search;
  icon('#add-calendar', 'add').addEventListener('click', async () => {
    const name = await promptDialog({ title: 'New calendar', label: 'Calendar name', placeholder: 'e.g. Work, Family, Gym', okLabel: 'Create' });
    if (name) store.addCalendar({ name });
  });
  for (const btn of document.querySelectorAll('#view-switcher button')) {
    btn.addEventListener('click', () => setView(btn.dataset.view));
  }
  attachSearch($('#search'), $('#search-results'), {
    onPick: (occ) => {
      const targetView = store.settings.view;
      goToDate(occ.start, targetView);
      requestAnimationFrame(() => {
        if (!occ.allDay) viewHandle?.scrollToTime?.(occ.start);
        const el = document.querySelector(`[data-occ="${CSS.escape(occ.id)}"]`);
        if (el) {
          el.classList.add('flash');
          showPeek(occ, el.getBoundingClientRect());
        }
      });
    },
  });

  minical = new MiniCalendar($('#minical'), { onSelect: (d) => goToDate(d) });

  document.addEventListener('keydown', onKeyDown);

  // Month view needs a re-layout when the window size changes.
  let resizeTimer;
  new ResizeObserver(() => {
    if (store.settings.view !== 'month') return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!hasPopover()) render();
    }, 80);
  }).observe($('#view'));

  window.addEventListener('beforeunload', () => store.flush());
}

async function main() {
  await store.load();
  appInfo = api ? await api.appInfo() : null;
  if (appInfo?.customTitleBar) document.body.classList.add('custom-titlebar');
  if (appInfo?.platform) document.body.dataset.platform = appInfo.platform;
  wireChrome();
  store.subscribe(render);
  render();
  setInterval(tick, 20 * 1000);
  checkReminders();
}

main().catch((err) => {
  console.error(err);
  document.body.append(h('pre', { class: 'fatal' }, `Something went wrong while starting:\n${err.stack || err}`));
});
