// "Remind me" picker: common presets plus a Custom option (any number of
// minutes, hours, days or weeks before the event).

import { reminderLabel } from '../lib/reminders.js';
import { h } from './dom.js';

export const REMINDER_PRESETS = [null, 0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080];

const UNITS = [
  { value: 1, label: 'minutes' },
  { value: 60, label: 'hours' },
  { value: 1440, label: 'days' },
  { value: 10080, label: 'weeks' },
];

/** Picks the largest unit that divides the minutes evenly. */
function split(minutes) {
  for (const u of [...UNITS].reverse()) {
    if (minutes > 0 && minutes % u.value === 0) return { amount: minutes / u.value, unit: u.value };
  }
  return { amount: minutes || 30, unit: 1 };
}

/**
 * @param {number|null} value minutes before the event, or null for none
 * @returns {{ el: HTMLElement, value: number|null }} read `.value` to get the choice
 */
export function reminderPicker(value, { label = 'Reminder' } = {}) {
  const isPreset = REMINDER_PRESETS.includes(value ?? null);
  const select = h(
    'select',
    { class: 'input', 'aria-label': label },
    REMINDER_PRESETS.map((m) => h('option', { value: m ?? '', selected: isPreset && (m ?? null) === (value ?? null) }, reminderLabel(m))),
    !isPreset ? h('option', { value: String(value), selected: true }, reminderLabel(value)) : null,
    h('option', { value: 'custom' }, 'Custom…'),
  );

  const initial = split(isPreset ? 30 : value);
  const amount = h('input', {
    class: 'input narrow',
    type: 'number',
    min: 0,
    max: 999,
    value: initial.amount,
    'aria-label': 'How long before',
  });
  const unit = h(
    'select',
    { class: 'input', 'aria-label': 'Unit' },
    UNITS.map((u) => h('option', { value: u.value, selected: u.value === initial.unit }, u.label)),
  );
  const custom = h('span', { class: 'reminder-custom', hidden: true }, amount, unit, h('span', null, 'before'));

  select.addEventListener('change', () => {
    custom.hidden = select.value !== 'custom';
    if (!custom.hidden) amount.focus();
  });

  const el = h('span', { class: 'reminder-picker' }, select, custom);
  return {
    el,
    get value() {
      if (select.value === 'custom') {
        const n = Math.max(0, Math.round(Number(amount.value) || 0));
        return n * Number(unit.value);
      }
      return select.value === '' ? null : Number(select.value);
    },
  };
}
