// Electron main process: creates the window, stores data on disk, and
// handles file dialogs for .ics import/export.

import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, protocol, shell } from 'electron';
import { readFile, rename, writeFile, copyFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseIcs } from './ics-import.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RENDERER_DIR = path.join(__dirname, '..', 'renderer');
const ASSETS_DIR = path.join(__dirname, '..', '..', 'build');
const IS_WINDOWS = process.platform === 'win32';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};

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

if (IS_WINDOWS) app.setAppUserModelId('com.calendarapp.desktop');

let mainWindow = null;

// ---------- Storage ----------

const dataFile = () => path.join(app.getPath('userData'), 'calendar-data.json');

async function loadData() {
  for (const file of [dataFile(), `${dataFile()}.bak`]) {
    try {
      return JSON.parse(await readFile(file, 'utf8'));
    } catch {
      /* missing or corrupt: try the backup, then start fresh */
    }
  }
  return null;
}

let writeChain = Promise.resolve();
function saveData(data) {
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

// ---------- Window ----------

function titleBarColors() {
  const dark = nativeTheme.shouldUseDarkColors;
  return { color: dark ? '#1f1f1f' : '#f5f5f5', symbolColor: dark ? '#ffffff' : '#242424', height: 40 };
}

function createWindow() {
  const icon = path.join(ASSETS_DIR, IS_WINDOWS ? 'icon.ico' : 'icon.png');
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
    },
  });

  mainWindow.loadURL('app://calendar/index.html');
  mainWindow.once('ready-to-show', () => mainWindow.show());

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

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ---------- IPC ----------

ipcMain.handle('data:load', () => loadData());
ipcMain.handle('data:save', (_e, data) => saveData(data));
ipcMain.handle('app:info', () => ({
  platform: process.platform,
  version: app.getVersion(),
  dataPath: dataFile(),
  customTitleBar: IS_WINDOWS,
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

ipcMain.handle('theme:set', (_e, theme) => {
  nativeTheme.themeSource = ['light', 'dark'].includes(theme) ? theme : 'system';
  if (IS_WINDOWS && mainWindow) mainWindow.setTitleBarOverlay(titleBarColors());
});

nativeTheme.on('updated', () => {
  if (IS_WINDOWS && mainWindow) mainWindow.setTitleBarOverlay(titleBarColors());
});

// ---------- Lifecycle ----------

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.whenReady().then(() => {
  if (!hasLock) return;
  Menu.setApplicationMenu(null);

  protocol.handle('app', async (request) => {
    const { pathname } = new URL(request.url);
    const file = path.normalize(path.join(RENDERER_DIR, decodeURIComponent(pathname)));
    if (!file.startsWith(RENDERER_DIR + path.sep)) return new Response('Forbidden', { status: 403 });
    try {
      const body = await readFile(file);
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      return new Response(body, { headers: { 'content-type': type } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  createWindow();
});

app.on('window-all-closed', () => {
  // Let any pending save finish before quitting.
  writeChain.finally(() => app.quit());
});
