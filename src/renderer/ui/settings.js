// Settings dialog.

import { format } from '../lib/dates.js';
import { store } from '../store.js';
import { clear, h } from './dom.js';
import { confirmDialog, openModal, toast } from './dialog.js';
import { LABEL_COLORS, countLabel, isValidLabelName, nextLabelColor, normalizeLabelName } from '../lib/labels.js';
import { labelColorStyle } from './labels-ui.js';
import { uid } from '../store.js';
import { icons } from './icons.js';
import { reminderPicker } from './reminder-picker.js';
import { clampVolume, DEFAULT_REMINDER_SOUND, playSound, REMINDER_SOUNDS } from '../lib/sounds.js';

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
  const soundSelect = h('select', { class: 'input' }, REMINDER_SOUNDS.map((x) => option(x.id, x.name, s.reminderSound ?? DEFAULT_REMINDER_SOUND)));
  const volume = h('input', { type: 'range', min: 0, max: 100, step: 5, value: clampVolume(s.alertVolume), 'aria-label': 'Alert volume' });
  const volumeValue = h('span', { class: 'range-value' });
  const showVolume = () => (volumeValue.textContent = `${volume.value}%`);
  showVolume();
  const previewSound = () => playSound(soundSelect.value === 'none' ? null : soundSelect.value, Number(volume.value));
  volume.addEventListener('input', showVolume);
  volume.addEventListener('change', previewSound);
  soundSelect.addEventListener('change', previewSound);
  const previewBtn = h('button', { type: 'button', class: 'icon-btn', title: 'Play sound', 'aria-label': 'Play sound', html: icons.play, onclick: previewSound });
  const windowsNotifications = check(
    'Also show reminders in the Windows notification center',
    !!s.windowsNotifications,
    'Reminders always pop up in the bottom-right corner of the screen. Turn this on to also keep them in the Windows notification list.',
    !api,
  );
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
          const ok = await api.testNotification({ sound: soundSelect.value, volume: Number(volume.value) });
          if (!ok) toast('Could not show the test reminder.');
        } else if ('Notification' in window) {
          previewSound();
          const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
          if (perm === 'granted') new Notification('Notifications are working', { body: 'This is how event reminders will look.' });
          else toast('Notifications are blocked in this browser.');
        }
      },
    },
    h('span', { html: icons.bell }),
    'Show a test reminder',
  );

  // ----- Updates -----
  const updateText = h('span', { class: 'field-hint' });
  const checkBtn = h('button', { type: 'button', class: 'btn' }, 'Check for updates');
  const restartBtn = h('button', { type: 'button', class: 'btn primary', hidden: true, onclick: async () => { await store.flush(); api.installUpdate(); } }, 'Restart and update');
  // Shown when an update didn't install: the installer can always be run by hand.
  const updateHelp = h('div', { class: 'field-hint update-help', hidden: true });
  const showUpdate = (u) => {
    if (!u) return;
    const failed = u.status === 'ready' && u.failedVersion === u.version;
    let ready = `Version ${u.version} is ready to install.`;
    if (failed) ready = `Version ${u.version} didn't install last time.${u.needsAdmin ? ' Windows will ask for permission.' : ' This time the installer window will open, so you can see what happens.'}`;
    else if (u.needsAdmin) ready += ' Windows will ask for permission, because the app is installed for all users.';
    const text = {
      unsupported: 'Automatic updates work in the installed app (not with npm start).',
      idle: 'Updates are checked automatically.',
      checking: 'Checking for updates…',
      'up-to-date': "You're up to date.",
      downloading: `Downloading version ${u.version || ''}… ${u.percent || 0}%`,
      ready: u.installing ? 'Installing… the app will close and start again.' : ready,
      error: `Couldn't check for updates${u.error ? `: ${u.error}` : ''}.`,
    }[u.status] || '';
    updateText.textContent = text;
    checkBtn.hidden = u.status === 'unsupported' || u.status === 'ready';
    checkBtn.disabled = u.status === 'checking' || u.status === 'downloading';
    restartBtn.hidden = u.status !== 'ready';
    restartBtn.disabled = !!u.installing;
    const showHelp = (failed || (u.status === 'ready' && u.error)) && !u.installing;
    updateHelp.hidden = !showHelp;
    if (showHelp) {
      clear(updateHelp).append(
        u.error ? `The installer couldn't start: ${u.error}. ` : '',
        'You can also ',
        h('a', { href: u.releasesUrl, target: '_blank', rel: 'noopener' }, 'download the installer'),
        ' and run it yourself. Your data is kept.',
        u.logPath ? h('div', null, 'Update log: ', h('code', { class: 'path' }, u.logPath)) : null,
      );
    }
  };
  checkBtn.addEventListener('click', async () => showUpdate(await api.checkForUpdates()));
  const updateRow = api ? h('div', null, h('div', { class: 'settings-row update-row' }, checkBtn, restartBtn, updateText), updateHelp) : null;
  let stopUpdateListener = null;
  if (api) {
    api.updateStatus().then(showUpdate);
    stopUpdateListener = api.onUpdate(showUpdate);
  }

  // ----- Labels -----
  let draftLabels = store.labels.map((l) => ({ ...l }));
  const labelError = h('div', { class: 'field-error', hidden: true });
  const labelsList = h('div', { class: 'labels-list' });
  const usage = (label) => {
    const original = store.labels.find((x) => x.id === label.id);
    if (!original) return 0;
    return store.events.filter((e) => countLabel(e.title, original.name)).length;
  };
  const renderLabels = () => {
    labelsList.replaceChildren(
      ...draftLabels.map((l) => {
        const palette = h(
          'div',
          { class: 'label-palette', hidden: true },
          LABEL_COLORS.map((c) =>
            h('button', {
              type: 'button',
              class: `swatch${c.light === l.color ? ' selected' : ''}`,
              style: { background: c.light },
              title: c.name,
              'aria-label': c.name,
              onclick: () => {
                l.color = c.light;
                renderLabels();
              },
            }),
          ),
        );
        const used = usage(l);
        return h(
          'div',
          { class: 'label-row' },
          h(
            'div',
            { class: 'label-row-main' },
            h(
              'button',
              {
                type: 'button',
                class: 'label-swatch-btn',
                style: labelColorStyle(l.color),
                title: 'Change colour',
                'aria-label': `Colour of @${l.name}`,
                onclick: () => (palette.hidden = !palette.hidden),
              },
              h('span', { class: 'label-dot' }),
            ),
            h('span', { class: 'label-at' }, '@'),
            h('input', {
              class: 'input label-name',
              type: 'text',
              value: l.name,
              'aria-label': 'Label name',
              oninput: (e) => (l.name = e.target.value),
            }),
            h('span', { class: 'field-hint label-usage' }, used ? `${used} event${used === 1 ? '' : 's'}` : 'Not used yet'),
            h('button', {
              type: 'button',
              class: 'icon-btn small',
              title: 'Delete label',
              'aria-label': `Delete @${l.name}`,
              html: icons.delete,
              onclick: () => {
                draftLabels = draftLabels.filter((x) => x !== l);
                renderLabels();
              },
            }),
          ),
          palette,
        );
      }),
    );
  };
  const newLabelInput = h('input', { class: 'input label-name', type: 'text', placeholder: 'e.g. study, gym, side-project', 'aria-label': 'New label name' });
  const addLabel = () => {
    const name = normalizeLabelName(newLabelInput.value);
    if (!name) return;
    if (!isValidLabelName(name)) return showLabelError('Use letters, numbers, - or _ only.');
    if (draftLabels.some((l) => normalizeLabelName(l.name).toLowerCase() === name.toLowerCase())) return showLabelError(`@${name} already exists.`);
    draftLabels.push({ id: uid(), name, color: nextLabelColor(draftLabels) });
    newLabelInput.value = '';
    labelError.hidden = true;
    renderLabels();
  };
  const showLabelError = (msg) => {
    labelError.textContent = msg;
    labelError.hidden = false;
    return false;
  };
  newLabelInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addLabel();
    }
  });
  renderLabels();

  /** Validates labels and asks about deleted ones. Returns false to cancel saving. */
  const commitLabels = async () => {
    for (const l of draftLabels) l.name = normalizeLabelName(l.name);
    const names = new Set();
    for (const l of draftLabels) {
      if (!l.name || !isValidLabelName(l.name)) return showLabelError(`"${l.name || '(empty)'}" isn't a valid label name. Use letters, numbers, - or _.`);
      if (names.has(l.name.toLowerCase())) return showLabelError(`@${l.name} is listed twice.`);
      names.add(l.name.toLowerCase());
    }
    const key = (list) => JSON.stringify(list.map((l) => [l.id, l.name, l.color]));
    if (key(draftLabels) === key(store.labels)) return true;
    const deleted = store.labels.filter((l) => !draftLabels.some((d) => d.id === l.id));
    const affected = deleted.reduce((n, l) => n + store.events.filter((e) => countLabel(e.title, l.name)).length, 0);
    let stripDeleted = false;
    if (affected) {
      const choice = await confirmDialog({
        title: 'Remove deleted labels from event titles?',
        message: `${deleted.map((l) => `@${l.name}`).join(', ')} appear${deleted.length === 1 ? 's' : ''} in ${affected} event title${affected === 1 ? '' : 's'}.`,
        buttons: [
          { label: 'Cancel', value: null },
          { label: 'Keep the text', value: 'keep' },
          { label: 'Remove from titles', value: 'strip', variant: 'primary' },
        ],
      });
      if (!choice) return false;
      stripDeleted = choice === 'strip';
    }
    store.saveLabels(draftLabels, { stripDeleted });
    return true;
  };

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
    h('div', { class: 'settings-field' }, h('span', { class: 'field-label' }, 'Reminder sound'), h('div', { class: 'settings-row sound-row' }, soundSelect, previewBtn)),
    h(
      'label',
      { class: 'range-field' },
      h('span', { class: 'field-label' }, 'Volume'),
      volume,
      volumeValue,
    ),
    h('div', { class: 'field-hint settings-intro' }, 'The volume is used for reminders and for the focus timer.'),
    windowsNotifications.el,
    background.el,
    autoStart.el,
    h('div', { class: 'settings-row' }, testBtn),
    h('h3', null, 'Labels'),
    h('div', { class: 'field-hint settings-intro' }, 'Type @label in an event title (e.g. "Physics @lecture") to tag it. Focus time and to-dos are then counted per label on the Productivity page. Renaming a label also renames it in your events.'),
    labelsList,
    h('div', { class: 'label-row-main label-add' }, h('span', { class: 'label-at' }, '@'), newLabelInput, h('button', { type: 'button', class: 'btn', onclick: addLabel }, 'Add label')),
    labelError,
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
      h('div', { class: 'about-version' }, `Calendar App ${appInfo?.version ? `v${appInfo.version}` : ''}`),
      updateRow,
      appInfo?.dataPath ? h('div', { class: 'field-hint' }, 'Your data is stored on this computer at:') : h('div', { class: 'field-hint' }, 'Running in a browser: data is stored in this browser.'),
      appInfo?.dataPath ? h('code', { class: 'path' }, appInfo.dataPath) : null,
    ),
  );
  livePreview();

  let m;
  let saved = false;
  const save = async () => {
    if (!(await commitLabels())) return;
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
      reminderSound: soundSelect.value,
      alertVolume: Number(volume.value),
      windowsNotifications: windowsNotifications.input.checked,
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
      stopUpdateListener?.();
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
