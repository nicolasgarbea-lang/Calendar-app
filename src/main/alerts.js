// On-screen alert pop-up: a small always-on-top window in the bottom-right
// corner of the screen, like Outlook's reminder window. It shows reminders and
// focus timer announcements and plays a sound. Unlike Windows notifications,
// it isn't hidden by Do Not Disturb, notification settings or the portable app.

import { BrowserWindow, ipcMain, Notification, screen } from 'electron';

const WIDTH = 380;
const MARGIN = 12;

/**
 * Items look like { id, kind: 'reminder' | 'focus' | 'info', title, ... }. Two
 * fields stay in the main process: `payload` (anything the action handler needs)
 * and `autoCloseMs` (dismiss automatically after this long).
 *
 * @param {object} o
 *   url: page shown in the pop-up
 *   preload: the pop-up's preload script
 *   backgroundColor(): window colour shown before the page paints
 *   onAction(item, action, arg): a button was pressed; the item is dismissed afterwards
 */
export function createAlertCenter({ url, preload, backgroundColor, onAction }) {
  let win = null;
  let ready = false;
  let items = [];
  let sounds = [];
  let contentHeight = 0;
  const closeTimers = new Map();

  const forPage = ({ payload, autoCloseMs, ...rest }) => rest;

  function bounds() {
    const area = screen.getPrimaryDisplay().workArea;
    const height = Math.round(Math.max(60, Math.min(contentHeight || 180, area.height - 2 * MARGIN)));
    return {
      x: Math.round(area.x + area.width - WIDTH - MARGIN),
      y: Math.round(area.y + area.height - height - MARGIN),
      width: WIDTH,
      height,
    };
  }

  function open() {
    if (win) return;
    ready = false;
    contentHeight = 0;
    const w = new BrowserWindow({
      ...bounds(),
      show: false,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: 'Calendar App alerts',
      backgroundColor: backgroundColor(),
      webPreferences: {
        preload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        autoplayPolicy: 'no-user-gesture-required',
        backgroundThrottling: false,
      },
    });
    w.setAlwaysOnTop(true, 'screen-saver'); // above full-screen windows too
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    // Closing the pop-up itself (Alt+F4) dismisses everything in it.
    w.on('close', () => {
      if (win !== w) return;
      items = [];
      sounds = [];
      clearTimers();
    });
    w.on('closed', () => {
      if (win !== w) return;
      win = null;
      ready = false;
    });
    w.loadURL(url);
    win = w;
  }

  function sync() {
    if (!items.length) {
      sounds = [];
      if (win) {
        const w = win;
        win = null;
        ready = false;
        w.destroy();
      }
      return;
    }
    open();
    if (!ready) return; // sent once the page says it's ready
    win.webContents.send('alerts:items', items.map(forPage));
    for (const s of sounds.splice(0)) win.webContents.send('alerts:play', s);
  }

  function clearTimers() {
    for (const t of closeTimers.values()) clearTimeout(t);
    closeTimers.clear();
  }

  /** Shows (or replaces, by id) an item. `sound`: { sound, volume } or null. */
  function show(item, { sound = null } = {}) {
    items = [item, ...items.filter((i) => i.id !== item.id)];
    clearTimeout(closeTimers.get(item.id));
    closeTimers.delete(item.id);
    if (item.autoCloseMs) closeTimers.set(item.id, setTimeout(() => dismiss(item.id), item.autoCloseMs));
    if (sound) sounds.push(sound);
    sync();
    if (win?.isVisible()) win.moveTop();
  }

  function dismiss(id) {
    if (!items.some((i) => i.id === id)) return;
    clearTimeout(closeTimers.get(id));
    closeTimers.delete(id);
    items = items.filter((i) => i.id !== id);
    sync();
  }

  function dismissAll() {
    clearTimers();
    items = [];
    sync();
  }

  // ----- Messages from the pop-up page -----
  const fromPopup = (e) => !!win && e.sender === win.webContents;

  ipcMain.on('alerts:ready', (e) => {
    if (!fromPopup(e)) return;
    ready = true;
    sync();
  });

  // The page reports how tall its content is; the window grows upwards from the corner.
  ipcMain.on('alerts:resize', (e, height) => {
    if (!fromPopup(e) || !Number.isFinite(height)) return;
    contentHeight = Math.ceil(height);
    win.setBounds(bounds());
    if (!win.isVisible() && items.length) win.showInactive(); // don't steal the keyboard
  });

  ipcMain.on('alerts:action', (e, msg) => {
    if (!fromPopup(e)) return;
    const { id, action, arg } = msg || {};
    if (action === 'dismiss-all') return dismissAll();
    const item = items.find((i) => i.id === id);
    if (!item) return;
    if (action !== 'dismiss') onAction(item, String(action), arg);
    dismiss(item.id);
  });

  const reposition = () => win?.setBounds(bounds());
  screen.on('display-metrics-changed', reposition);
  screen.on('display-added', reposition);
  screen.on('display-removed', reposition);

  return { show, dismiss, dismissAll, has: (id) => items.some((i) => i.id === id) };
}

const liveNotifications = new Set(); // keep references so click handlers aren't garbage-collected

/** A Windows notification (optional, in addition to the pop-up). Silent: the pop-up plays the sound. */
export function showNativeNotification({ title, body, icon, onClick }) {
  if (!Notification.isSupported()) return false;
  const n = new Notification({ title, body, icon, silent: true });
  liveNotifications.add(n);
  const done = () => liveNotifications.delete(n);
  n.on('click', () => {
    done();
    onClick?.();
  });
  n.on('close', done);
  n.on('failed', done);
  n.show();
  return true;
}
