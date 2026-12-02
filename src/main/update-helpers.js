// Small helpers for the updater (no Electron imports, so they can be tested).

import { appendFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Compares "1.2.3" versions. Positive if `a` is newer than `b`, negative if older, 0 if equal. */
export function compareVersions(a, b) {
  const parts = (v) => String(v ?? '').replace(/^v/, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/**
 * True if files can be created in `dir`. An app installed "for all users" (in
 * Program Files) can't be updated without asking Windows for permission.
 * (fs.access can't tell on Windows: it ignores folder permissions.)
 */
export function canWriteTo(dir) {
  const probe = path.join(dir, `.write-test-${process.pid}-${Date.now()}`);
  try {
    writeFileSync(probe, '');
    rmSync(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}

/** A logger (info/warn/error/debug) that appends to `file`, starting over when it gets large. */
export function createFileLogger(file, { maxBytes = 512 * 1024 } = {}) {
  const write = (level, args) => {
    try {
      mkdirSync(path.dirname(file), { recursive: true });
      try {
        if (statSync(file).size > maxBytes) rmSync(file, { force: true });
      } catch {
        /* no log yet */
      }
      const text = args.map((a) => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
      appendFileSync(file, `${new Date().toISOString()} [${level}] ${text}\n`);
    } catch {
      /* logging must never break the app */
    }
  };
  return {
    info: (...a) => write('info', a),
    warn: (...a) => write('warn', a),
    error: (...a) => write('error', a),
    debug: () => {},
  };
}

export function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function writeJson(file, value) {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(value));
  } catch {
    /* not critical */
  }
}

/**
 * Looks at the record of the last install attempt after a restart.
 * Returns { outcome: 'none' | 'failed' | 'updated', attempt }.
 */
export function checkLastAttempt(attempt, currentVersion) {
  if (!attempt?.version) return { outcome: 'none', attempt: null };
  if (compareVersions(attempt.version, currentVersion) > 0) return { outcome: 'failed', attempt };
  return { outcome: attempt.from && compareVersions(currentVersion, attempt.from) > 0 ? 'updated' : 'none', attempt };
}
