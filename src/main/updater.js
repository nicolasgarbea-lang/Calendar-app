// Automatic updates from the GitHub Releases page (installed Windows app only).
//
// The app checks shortly after starting and then every few hours (it usually
// runs in the tray for a long time). New versions download in the background;
// the user can restart to install right away, otherwise the update is
// installed the next time the app quits.
//
// Installing: the downloaded installer normally runs silently. When the app is
// installed for all users (in Program Files) it has to run with admin rights,
// so it goes through Windows' elevate helper and Windows asks for permission.
// (Run silently without them, the installer can't write there and the update
// quietly never happens.) If an update didn't install, the next attempt shows
// the installer's own window, so any problem is visible. Everything is logged
// to <data folder>/logs/updater.log.

import { app } from 'electron';
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import updaterPkg from 'electron-updater';
import { canWriteTo, checkLastAttempt, createFileLogger, readJson, writeJson } from './update-helpers.js';

export const RELEASES_URL = 'https://github.com/nicolasgarbea-lang/Calendar-app/releases/latest';

const FIRST_CHECK_MS = 10 * 1000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
// If something keeps the app alive after "Restart to update", exit anyway so
// the installer can replace its files.
const EXIT_FALLBACK_MS = 8 * 1000;

/**
 * @param {object} o
 *   onState(state): called whenever the update state changes
 *   notify(title, body): shows a short message
 *   onUpdated(version): called at startup when the last update installed fine
 * @returns {{ state, check(), install() }}
 */
export function startUpdater({ onState, notify, onUpdated }) {
  const state = {
    status: 'idle',
    version: null,
    percent: 0,
    error: null,
    current: app.getVersion(),
    failedVersion: null, // a version that was downloaded but didn't install
    needsAdmin: false, // installed for all users: Windows asks for permission to update
    installing: false,
    logPath: null,
    releasesUrl: RELEASES_URL,
  };
  const set = (patch) => {
    Object.assign(state, patch);
    onState({ ...state });
  };

  // Updates only work in the installed Windows app, not with `npm start`.
  if (!app.isPackaged || process.platform !== 'win32') {
    state.status = 'unsupported';
    return { state, check: () => state, install: () => {} };
  }

  const userData = app.getPath('userData');
  const logFile = path.join(userData, 'logs', 'updater.log');
  const attemptFile = path.join(userData, 'update-attempt.json');
  const log = createFileLogger(logFile);
  state.logPath = logFile;

  // Did the last install work?
  const last = checkLastAttempt(readJson(attemptFile), state.current);
  if (last.outcome === 'failed') {
    state.failedVersion = last.attempt.version;
    log.warn(`Version ${last.attempt.version} did not install (still on ${state.current}). Last attempt:`, last.attempt);
  } else if (last.attempt) {
    rmSync(attemptFile, { force: true });
    if (last.outcome === 'updated') {
      log.info(`Updated from ${last.attempt.from} to ${state.current}`);
      onUpdated?.(state.current);
    }
  }

  const installDir = path.dirname(app.getPath('exe'));
  state.needsAdmin = !canWriteTo(installDir);
  log.info(`Calendar App ${state.current} in ${installDir}${state.needsAdmin ? ' (installed for all users: updating needs admin rights)' : ''}`);

  const { autoUpdater } = updaterPkg;
  autoUpdater.logger = log;
  autoUpdater.autoDownload = true;
  // Installing on quit runs the installer silently without admin rights, which
  // can't work for an all-users install. Those install via "Restart to update".
  autoUpdater.autoInstallOnAppQuit = !state.needsAdmin;

  let manual = false;
  let installing = false;
  let exitTimer = null;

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
        state.needsAdmin
          ? 'Click "Restart to update" to install it. Windows will ask for permission.'
          : 'Restart the app to install the update, or it will install the next time you quit.',
      );
    }
  });
  autoUpdater.on('error', (err) => {
    const message = String(err?.message || err);
    if (installing) {
      // The installer couldn't be started: stay open and say so.
      installing = false;
      clearTimeout(exitTimer);
      rmSync(attemptFile, { force: true });
      log.error('Install failed to start:', message);
      set({ status: 'ready', installing: false, failedVersion: state.version, error: message });
      return;
    }
    // Background checks fail quietly (e.g. when offline); manual checks show the error.
    set({ status: manual ? 'error' : state.status === 'checking' ? 'idle' : state.status, error: message });
  });

  // Remember an install that happens when the app quits, to check it after the restart.
  app.once('quit', () => {
    if (!installing && state.status === 'ready' && autoUpdater.autoInstallOnAppQuit) {
      writeJson(attemptFile, { version: state.version, from: state.current, at: new Date().toISOString(), mode: 'on-quit' });
    }
  });

  const check = (isManual = false) => {
    manual = isManual;
    if (state.status === 'downloading' || state.status === 'ready') return { ...state };
    autoUpdater.checkForUpdates().catch(() => {});
    return { ...state };
  };

  /** Runs the installer with admin rights (Windows asks for permission), then quits. */
  function installElevated() {
    const installer = autoUpdater.installerPath;
    const elevate = path.join(process.resourcesPath, 'elevate.exe');
    if (!installer || !existsSync(installer) || !existsSync(elevate)) {
      log.warn(`Can't run elevated (installer: ${installer}, elevate.exe found: ${existsSync(elevate)})`);
      return false;
    }
    // Otherwise electron-updater would also run it again, without admin rights, on quit.
    autoUpdater.autoInstallOnAppQuit = false;
    const args = [installer, '--updated', '/S', '--force-run'];
    log.info(`Executing: ${elevate} ${args.join(' ')}`);
    try {
      const child = spawn(elevate, args, { detached: true, stdio: 'ignore' });
      child.on('error', (e) => log.error('elevate.exe failed:', e));
      child.unref();
    } catch (e) {
      log.error('elevate.exe failed:', e);
      return false;
    }
    setImmediate(() => app.quit());
    return true;
  }

  function install() {
    if (state.status !== 'ready' || installing) return;
    // After a failed attempt, show the installer so any problem is visible.
    const mode = state.needsAdmin ? 'elevated' : state.failedVersion === state.version ? 'visible' : 'silent';
    writeJson(attemptFile, { version: state.version, from: state.current, at: new Date().toISOString(), mode });
    log.info(`Installing ${state.version} (${mode})`);
    installing = true;
    set({ installing: true, error: null });
    exitTimer = setTimeout(() => {
      log.warn('Still running after asking to quit; exiting so the installer can continue.');
      app.exit(0);
    }, EXIT_FALLBACK_MS);

    if (mode === 'elevated' && installElevated()) return;
    // Silent: install and start again. Visible: the installer's window, which also restarts the app.
    autoUpdater.quitAndInstall(mode === 'silent', true);
  }

  setTimeout(() => check(false), FIRST_CHECK_MS);
  setInterval(() => check(false), CHECK_EVERY_MS);

  return { state, check, install };
}
