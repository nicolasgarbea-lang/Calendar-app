// Settings dialog.

import { format } from '../lib/dates.js';
import { store } from '../store.js';
import { h } from './dom.js';
import { openModal } from './dialog.js';
import { REMINDER_OPTIONS } from './editor.js';

const option = (value, label, selected) => h('option', { value, selected: String(value) === String(selected) }, label);

export function openSettings({ appInfo }) {
  const s = store.settings;
  const weekday = (d) => format.weekdayLong(new Date(2023, 0, 1 + d));
  const hourLabel = (hr) => format.time(new Date(2000, 0, 1, hr));

  const theme = h('select', { class: 'input' }, option('system', 'Use system setting', s.theme), option('light', 'Light', s.theme), option('dark', 'Dark', s.theme));
  const weekStart = h('select', { class: 'input' }, [0, 1, 6].map((d) => option(d, weekday(d), s.weekStartsOn)));
  const workStart = h('select', { class: 'input' }, Array.from({ length: 24 }, (_, i) => option(i, hourLabel(i), s.workStart)));
  const workEnd = h('select', { class: 'input' }, Array.from({ length: 24 }, (_, i) => option(i + 1, hourLabel((i + 1) % 24), s.workEnd)));
  const reminder = h('select', { class: 'input' }, REMINDER_OPTIONS.map((r) => option(r.value, r.label, s.defaultReminder ?? '')));
  const duration = h('select', { class: 'input' }, [15, 30, 45, 60, 90, 120].map((m) => option(m, m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? 's' : ''}`, s.defaultDuration)));

  const workDays = new Set(s.workDays);
  const dayChips = h('div', { class: 'day-chips' });
  for (let i = 0; i < 7; i++) {
    const d = (s.weekStartsOn + i) % 7;
    dayChips.append(
      h(
        'button',
        {
          type: 'button',
          class: `day-chip${workDays.has(d) ? ' on' : ''}`,
          title: weekday(d),
          'aria-pressed': String(workDays.has(d)),
          onclick: (e) => {
            if (workDays.has(d) && workDays.size === 1) return;
            workDays.has(d) ? workDays.delete(d) : workDays.add(d);
            e.currentTarget.classList.toggle('on', workDays.has(d));
            e.currentTarget.setAttribute('aria-pressed', String(workDays.has(d)));
          },
        },
        format.weekdayShort(new Date(2023, 0, 1 + d)).slice(0, 2),
      ),
    );
  }

  const field = (label, control, hint) =>
    h('label', { class: 'settings-field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'field-hint' }, hint) : null);

  const content = h(
    'div',
    { class: 'settings' },
    h('h3', null, 'Appearance'),
    field('Theme', theme),
    h('h3', null, 'Calendar'),
    field('First day of the week', weekStart),
    h('div', { class: 'settings-field' }, h('span', { class: 'field-label' }, 'Work week'), dayChips),
    h('div', { class: 'settings-pair' }, field('Work day starts', workStart), field('Work day ends', workEnd)),
    h('h3', null, 'New events'),
    h('div', { class: 'settings-pair' }, field('Default reminder', reminder), field('Default length', duration)),
    h('h3', null, 'About'),
    h(
      'div',
      { class: 'about' },
      h('div', null, `Calendar App ${appInfo?.version ? `v${appInfo.version}` : ''}`),
      appInfo?.dataPath ? h('div', { class: 'field-hint' }, 'Your data is stored on this computer at:') : h('div', { class: 'field-hint' }, 'Running in a browser: data is stored in this browser.'),
      appInfo?.dataPath ? h('code', { class: 'path' }, appInfo.dataPath) : null,
    ),
  );

  let m;
  const save = () => {
    const ws = Number(workStart.value);
    let we = Number(workEnd.value);
    if (we <= ws) we = Math.min(24, ws + 1);
    store.updateSettings({
      theme: theme.value,
      weekStartsOn: Number(weekStart.value),
      workDays: [...workDays].sort(),
      workStart: ws,
      workEnd: we,
      defaultReminder: reminder.value === '' ? null : Number(reminder.value),
      defaultDuration: Number(duration.value),
    });
    m.close(true);
  };
  m = openModal({
    title: 'Settings',
    content,
    className: 'modal-settings',
    footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn', onclick: () => m.close(false) }, 'Cancel'), h('button', { class: 'btn primary', onclick: save }, 'Save')],
  });
}
