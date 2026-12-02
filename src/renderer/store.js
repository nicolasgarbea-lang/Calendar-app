// Application state: calendars, events and settings, persisted to disk via the
// main process (or localStorage when running in a plain browser for development).

import { localeWeekStart } from './lib/dates.js';
import { replaceTodos, setTodoDone, todosFor } from './lib/todos.js';
import { LABEL_COLORS, removeLabelFromText, renameLabelInText } from './lib/labels.js';
import { DEFAULT_POMODORO, idleTimer } from './lib/pomodoro.js';
import { DEFAULT_REMINDER_SOUND, DEFAULT_VOLUME } from './lib/sounds.js';

export const PALETTE = [
  { name: 'Blue', value: '#0f6cbd' },
  { name: 'Teal', value: '#038387' },
  { name: 'Green', value: '#107c10' },
  { name: 'Olive', value: '#5c7e10' },
  { name: 'Yellow', value: '#b88600' },
  { name: 'Orange', value: '#ca5010' },
  { name: 'Red', value: '#d13438' },
  { name: 'Cranberry', value: '#a4262c' },
  { name: 'Pink', value: '#c4127d' },
  { name: 'Purple', value: '#8764b8' },
  { name: 'Brown', value: '#8e562e' },
  { name: 'Gray', value: '#69797e' },
];

const STORAGE_KEY = 'calendar-app-data';
const api = typeof window !== 'undefined' ? window.calendarApi : undefined;

export const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

function defaultSettings() {
  return {
    view: 'workweek',
    weekStartsOn: localeWeekStart(),
    workDays: [1, 2, 3, 4, 5],
    workStart: 8,
    workEnd: 17,
    defaultReminder: 15,
    defaultDuration: 30,
    theme: 'system',
    sidebarOpen: true,
    page: 'calendar', // 'calendar' | 'todo'
    todoRange: 'week', // 'day' | 'week' | 'month'
    hideDoneTodos: false,
    runInBackground: true,
    startWithWindows: true,
    reminderSound: DEFAULT_REMINDER_SOUND, // see REMINDER_SOUNDS in lib/sounds.js
    alertVolume: DEFAULT_VOLUME, // 0–100, for reminders and the focus timer
    windowsNotifications: false, // also send reminders to the Windows notification center
    background: null, // { file } chosen in settings
    panelOpacity: 80, // % opacity of panels over the background image
    backgroundBlur: 12, // px
    pomodoro: { ...DEFAULT_POMODORO },
    productivityRange: 'week', // 'week' | 'month' | 'year'
  };
}

function defaultData() {
  return {
    version: 1,
    calendars: [{ id: uid(), name: 'Calendar', color: PALETTE[0].value, visible: true }],
    events: [],
    labels: [
      { id: uid(), name: 'work', color: LABEL_COLORS[0].light },
      { id: uid(), name: 'lecture', color: LABEL_COLORS[1].light },
    ],
    focusSessions: [],
    timer: idleTimer(),
    settings: defaultSettings(),
  };
}

function normalize(data) {
  const d = data && typeof data === 'object' ? data : defaultData();
  d.version = 1;
  d.calendars = Array.isArray(d.calendars) && d.calendars.length ? d.calendars : defaultData().calendars;
  d.events = Array.isArray(d.events) ? d.events : [];
  d.settings = { ...defaultSettings(), ...(d.settings || {}) };
  d.settings.pomodoro = { ...DEFAULT_POMODORO, ...(d.settings.pomodoro || {}) };
  d.labels = Array.isArray(d.labels) ? d.labels : defaultData().labels;
  d.focusSessions = Array.isArray(d.focusSessions) ? d.focusSessions : [];
  d.timer = d.timer && typeof d.timer === 'object' ? d.timer : idleTimer();
  for (const ev of d.events) {
    ev.exdates ||= [];
    ev.recurrence ??= null;
    ev.showAs ||= 'busy';
    ev.todos ||= [];
  }
  return d;
}

class Store {
  constructor() {
    this.data = defaultData();
    this.listeners = new Set();
    this.undoStack = [];
    this.saveTimer = null;
    this.saveError = null;
  }

