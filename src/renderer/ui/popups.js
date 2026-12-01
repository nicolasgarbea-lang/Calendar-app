// Quick-create popup (click an empty slot) and the event "peek" card (click an event).

import { formatRange } from '../lib/dates.js';
import { describeRecurrence, eventStart } from '../lib/recurrence.js';
import { store } from '../store.js';
import { h } from './dom.js';
import { openPopover } from './dialog.js';
import { icons } from './icons.js';
import { REMINDER_OPTIONS, SHOW_AS_OPTIONS } from './editor.js';

/**
 * @param {object} o { rect, start, end, allDay, calendarId, onSave(fields), onMore(fields), onClose }
 */
export function openQuickCreate({ rect, start, end, allDay, calendarId, onSave, onMore, onClose }) {
  const title = h('input', { class: 'input title-input', type: 'text', placeholder: 'Add a title', 'aria-label': 'Title' });
  const calendarSelect = h(
    'select',
    { class: 'input', 'aria-label': 'Calendar' },
    store.calendars.map((c) => h('option', { value: c.id, selected: c.id === calendarId }, c.name)),
  );
  const dot = h('span', { class: 'cal-dot' });
  const syncDot = () => (dot.style.background = store.calendar(calendarSelect.value)?.color || '#0f6cbd');
  calendarSelect.addEventListener('change', syncDot);
  syncDot();

  const fields = () => ({ title: title.value.trim(), calendarId: calendarSelect.value, start, end, allDay });

  const save = () => {
    pop.close();
    onSave(fields());
  };

  title.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      save();
    }
  });

  const content = h(
    'div',
    { class: 'quick-create' },
    h('div', { class: 'qc-title' }, title),
    h('div', { class: 'qc-row' }, h('span', { class: 'form-icon', html: icons.clock }), h('span', null, formatRange(start, end, allDay))),
    h('div', { class: 'qc-row' }, h('span', { class: 'form-icon', html: icons.calendar }), h('div', { class: 'with-dot' }, dot, calendarSelect)),
    h(
      'div',
      { class: 'qc-actions' },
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
  const pop = openPopover(rect, content, { className: 'qc-popover', onClose });
  requestAnimationFrame(() => title.focus());
  return pop;
}

/**
 * @param {object} o { rect, occurrence, onEdit(), onDelete() }
 */
export function openPeek({ rect, occurrence, onEdit, onDelete }) {
  const ev = occurrence.event;
  const cal = store.calendar(ev.calendarId);
  const reminderLabel = REMINDER_OPTIONS.find((r) => r.value === String(ev.reminder ?? ''))?.label;
  const showAsLabel = SHOW_AS_OPTIONS.find((s) => s.value === (ev.showAs || 'busy'))?.label;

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
    h('h3', { class: 'peek-title' }, ev.title || '(No title)'),
    h('div', { class: 'peek-time' }, formatRange(occurrence.start, occurrence.end, occurrence.allDay)),
    row(icons.repeat, ev.recurrence ? describeRecurrence(ev.recurrence, eventStart(ev)) : ''),
    row(icons.location, ev.location),
    row(icons.bell, ev.reminder != null ? reminderLabel : ''),
    row(icons.status, showAsLabel && ev.showAs !== 'busy' ? `Show as ${showAsLabel.toLowerCase()}` : ''),
    h(
      'div',
      { class: 'peek-row' },
      h('span', { class: 'cal-dot', style: { background: cal?.color || '#0f6cbd' } }),
      h('span', null, cal?.name || 'Calendar'),
    ),
    ev.description ? h('div', { class: 'peek-notes' }, ev.description) : null,
  );

  content.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target === content) {
      pop.close();
      onEdit();
    }
  });

  const pop = openPopover(rect, content, { className: 'peek-popover' });
  pop.onEdit = () => {
    pop.close();
    onEdit();
  };
  pop.onDelete = () => {
    pop.close();
    onDelete();
  };
  return pop;
}
