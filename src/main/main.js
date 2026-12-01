// Electron main process: window, system tray, background reminders, data
// storage, and file dialogs (.ics import/export, background image).

import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  powerMonitor,
  protocol,
  shell,
  Tray,
} from 'electron';
import { readFile, rename, writeFile, copyFile, mkdir, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseIcs } from './ics-import.js';
import { startReminderService } from './reminders.js';
import { startUpdater } from './updater.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RENDERER_DIR = path.join(__dirname, '..', 'renderer');
const ASSETS_DIR = path.join(__dirname, '..', '..', 'build');
const IS_WINDOWS = process.platform === 'win32';
const START_HIDDEN = process.argv.includes('--hidden');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];

// Serve the UI from a custom app:// scheme so ES modules load cleanly and the
// page is isolated from the local file system.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

// Lets you keep separate data (e.g. for testing) by setting CALENDAR_APP_DATA_DIR.
if (process.env.CALENDAR_APP_DATA_DIR) app.setPath('userData', path.resolve(process.env.CALENDAR_APP_DATA_DIR));

// Only one copy of the app runs at a time; a second launch focuses the first.
const hasLock = app.requestSingleInstanceLock();
if (!hasLock) app.quit();

// Windows needs an app ID for notifications. During development (npm start)
// the Electron executable's path is used so toasts show up without installing.
if (IS_WINDOWS) app.setAppUserModelId(app.isPackaged ? 'com.calendarapp.desktop' : process.execPath);

let mainWindow = null;
let tray = null;
let reminders = null;
let updater = null;
let isQuitting = false;
let backgroundHintShown = false;

const iconPath = (kind) => path.join(ASSETS_DIR, kind === 'ico' && IS_WINDOWS ? 'icon.ico' : 'icon.png');

// ---------- Storage ----------

const dataFile = () => path.join(app.getPath('userData'), 'calendar-data.json');
const backgroundDir = () => path.join(app.getPath('userData'), 'backgrounds');

let cache = null; // latest data, used by the reminder service and settings

async function loadData() {
  for (const file of [dataFile(), `${dataFile()}.bak`]) {
    try {
      cache = JSON.parse(await readFile(file, 'utf8'));
      return cache;
    } catch {
      /* missing or corrupt: try the backup, then start fresh */
    }
  }
  return null;
}

let writeChain = Promise.resolve();
function saveData(data) {
  cache = data;
  applySystemSettings();
  // Serialize writes and write atomically (temp file + rename), keeping a backup.
  writeChain = writeChain.then(async () => {
    const file = dataFile();
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(data), 'utf8');
    if (existsSync(file)) await copyFile(file, `${file}.bak`).catch(() => {});
    await rename(tmp, file);
  });
  return writeChain;
}

const settings = () => cache?.settings || {};
const runInBackground = () => settings().runInBackground !== false;

/** Applies settings that live outside the app (start with Windows). */
function applySystemSettings() {
  if (!app.isPackaged || !['win32', 'darwin'].includes(process.platform)) return;
  const want = settings().startWithWindows !== false;
  const args = ['--hidden'];
  if (app.getLoginItemSettings({ args }).openAtLogin !== want) {
    app.setLoginItemSettings({ openAtLogin: want, args });
  }
}

// ---------- Window ----------

function titleBarColors() {
  const dark = nativeTheme.shouldUseDarkColors;
  return { color: dark ? '#1f1f1f' : '#f5f5f5', symbolColor: dark ? '#ffffff' : '#242424', height: 40 };
}

function createWindow({ show = true } = {}) {
  const icon = iconPath('ico');
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 760,
    minHeight: 520,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1f1f1f' : '#f5f5f5',
    icon: existsSync(icon) ? icon : undefined,
    // On Windows, draw our own title bar but keep the native min/max/close buttons.
    ...(IS_WINDOWS ? { titleBarStyle: 'hidden', titleBarOverlay: titleBarColors() } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Keep the focus timer accurate while the window is hidden in the tray.
      backgroundThrottling: false,
    },
  });

  mainWindow.loadURL('app://calendar/index.html');
  if (show) mainWindow.once('ready-to-show', () => mainWindow?.show());

  // Open external links in the default browser instead of inside the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://')) e.preventDefault();
  });

  // Developer shortcuts (there is no menu bar).
  mainWindow.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const ctrlShift = (input.control || input.meta) && input.shift;
    if (input.key === 'F12' || (ctrlShift && input.key.toLowerCase() === 'i')) {
      mainWindow.webContents.toggleDevTools();
      e.preventDefault();
    } else if (input.key === 'F5' || (ctrlShift && input.key.toLowerCase() === 'r')) {
      mainWindow.webContents.reload();
      e.preventDefault();
    }
  });

  // Closing the window keeps the app running in the tray so reminders still arrive.
  mainWindow.on('close', (e) => {
    if (isQuitting || !runInBackground() || !tray) return;
    e.preventDefault();
    mainWindow.hide();
    if (!backgroundHintShown) {
      backgroundHintShown = true;
      reminders?.notify(
        'Calendar App is still running',
        'Reminders will keep popping up. Right-click the tray icon to quit.',
      );
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function showWindow() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/** Sends a message to the UI once it's ready. */
function sendToUi(channel, payload) {
  showWindow();
  const wc = mainWindow.webContents;
  if (wc.isLoading()) wc.once('did-finish-load', () => wc.send(channel, payload));
  else wc.send(channel, payload);
}

function createTray() {
  try {
    const image = IS_WINDOWS
      ? nativeImage.createFromPath(iconPath('ico'))
      : nativeImage.createFromPath(iconPath('png')).resize({ width: 22, height: 22 });
    tray = new Tray(image);
  } catch {
    tray = null; // no system tray available (some Linux desktops)
    return;
  }
  tray.setToolTip('Calendar App');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Calendar App', click: showWindow },
      { label: 'New event', click: () => sendToUi('ui:new-event') },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
}

// ---------- IPC ----------

ipcMain.handle('data:load', () => loadData());
ipcMain.handle('data:save', (_e, data) => saveData(data));
ipcMain.handle('app:info', () => ({
  platform: process.platform,
  version: app.getVersion(),
  dataPath: dataFile(),
  customTitleBar: IS_WINDOWS,
  isPackaged: app.isPackaged,
  hasTray: !!tray,
}));

ipcMain.handle('ics:import', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Import calendar',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'iCalendar files', extensions: ['ics', 'ical', 'ifb', 'icalendar'] },
      { name: 'All files', extensions: ['*'] },
    ],
  });
  if (result.canceled) return [];
  const out = [];
  for (const file of result.filePaths) {
    try {
      const parsed = parseIcs(await readFile(file, 'utf8'));
      out.push({ file: path.basename(file), ...parsed });
    } catch (err) {
      out.push({ file: path.basename(file), error: String(err.message || err) });
    }
  }
  return out;
});

