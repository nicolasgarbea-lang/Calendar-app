// Automatic updates from the GitHub Releases page (installed Windows app only).
//
// The app checks shortly after starting and then every few hours (it usually
// runs in the tray for a long time). New versions download in the background;
// the user can restart to install right away, otherwise the update is
// installed the next time the app quits.

import { app } from 'electron';
import updaterPkg from 'electron-updater';

const FIRST_CHECK_MS = 10 * 1000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/**
 * @param {object} o
 *   onState(state): called whenever the update state changes
 *   notify(title, body): shows a desktop notification
 * @returns {{ state, check(), install() }}
 */
export function startUpdater({ onState, notify }) {
  const state = { status: 'idle', version: null, percent: 0, error: null, current: app.getVersion() };
  const set = (patch) => {
    Object.assign(state, patch);
    onState({ ...state });
  };

  // Updates only work in the installed Windows app, not with `npm start`.
  if (!app.isPackaged || process.platform !== 'win32') {
    state.status = 'unsupported';
    return { state, check: () => state, install: () => {} };
  }

  const { autoUpdater } = updaterPkg;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;

  let manual = false;
  autoUpdater.on('checking-for-update', () => set({ status: 'checking', error: null }));
  autoUpdater.on('update-available', (info) => set({ status: 'downloading', version: info.version, percent: 0 }));
  autoUpdater.on('update-not-available', () => set({ status: 'up-to-date', checkedAt: Date.now() }));
  autoUpdater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round(p.percent || 0) }));
  autoUpdater.on('update-downloaded', (info) => {
    const already = state.status === 'ready' && state.version === info.version;
    set({ status: 'ready', version: info.version, percent: 100 });
    if (!already) {
      notify(
        `Calendar App ${info.version} is ready`,
        'Restart the app to install the update, or it will install the next time you quit.',
      );
    }
  });
  autoUpdater.on('error', (err) => {
    // Background checks fail quietly (e.g. when offline); manual checks show the error.
    set({ status: manual ? 'error' : state.status === 'checking' ? 'idle' : state.status, error: String(err?.message || err) });
  });

  const check = (isManual = false) => {
    manual = isManual;
    if (state.status === 'downloading' || state.status === 'ready') return { ...state };
    autoUpdater.checkForUpdates().catch(() => {});
    return { ...state };
  };

  setTimeout(() => check(false), FIRST_CHECK_MS);
  setInterval(() => check(false), CHECK_EVERY_MS);

  return {
    state,
    check,
    // Silent install, then start the app again.
    install: () => autoUpdater.quitAndInstall(true, true),
  };
}