  async load() {
    let raw = null;
    try {
      if (api) raw = await api.loadData();
      else raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    } catch (err) {
      console.error('Could not load data', err);
    }
    this.data = normalize(raw);
    if (!raw) this.save();
  }

  get calendars() {
    return this.data.calendars;
  }
  get events() {
    return this.data.events;
  }
  get settings() {
    return this.data.settings;
  }
  get labels() {
    return this.data.labels;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) fn();
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 250);
  }

  async flush() {
    clearTimeout(this.saveTimer);
    try {
      if (api) await api.saveData(this.data);
      else localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      this.saveError = null;
    } catch (err) {
      this.saveError = err;
      console.error('Could not save data', err);
    }
  }

  /** Applies a change that can be undone with Ctrl+Z. */
  mutate(fn) {
    this.undoStack.push(JSON.stringify({ calendars: this.data.calendars, events: this.data.events, labels: this.data.labels }));
    if (this.undoStack.length > 50) this.undoStack.shift();
    const result = fn(this.data);
    this.save();
    this.emit();
    return result;
  }

  undo() {
    const snapshot = this.undoStack.pop();
    if (!snapshot) return false;
    Object.assign(this.data, JSON.parse(snapshot));
    this.save();
    this.emit();
    return true;
  }

  updateSettings(patch) {
    Object.assign(this.data.settings, patch);
    this.save();
    this.emit();
  }

  // ---------- Calendars ----------

  calendar(id) {
    return this.data.calendars.find((c) => c.id === id) || null;
  }

  addCalendar({ name, color }) {
    const used = new Set(this.data.calendars.map((c) => c.color));
    const cal = {
      id: uid(),
      name: name || 'Untitled calendar',
      color: color || (PALETTE.find((p) => !used.has(p.value)) || PALETTE[0]).value,
      visible: true,
    };
    this.mutate((d) => d.calendars.push(cal));
    return cal;
  }

  updateCalendar(id, patch) {
    this.mutate((d) => Object.assign(d.calendars.find((c) => c.id === id), patch));
  }

  deleteCalendar(id) {
    this.mutate((d) => {
      d.calendars = d.calendars.filter((c) => c.id !== id);
      d.events = d.events.filter((e) => e.calendarId !== id);
    });
  }

  // ---------- Events ----------

  event(id) {
    return this.data.events.find((e) => e.id === id) || null;
  }

  addEvent(fields) {
    const now = new Date().toISOString();
    const ev = { id: uid(), exdates: [], recurrence: null, showAs: 'busy', reminder: null, todos: [], ...fields, created: now, updated: now };
    replaceTodos(ev, ev.todos);
    this.mutate((d) => d.events.push(ev));
    return ev;
  }

  updateEvent(id, patch) {
    this.mutate((d) => {
      const ev = d.events.find((e) => e.id === id);
      if (!ev) return;
      const { todos, ...rest } = patch;
      Object.assign(ev, rest, { updated: new Date().toISOString() });
      if (todos) replaceTodos(ev, todos);
    });
  }

  deleteEvent(id) {
    this.mutate((d) => {
      d.events = d.events.filter((e) => e.id !== id);
    });
  }

  /** Detaches one occurrence of a series into its own event (Outlook's "this occurrence"). */
  detachOccurrence(seriesId, occurrenceKey, fields) {
    const now = new Date().toISOString();
    let created = null;
    this.mutate((d) => {
      const master = d.events.find((e) => e.id === seriesId);
      if (!master) return;
      if (!master.exdates.includes(occurrenceKey)) master.exdates.push(occurrenceKey);
      master.updated = now;
      created = {
        id: uid(),
        calendarId: master.calendarId,
        title: master.title,
        location: master.location,
        description: master.description,
        reminder: master.reminder,
        showAs: master.showAs,
        exdates: [],
        // The detached occurrence keeps its own copy of the tasks and their state.
        todos: todosFor(master, occurrenceKey).map((t) => ({ ...t, id: uid() })),
        ...fields,
        recurrence: null,
        seriesId,
        created: now,
        updated: now,
      };
      d.events.push(created);
    });
    return created;
  }

  // ---------- To-dos ----------

  /**
   * Ticks a task on/off for one occurrence. With `quiet`, the change is saved
   * (and undoable) but the UI isn't re-rendered, so an open popup stays open.
   */
  setTodoDone(eventId, occurrenceKey, todoId, done, { quiet = false } = {}) {
    const apply = (d) => {
      const ev = d.events.find((e) => e.id === eventId);
      if (ev) setTodoDone(ev, occurrenceKey, todoId, done);
    };
    if (!quiet) return this.mutate(apply);
    this.undoStack.push(JSON.stringify({ calendars: this.data.calendars, events: this.data.events }));
    apply(this.data);
    this.save();
  }

  addTodo(eventId, text) {
    this.mutate((d) => {
      const ev = d.events.find((e) => e.id === eventId);
      if (ev) (ev.todos ||= []).push({ id: uid(), text, done: false });
    });
  }

  removeTodo(eventId, todoId) {
    this.mutate((d) => {
      const ev = d.events.find((e) => e.id === eventId);
      if (!ev) return;
      ev.todos = (ev.todos || []).filter((t) => t.id !== todoId);
      for (const [k, ids] of Object.entries(ev.todoDone || {})) {
        ev.todoDone[k] = ids.filter((id) => id !== todoId);
        if (!ev.todoDone[k].length) delete ev.todoDone[k];
      }
    });
  }

  /** Skips one occurrence of a series. */
  deleteOccurrence(seriesId, occurrenceKey) {
    this.mutate((d) => {
      const master = d.events.find((e) => e.id === seriesId);
      if (master && !master.exdates.includes(occurrenceKey)) master.exdates.push(occurrenceKey);
    });
  }

  /** Ends a series before the given occurrence ("this and following"). */
  endSeriesBefore(seriesId, untilKey) {
    this.mutate((d) => {
      const master = d.events.find((e) => e.id === seriesId);
      if (!master || !master.recurrence) return;
      master.recurrence = { ...master.recurrence, until: untilKey };
      delete master.recurrence.count;
    });
  }

  // ---------- Labels ----------

  /** With `quiet`, the UI isn't re-rendered (so an open event form stays open). */
  addLabel(name, color, { quiet = false } = {}) {
    const label = { id: uid(), name, color };
    if (quiet) {
      this.data.labels.push(label);
      this.save();
    } else {
      this.mutate((d) => d.labels.push(label));
    }
    return label;
  }

  /**
   * Saves the label list from Settings. Renamed labels are renamed in event
   * titles too; for deleted labels, `stripDeleted` also removes "@name" from titles.
   */
  saveLabels(next, { stripDeleted = false } = {}) {
    this.mutate((d) => {
      const before = new Map(d.labels.map((l) => [l.id, l]));
      const after = new Map(next.map((l) => [l.id, l]));
      for (const ev of d.events) {
        let title = ev.title || '';
        for (const [id, old] of before) {
          const now = after.get(id);
          if (now && now.name !== old.name) title = renameLabelInText(title, old.name, now.name);
          if (!now && stripDeleted) title = removeLabelFromText(title, old.name);
        }
        if (title !== (ev.title || '')) ev.title = title;
      }
      d.labels = next.map((l) => ({ id: l.id, name: l.name, color: l.color }));
    });
  }

  // ---------- Focus timer ----------

  /** Saves the timer state (not undoable). */
  setTimer(timer, { emit = false } = {}) {
    this.data.timer = timer;
    this.save();
    if (emit) this.emit();
  }

  /** Records finished focus periods. */
  addFocusSessions(logs) {
    if (!logs.length) return;
    for (const l of logs) this.data.focusSessions.push({ id: uid(), ...l });
    this.save();
  }

  /** Adds a batch of imported events into a new calendar. */
  importCalendar(name, events) {
    const used = new Set(this.data.calendars.map((c) => c.color));
    const cal = {
      id: uid(),
      name,
      color: (PALETTE.find((p) => !used.has(p.value)) || PALETTE[1]).value,
      visible: true,
    };
    const now = new Date().toISOString();
    this.mutate((d) => {
      d.calendars.push(cal);
      for (const e of events) {
        d.events.push({ reminder: null, showAs: 'busy', exdates: [], todos: [], ...e, id: uid(), calendarId: cal.id, created: now, updated: now });
      }
    });
    return cal;
  }
}

export const store = new Store();