ipcMain.handle('ics:export', async (_e, { content, defaultName }) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Export calendar',
    defaultPath: defaultName || 'calendar.ics',
    filters: [{ name: 'iCalendar file', extensions: ['ics'] }],
  });
  if (result.canceled || !result.filePath) return null;
  await writeFile(result.filePath, content, 'utf8');
  return result.filePath;
});

// Background image: copied into the app's data folder so the original can move.
ipcMain.handle('background:choose', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose a background image',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: IMAGE_EXTENSIONS }],
  });
  if (result.canceled || !result.filePaths.length) return null;
  const source = result.filePaths[0];
  const ext = path.extname(source).toLowerCase();
  if (!IMAGE_EXTENSIONS.includes(ext.slice(1))) return null;
  await clearBackgrounds();
  await mkdir(backgroundDir(), { recursive: true });
  const name = `background-${Date.now()}${ext}`;
  await copyFile(source, path.join(backgroundDir(), name));
  return name;
});

async function clearBackgrounds() {
  try {
    for (const f of await readdir(backgroundDir())) await rm(path.join(backgroundDir(), f), { force: true });
  } catch {
    /* folder doesn't exist yet */
  }
}
ipcMain.handle('background:clear', () => clearBackgrounds());

ipcMain.handle('notify:show', (_e, { title, body }) => reminders?.notify(String(title || ''), String(body || '')) ?? false);

ipcMain.handle('update:status', () => (updater ? { ...updater.state } : { status: 'idle' }));
ipcMain.handle('update:check', () => updater?.check(true));
ipcMain.handle('update:install', () => {
  isQuitting = true;
  updater?.install();
});

ipcMain.handle('notify:test', () => {
  if (!reminders) return false;
  return reminders.test();
});

ipcMain.handle('theme:set', (_e, theme) => {
  nativeTheme.themeSource = ['light', 'dark'].includes(theme) ? theme : 'system';
  if (IS_WINDOWS && mainWindow) mainWindow.setTitleBarOverlay(titleBarColors());
});

nativeTheme.on('updated', () => {
  if (IS_WINDOWS && mainWindow) mainWindow.setTitleBarOverlay(titleBarColors());
});

// ---------- Lifecycle ----------

app.on('second-instance', showWindow);
app.on('before-quit', () => {
  isQuitting = true;
});

app.whenReady().then(async () => {
  if (!hasLock) return;
  Menu.setApplicationMenu(null);

  protocol.handle('app', async (request) => {
    const { pathname } = new URL(request.url);
    const decoded = decodeURIComponent(pathname);
    // User files (the background image) live in the app's data folder.
    const userPrefix = '/user-files/';
    const base = decoded.startsWith(userPrefix) ? backgroundDir() : RENDERER_DIR;
    const rel = decoded.startsWith(userPrefix) ? decoded.slice(userPrefix.length) : decoded;
    const file = path.normalize(path.join(base, rel));
    if (!file.startsWith(base + path.sep)) return new Response('Forbidden', { status: 403 });
    try {
      const body = await readFile(file);
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      return new Response(body, { headers: { 'content-type': type } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  await loadData();
  applySystemSettings();
  createTray();
  createWindow({ show: !START_HIDDEN });

  reminders = startReminderService({
    getData: () => cache,
    iconPath: iconPath('png'),
    onClick: (info) => {
      if (info) sendToUi('ui:open-occurrence', info);
      else showWindow();
    },
    onFired: (info) => mainWindow?.webContents.send('ui:reminder', info),
  });
  updater = startUpdater({
    onState: (state) => mainWindow?.webContents.send('ui:update', state),
    notify: (title, body) => reminders.notify(title, body),
  });

  // Catch up right away after the computer wakes from sleep.
  powerMonitor.on('resume', () => reminders.check());
  powerMonitor.on('unlock-screen', () => reminders.check());
});

// Make sure the last save reaches the disk before the app exits.
let flushedOnQuit = false;
app.on('will-quit', (e) => {
  if (flushedOnQuit) return;
  e.preventDefault();
  writeChain.finally(() => {
    flushedOnQuit = true;
    app.quit();
  });
});

app.on('window-all-closed', () => {
  // Only reached when the app isn't kept running in the tray.
  writeChain.finally(() => app.quit());
});
