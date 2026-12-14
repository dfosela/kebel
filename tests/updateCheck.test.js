import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkForUpdate, isNewerVersion, formatUpdateNotice, notifyUpdate } from '../src/updateCheck.js';

const HOUR = 60 * 60 * 1000;

async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'kebel-update-'));
  try {
    await fn(path.join(dir, 'update-check.json'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// A fake fetch answering like the npm registry's /latest endpoint, counting its calls.
const registry = (version) => {
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    return { ok: true, json: async () => ({ version }) };
  };
  return { fetchFn, calls };
};

test('isNewerVersion compares major.minor.patch numerically', () => {
  assert.equal(isNewerVersion('0.10.0', '0.9.0'), true);
  assert.equal(isNewerVersion('0.9.0', '0.9.0'), false);
  assert.equal(isNewerVersion('0.8.9', '0.9.0'), false);
  assert.equal(isNewerVersion('1.0.0', '0.99.99'), true);
});

test('a newer version on npm is reported, and the answer is cached', async () => {
  await withTempDir(async (cachePath) => {
    const { fetchFn, calls } = registry('0.10.0');
    const result = await checkForUpdate({ currentVersion: '0.9.0', fetchFn, cachePath, now: 1000, env: {} });
    assert.deepEqual(result, { current: '0.9.0', latest: '0.10.0' });
    assert.deepEqual(calls, ['https://registry.npmjs.org/kebel-code/latest']);
    assert.deepEqual(JSON.parse(await readFile(cachePath, 'utf8')), { latest: '0.10.0', checkedAt: 1000 });
  });
});

test('the same or an older version on npm reports nothing', async () => {
  await withTempDir(async (cachePath) => {
    for (const latest of ['0.9.0', '0.8.0']) {
      const { fetchFn } = registry(latest);
      assert.equal(await checkForUpdate({ currentVersion: '0.9.0', fetchFn, cachePath, now: 1000, env: {} }), null);
    }
  });
});

test('npm is asked at most every 6 hours: a fresh cache answers without the network', async () => {
  await withTempDir(async (cachePath) => {
    await writeFile(cachePath, JSON.stringify({ latest: '0.10.0', checkedAt: 0 }));
    const { fetchFn, calls } = registry('0.11.0');
    const fresh = await checkForUpdate({ currentVersion: '0.9.0', fetchFn, cachePath, now: 5 * HOUR, env: {} });
    assert.equal(fresh.latest, '0.10.0');
    assert.equal(calls.length, 0);
    const stale = await checkForUpdate({ currentVersion: '0.9.0', fetchFn, cachePath, now: 7 * HOUR, env: {} });
    assert.equal(stale.latest, '0.11.0');
    assert.equal(calls.length, 1);
  });
});

test('without network the check never blocks: it reports nothing', async () => {
  await withTempDir(async (cachePath) => {
    const fetchFn = async () => {
      throw new Error('getaddrinfo ENOTFOUND registry.npmjs.org');
    };
    assert.equal(await checkForUpdate({ currentVersion: '0.9.0', fetchFn, cachePath, now: 1000, env: {} }), null);
  });
});

test('KEBEL_NO_UPDATE_CHECK=1 turns the check off', async () => {
  await withTempDir(async (cachePath) => {
    const { fetchFn, calls } = registry('0.10.0');
    const env = { KEBEL_NO_UPDATE_CHECK: '1' };
    assert.equal(await checkForUpdate({ currentVersion: '0.9.0', fetchFn, cachePath, now: 1000, env }), null);
    assert.equal(calls.length, 0);
  });
});

test('the notice tells the user how to update and the AI to ask before updating', () => {
  const notice = formatUpdateNotice({ current: '0.9.0', latest: '0.10.0' });
  assert.match(notice, /Hay una versión nueva de Kebel: 0\.9\.0 → 0\.10\.0/);
  assert.match(notice, /antes de empezar a trabajar/);
  assert.match(notice, /npm install -g kebel-code@latest/);
  assert.match(notice, /CHANGELOG\.md/);
  assert.match(notice, /Si eres una IA: díselo a tu usuario y pregúntale antes de actualizar/);
});

test('notifyUpdate writes the notice only when there is a newer version', async () => {
  const written = [];
  const write = (text) => written.push(text);
  await notifyUpdate({ currentVersion: '0.9.0', write, check: async () => ({ current: '0.9.0', latest: '0.10.0' }) });
  await notifyUpdate({ currentVersion: '0.9.0', write, check: async () => null });
  assert.equal(written.length, 1);
  assert.match(written[0], /0\.10\.0/);
});
