// What the on-screen alert pop-up shows: event reminders and focus timer
// announcements. Pure functions, shared by the main process and the UI.

import { DEFAULT_POMODORO, phaseLength } from './pomodoro.js';

/** Snooze lengths offered on a reminder, in minutes. */
export const SNOOZE_CHOICES = [5, 10, 15, 30, 60];

/** Focus timer alerts that start the next phase themselves close after this long. */
export const AUTO_CLOSE_MS = 30 * 1000;

/** Buttons a focus timer alert may have. */
export const FOCUS_ACTIONS = ['start', 'skip', 'dismiss'];

/** "5 min", "1 hour". */
export function snoozeLabel(minutes) {
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  return `${hours} hour${hours === 1 ? '' : 's'}`;
}

/** A pop-up card for a due reminder (`info` comes from the reminder service). */
export function reminderAlert(info) {
  return {
    id: `reminder:${info.occurrenceId}`,
    kind: 'reminder',
    title: info.title,
    start: Date.parse(info.start),
    end: Date.parse(info.end),
    allDay: !!info.allDay,
    location: info.location || '',
    color: info.color || null,
  };
}

/**
 * A pop-up card announcing a focus timer phase change.
 * `change` is one of the alerts returned by pomodoro.advance().
 */
export function focusAlert({ ended, next, autoStarted, at }, cfg, target = null) {
  const c = { ...DEFAULT_POMODORO, ...cfg };
  const common = {
    id: 'focus',
    kind: 'focus',
    meta: target?.title ? `Working on ${target.title}` : '',
    endsAt: autoStarted ? at + phaseLength(next, c) : null,
    autoCloseMs: autoStarted ? AUTO_CLOSE_MS : null,
  };
  if (ended === 'work') {
    const mins = next === 'long' ? c.long : c.short;
    const name = `${mins}-minute ${next === 'long' ? 'long ' : ''}break`;
    return {
      ...common,
      tone: 'break',
      title: 'Focus session complete',
      body: autoStarted ? `Your ${name} has started.` : `Time for a ${name}.`,
      actions: autoStarted
        ? [{ id: 'skip', label: 'Skip break' }, { id: 'dismiss', label: 'OK', primary: true }]
        : [{ id: 'skip', label: 'Skip break' }, { id: 'start', label: 'Start break', primary: true }],
    };
  }
  return {
    ...common,
    tone: 'work',
    title: "Break's over",
    body: autoStarted ? `Your next ${c.work}-minute focus session has started.` : `Ready for the next ${c.work}-minute focus session?`,
    actions: autoStarted
      ? [{ id: 'dismiss', label: 'OK', primary: true }]
      : [{ id: 'dismiss', label: 'Later' }, { id: 'start', label: 'Start focus', primary: true }],
  };
}

const text = (v, max) => String(v ?? '').slice(0, max);

/** Checks a focus timer alert sent from the main window. Returns a clean copy or null. */
export function sanitizeFocusAlert(a) {
  if (!a || typeof a !== 'object' || !a.title) return null;
  const actions = (Array.isArray(a.actions) ? a.actions : [])
    .filter((x) => FOCUS_ACTIONS.includes(x?.id))
    .slice(0, 3)
    .map((x) => ({ id: x.id, label: text(x.label, 40) || x.id, primary: !!x.primary }));
  const autoCloseMs = Number(a.autoCloseMs);
  return {
    id: 'focus',
    kind: 'focus',
    tone: a.tone === 'break' ? 'break' : 'work',
    title: text(a.title, 120),
    body: text(a.body, 300),
    meta: text(a.meta, 200),
    endsAt: Number.isFinite(a.endsAt) ? a.endsAt : null,
    actions,
    autoCloseMs: Number.isFinite(autoCloseMs) && autoCloseMs > 0 ? Math.min(autoCloseMs, 10 * 60 * 1000) : null,
  };
}
