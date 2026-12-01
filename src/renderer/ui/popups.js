// Quick-create popup (click or drag on the calendar) and the event "peek" card.

import { formatRange } from '../lib/dates.js';
import { describeRecurrence, eventStart } from '../lib/recurrence.js';
import { reminderLabel } from '../lib/reminders.js';
import { todosFor } from '../lib/todos.js';
import { store } from '../store.js';
import { h } from './dom.js';
import { openPopover } from './dialog.js';
import { icons } from './icons.js';
import { SHOW_AS_OPTIONS } from './editor.js';
import { reminderPicker } from './reminder-picker.js';
import { todoChecklist, todoEditor } from './todolist.js';
import { attachLabelAutocomplete, displayTitle, labelChips } from './labels-ui.js';

/**
 * Flow: type a title → Enter → description → Tab → to-dos (Enter adds each one).
 * Ctrl+Enter (or the Save button) saves from anywhere.
 * @param {object} o { rect, start, end, allDay, calendarId, reminder, onSave(fields), onMore(fields), onClose }
 */
export function openQuickCreate({ rect, start, end, allDay, calendarId, reminder, onSave, onMore, onClose }) {
  const title = h('input', { class: 'input title-input', type: 'text', placeholder: 'Add a title (type @ for a label)', 'aria-label': 'Title' });
  const description = h('textarea', {
    class: 'input qc-description',
    rows: 2,
    placeholder: 'Add a description',
    'aria-label': 'Description',
  });
  const todos = todoEditor([], { showDone: false });
  const remind = reminderPicker(reminder, { label: 'Reminder' });

  const calendarSelect = h(
    'select',
    { class: 'input', 'aria-label': 'Calendar' },
    store.calendars.map((c) => h('option', { value: c.id, selected: c.id === calendarId }, c.name)),
  );
  const dot = h('span', { class: 'cal-dot' });
  const syncDot = () => (dot.style.background = store.calendar(calendarSelect.value)?.color || '#0f6cbd');
  calendarSelect.addEventListener('change', syncDot);
  syncDot();

  const fields = () => ({
    title: title.value.trim(),
    description: description.value.trim(),
    todos: todos.todos,
    reminder: remind.value,
    calendarId: calendarSelect.value,
    start,
    end,
    allDay,
  });

  const save = () => {
    pop.close();
    onSave(fields());
  };

  title.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      description.focus();
    }
  });

  const section = (icon, ...content) =>
    h('div', { class: 'qc-row' }, h('span', { class: 'form-icon', html: icon }), h('div', { class: 'qc-field' }, content));

  const content = h(
    'div',
    { class: 'quick-create' },
    h('div', { class: 'qc-title' }, title),
    h('div', { class: 'qc-time' }, formatRange(start, end, allDay)),
    section(icons.notes, description),
    section(icons.checklist, h('div', { class: 'qc-label' }, 'To-do'), todos.el),
    section(icons.bell, remind.el),
    section(icons.calendar, h('div', { class: 'with-dot' }, dot, calendarSelect)),
    h(
      'div',
      { class: 'qc-actions' },
      h('span', { class: 'qc-hint' }, 'Ctrl+Enter to save'),
      h(
        'button',
        {
          class: 'btn',
          onclick: () => {
            pop.close();
            onMore(fields());
          },
        },
        'More options',
      ),
      h('button', { class: 'btn primary', onclick: save }, 'Save'),
    ),
  );
  content.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      save();
    }
  });

  const pop = openPopover(rect, content, { className: 'qc-popover', onClose });
  attachLabelAutocomplete(title);
  // Focus right away so the first keystrokes after releasing the mouse aren't lost.
  title.focus();
  requestAnimationFrame(() => {
    if (!content.contains(document.activeElement)) title.focus();
  });
  return pop;
}

/**
 * @param {object} o { rect, occurrence, onEdit(), onDelete(), onTodosChanged(), onStartFocus() }
 */
export function openPeek({ rect, occurrence, onEdit, onDelete, onTodosChanged, onStartFocus }) {
  const ev = occurrence.event;
  const cal = store.calendar(ev.calendarId);
  const showAsLabel = SHOW_AS_OPTIONS.find((s) => s.value === (ev.showAs || 'busy'))?.label;
  const tasks = todosFor(ev, occurrence.key);
  const now = new Date();
  const happeningNow = !occurrence.allDay && occurrence.start <= now && now < occurrence.end;

  const actions = h(
    'div',
    { class: 'peek-actions' },
    h('button', { class: 'icon-btn', title: 'Edit (Enter)', 'aria-label': 'Edit', html: icons.edit, onclick: () => { pop.close(); onEdit(); } }),
    h('button', { class: 'icon-btn', title: 'Delete (Del)', 'aria-label': 'Delete', html: icons.delete, onclick: () => { pop.close(); onDelete(); } }),
    h('button', { class: 'icon-btn', title: 'Close', 'aria-label': 'Close', html: icons.close, onclick: () => pop.close() }),
  );

  const row = (icon, text, cls = '') => (text ? h('div', { class: `peek-row ${cls}` }, h('span', { class: 'form-icon', html: icon }), h('span', null, text)) : null);

  const content = h(
    'div',
    { class: 'peek', style: { '--ev': cal?.color || '#0f6cbd' } },
    h('div', { class: 'peek-bar' }),
    actions,
    h('h3', { class: 'peek-title' }, displayTitle(ev)),
    h('div', { class: 'peek-time' }, formatRange(occurrence.start, occurrence.end, occurrence.allDay)),
    labelChips(ev, { className: 'peek-labels' }),
    happeningNow && onStartFocus
      ? h(
          'button',
          { class: 'btn primary peek-focus', onclick: () => { pop.close(); onStartFocus(); } },
          h('span', { html: icons.play }),
          'Start focus session',
          h('span', { class: 'peek-live' }, 'Happening now'),
        )
      : null,
    row(icons.repeat, ev.recurrence ? describeRecurrence(ev.recurrence, eventStart(ev)) : ''),
    row(icons.location, ev.location),
    row(icons.bell, ev.reminder != null ? reminderLabel(ev.reminder) : ''),
    row(icons.status, showAsLabel && ev.showAs !== 'busy' ? `Show as ${showAsLabel.toLowerCase()}` : ''),
    h(
      'div',
      { class: 'peek-row' },
      h('span', { class: 'cal-dot', style: { background: cal?.color || '#0f6cbd' } }),
      h('span', null, cal?.name || 'Calendar'),
    ),
    ev.description ? h('div', { class: 'peek-notes' }, ev.description) : null,
    tasks.length
      ? todoChecklist(tasks, (todoId, done) => {
          store.setTodoDone(ev.id, occurrence.key, todoId, done, { quiet: true });
          onTodosChanged?.();
        })
      : null,
  );

  const pop = openPopover(rect, content, { className: 'peek-popover' });
  return pop;
}
