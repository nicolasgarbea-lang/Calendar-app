import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { canWriteTo, checkLastAttempt, compareVersions, createFileLogger, readJson, writeJson } from '../src/main/update-helpers.js';

test('version comparison', () => {
  assert.equal(compareVersions('0.5.0', '0.4.0'), 1);
  assert.equal(compareVersions('0.4.0', '0.5.0'), -1);
  assert.equal(compareVersions('0.10.0', '0.9.9'), 1); // numbers, not text
  assert.equal(compareVersions('v1.2.3', '1.2.3'), 0);
  assert.equal(compareVersions('1.2', '1.2.0'), 0);
  assert.equal(compareVersions('1.3.0-beta.1', '1.2.9'), 1);
});

test('what happened to the last install attempt', () => {
  assert.equal(checkLastAttempt(null, '0.4.0').outcome, 'none');
  // Still on the old version after trying to install 0.5.1: it failed.
  const failed = checkLastAttempt({ version: '0.5.1', from: '0.5.0', mode: 'silent' }, '0.5.0');
  assert.equal(failed.outcome, 'failed');
  assert.equal(failed.attempt.mode, 'silent');
  assert.equal(checkLastAttempt({ version: '0.5.1', from: '0.5.0' }, '0.5.1').outcome, 'updated');
  // Installed something even newer by hand in the meantime.
  assert.equal(checkLastAttempt({ version: '0.5.1', from: '0.5.0' }, '0.6.0').outcome, 'updated');
});

test('checking whether the install folder is writable', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cal-update-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(canWriteTo(dir), true);
  assert.deepEqual(readdirSync(dir), []); // the probe file is cleaned up
  assert.equal(canWriteTo(path.join(dir, 'does-not-exist')), false);
});

test('the update log and the attempt record', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cal-update-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'logs', 'updater.log');
  const log = createFileLogger(file, { maxBytes: 5000 });
  log.info('Installing', '0.5.1');
  log.error(new Error('boom'));
  log.warn('attempt:', { version: '0.5.1' });
  const text = readFileSync(file, 'utf8');
  assert.match(text, /\[info\] Installing 0\.5\.1/);
  assert.match(text, /\[error\] Error: boom/);
  assert.match(text, /\[warn\] attempt: \{"version":"0\.5\.1"\}/);
  // Starts over when it grows past the limit.
  writeFileSync(file, 'x'.repeat(6000));
  log.info('fresh');
  assert.match(readFileSync(file, 'utf8'), /^\S+ \[info\] fresh\n$/);

  const attempt = path.join(dir, 'update-attempt.json');
  assert.equal(readJson(attempt), null);
  writeJson(attempt, { version: '0.5.1', from: '0.5.0' });
  assert.deepEqual(readJson(attempt), { version: '0.5.1', from: '0.5.0' });
});
