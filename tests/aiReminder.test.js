import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { aiReminder, setAiReminder } from '../src/aiReminder.js';

const DAY = 24 * 60 * 60 * 1000;
const TWO_AIS = { roles: { obrera: 'claude', portera: 'codex' } };
const THREE_AIS = { roles: { obrera: 'claude', portera: 'codex', soldado: 'agy' } };

async function withStatePath(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'kebel-reminder-'));
  try {
    await fn(path.join(dir, 'reminders.json'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('with fewer than 3 different AIs, kb reminds which ones there are and how to add another', async () => {
  await withStatePath(async (statePath) => {
    const message = await aiReminder({ config: TWO_AIS, statePath, now: 0 });
    assert.match(message, /tienes 2 IAs distintas: claude, codex/);
    assert.match(message, /kb init --reconfigure/);
    assert.match(message, /kb recordar off/);
  });
});

test('the same AI in two roles counts once', async () => {
  await withStatePath(async (statePath) => {
    const config = { roles: { obrera: 'claude', portera: 'codex', soldado: 'codex' } };
    assert.match(await aiReminder({ config, statePath, now: 0 }), /tienes 2 IAs distintas/);
  });
});

test('with 3 different AIs, or before kb init, there is nothing to remind', async () => {
  await withStatePath(async (statePath) => {
    assert.equal(await aiReminder({ config: THREE_AIS, statePath, now: 0 }), null);
    assert.equal(await aiReminder({ config: null, statePath, now: 0 }), null);
  });
});

test('the reminder shows at most once a day', async () => {
  await withStatePath(async (statePath) => {
    assert.ok(await aiReminder({ config: TWO_AIS, statePath, now: 0 }));
    assert.equal(await aiReminder({ config: TWO_AIS, statePath, now: DAY - 1 }), null);
    assert.ok(await aiReminder({ config: TWO_AIS, statePath, now: DAY }));
  });
});

test('kb recordar off silences it for good, and kb recordar on brings it back', async () => {
  await withStatePath(async (statePath) => {
    await setAiReminder({ enabled: false, statePath });
    assert.equal(await aiReminder({ config: TWO_AIS, statePath, now: 0 }), null);
    assert.equal(await aiReminder({ config: TWO_AIS, statePath, now: 10 * DAY }), null);
    assert.equal(JSON.parse(await readFile(statePath, 'utf8')).off, true);
    await setAiReminder({ enabled: true, statePath });
    assert.ok(await aiReminder({ config: TWO_AIS, statePath, now: 10 * DAY }));
  });
});
