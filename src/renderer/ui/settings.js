// Settings dialog.

import { format } from '../lib/dates.js';
import { store } from '../store.js';
import { h } from './dom.js';
import { openModal, toast } from './dialog.js';
import { icons } from './icons.js';
import { reminderPicker } from './reminder-picker.js';

const api = window.calendarApi;
const option = (value, label, selected) => h('option', { value, selected: String(value) === String(selected) }, label);

/** URL of the stored background image, or null. */
export function backgroundUrl(settings) {
  const bg = settings.background;
  if (!bg) return null;
  if (bg.dataUrl) return bg.dataUrl; // browser development mode
  if (bg.file) return `app://calendar/user-files/${encodeURIComponent(bg.file)}`;
  return null;
}

/** Applies the background image and panel look to the page. */
export function applyBackground(settings) {
  const url = backgroundUrl(settings);
  const body = document.body;
  body.classList.toggle('has-bg', !!url);
  if (url) body.style.setProperty('--bg-image', `url("${url}")`);
  else body.style.removeProperty('--bg-image');
  body.style.setProperty('--panel-pct', `${settings.panelOpacity ?? 80}%`);
  body.style.setProperty('--bg-blur', `${settings.backgroundBlur ?? 12}px`);
}

export function openSettings({ appInfo }) {
  const s = store.settings;
  const weekday = (d) => format.weekdayLong(new Date(2023, 0, 1 + d));
  const hourLabel = (hr) => format.time(new Date(2000, 0, 1, hr));

  const theme = h('select', { class: 'input' }, option('system', 'Use system setting', s.theme), option('light', 'Light', s.theme), option('dark', 'Dark', s.theme));
  const weekStart = h('select', { class: 'input' }, [0, 1, 6].map((d) => option(d, weekday(d), s.weekStartsOn)));
  const workStart = h('select', { class: 'input' }, Array.from({ length: 24 }, (_, i) => option(i, hourLabel(i), s.workStart)));
  const workEnd = h('select', { class: 'input' }, Array.from({ length: 24 }, (_, i) => option(i + 1, hourLabel((i + 1) % 24), s.workEnd)));
  const reminder = reminderPicker(s.defaultReminder ?? null, { label: 'Default reminder' });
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
  const check = (label, checked, hint, disabled) => {
    const input = h('input', { type: 'checkbox', checked, disabled });
    const el = h(
      'label',
      { class: `settings-check${disabled ? ' disabled' : ''}` },
      input,
      h('span', null, h('span', { class: 'check-label' }, label), hint ? h('span', { class: 'field-hint' }, hint) : null),
    );
    return { el, input };
  };

  // ----- Notifications -----
  const background = check(
    'Keep running in the background when I close the window',
    s.runInBackground !== false,
    'Reminders keep popping up even when the window is closed. The app stays in the system tray (bottom-right, near the clock).',
    !api,
  );
  const canAutoStart = !!appInfo?.isPackaged && ['win32', 'darwin'].includes(appInfo.platform);
  const autoStart = check(
    'Start Calendar App when I sign in to Windows',
    s.startWithWindows !== false,
    canAutoStart
      ? 'It starts quietly in the tray, so you get reminders even if you never open it.'
      : 'Available in the installed app (not when running with npm start).',
    !canAutoStart,
  );
  const testBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn',
      onclick: async () => {
        if (api) {
          const ok = await api.testNotification();
          toast(ok ? 'Test notification sent. Check the bottom-right of your screen.' : 'Notifications are not supported on this system.');
        } else if ('Notification' in window) {
          const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
          if (perm === 'granted') new Notification('Notifications are working', { body: 'This is how event reminders will look.' });
          else toast('Notifications are blocked in this browser.');
        }
      },
    },
    h('span', { html: icons.bell }),
    'Send a test notification',
  );

  // ----- Background image -----
  const preview = h('div', { class: 'bg-preview' });
  const opacity = h('input', { type: 'range', min: 25, max: 100, step: 1, value: s.panelOpacity ?? 80, 'aria-label': 'Panel opacity' });
  const blur = h('input', { type: 'range', min: 0, max: 30, step: 1, value: s.backgroundBlur ?? 12, 'aria-label': 'Blur' });
  const opacityValue = h('span', { class: 'range-value' });
  const blurValue = h('span', { class: 'range-value' });
  const removeBtn = h('button', { type: 'button', class: 'btn danger-subtle' }, 'Remove');
  let currentBackground = s.background;

  const livePreview = () => {
    opacityValue.textContent = `${opacity.value}%`;
    blurValue.textContent = `${blur.value}px`;
    applyBackground({ ...s, background: currentBackground, panelOpacity: Number(opacity.value), backgroundBlur: Number(blur.value) });
    const url = backgroundUrl({ background: currentBackground });
    preview.style.backgroundImage = url ? `url("${url}")` : '';
    preview.classList.toggle('empty', !url);
    preview.textContent = url ? '' : 'No background image';
    removeBtn.hidden = !url;
  };
  opacity.addEventListener('input', livePreview);
  blur.addEventListener('input', livePreview);

  const chooseBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn',
      onclick: async () => {
        if (api) {
          const file = await api.chooseBackground();
          if (!file) return;
          currentBackground = { file };
          // The old image file is replaced on disk, so save the choice right away.
          store.updateSettings({ background: currentBackground });
        } else {
          const dataUrl = await pickImageInBrowser();
          if (!dataUrl) return;
          currentBackground = { dataUrl };
        }
        livePreview();
      },
    },
    h('span', { html: icons.image }),
    'Choose image…',
  );
  removeBtn.addEventListener('click', async () => {
    currentBackground = null;
    if (api) {
      await api.clearBackground();
      store.updateSettings({ background: null });
    }
    livePreview();
  });

  const content = h(
    'div',
    { class: 'settings' },
    h('h3', null, 'Notifications'),
    field('Default reminder for new events', reminder.el),
    background.el,
    autoStart.el,
    h('div', { class: 'settings-row' }, testBtn),
    h('h3', null, 'Background'),
    h(
      'div',
      { class: 'bg-settings' },
      preview,
      h(
        'div',
        { class: 'bg-controls' },
        h('div', { class: 'settings-row' }, chooseBtn, removeBtn),
        h('label', { class: 'range-field' }, h('span', { class: 'field-label' }, 'Panel opacity'), opacity, opacityValue),
        h('label', { class: 'range-field' }, h('span', { class: 'field-label' }, 'Blur'), blur, blurValue),
      ),
    ),
    h('h3', null, 'Appearance'),
    field('Theme', theme),
    h('h3', null, 'Calendar'),
    field('First day of the week', weekStart),
    h('div', { class: 'settings-field' }, h('span', { class: 'field-label' }, 'Work week'), dayChips),
    h('div', { class: 'settings-pair' }, field('Work day starts', workStart), field('Work day ends', workEnd)),
    field('Default event length', duration),
    h('h3', null, 'About'),
    h(
      'div',
      { class: 'about' },
      h('div', null, `Calendar App ${appInfo?.version ? `v${appInfo.version}` : ''}`),
      appInfo?.dataPath ? h('div', { class: 'field-hint' }, 'Your data is stored on this computer at:') : h('div', { class: 'field-hint' }, 'Running in a browser: data is stored in this browser.'),
      appInfo?.dataPath ? h('code', { class: 'path' }, appInfo.dataPath) : null,
    ),
  );
  livePreview();

  let m;
  let saved = false;
  const save = () => {
    const ws = Number(workStart.value);
    let we = Number(workEnd.value);
    if (we <= ws) we = Math.min(24, ws + 1);
    saved = true;
    store.updateSettings({
      theme: theme.value,
      weekStartsOn: Number(weekStart.value),
      workDays: [...workDays].sort(),
      workStart: ws,
      workEnd: we,
      defaultReminder: reminder.value,
      defaultDuration: Number(duration.value),
      runInBackground: background.input.checked,
      startWithWindows: autoStart.input.disabled ? s.startWithWindows : autoStart.input.checked,
      background: currentBackground,
      panelOpacity: Number(opacity.value),
      backgroundBlur: Number(blur.value),
    });
    m.close(true);
  };
  m = openModal({
    title: 'Settings',
    content,
    className: 'modal-settings',
    footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn', onclick: () => m.close(false) }, 'Cancel'), h('button', { class: 'btn primary', onclick: save }, 'Save')],
    // Undo the live preview of the sliders if the dialog is cancelled.
    onClose: () => {
      if (!saved) applyBackground(store.settings);
    },
  });
}

/** Browser development fallback: read an image file as a data URL. */
function pickImageInBrowser() {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: 'image/*' });
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      if (file.size > 3 * 1024 * 1024) {
        toast('In the browser version, pick an image under 3 MB.');
        return resolve(null);
      }
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(file);
    });
    input.click();
  });
}
