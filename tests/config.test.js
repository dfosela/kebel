import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectProviders, assignRoles } from '../src/config.js';

test('detectProviders returns only providers that are both installed and logged in', async () => {
  const checkProvider = async ({ provider }) => ({ provider, ok: ['claude', 'codex'].includes(provider) });
  const result = await detectProviders({ run: async () => {}, runCapture: async () => {}, checkProvider });
  assert.deepEqual(result, ['claude', 'codex']);
});

test('detectProviders proposes agy before gemini, which fails on personal Google accounts', async () => {
  const checkProvider = async ({ provider }) => ({ provider, ok: true });
  const result = await detectProviders({ run: async () => {}, runCapture: async () => {}, checkProvider });
  assert.deepEqual(result, ['claude', 'codex', 'agy', 'gemini']);
});

test('detectProviders delegates each probe to the real checkProvider by default', async () => {
  const run = async (cmd) => {
    if (cmd === 'claude') return;
    throw new Error('not found');
  };
  const runCapture = async () => ({ stdout: 'pong', stderr: '' });
  const result = await detectProviders({ run, runCapture });
  assert.deepEqual(result, ['claude']);
});

test('assignRoles picks 3 distinct providers for obrera/portera/soldado when available', () => {
  const roles = assignRoles(['claude', 'agy', 'codex', 'gemini']);
  assert.equal(roles.obrera, 'claude');
  assert.equal(roles.portera, 'agy');
  assert.equal(roles.soldado, 'codex');
  assert.deepEqual(roles.warnings, []);
});

test('assignRoles leaves soldado null with a warning when fewer than 3 providers are available', () => {
  const roles = assignRoles(['claude', 'agy']);
  assert.equal(roles.obrera, 'claude');
  assert.equal(roles.portera, 'agy');
  assert.equal(roles.soldado, null);
  assert.match(roles.warnings.join(' '), /hormiga soldado/i);
});

test('assignRoles reports everything missing when no providers are available', () => {
  const roles = assignRoles([]);
  assert.equal(roles.obrera, null);
  assert.equal(roles.portera, null);
  assert.equal(roles.soldado, null);
  assert.equal(roles.warnings.length, 3);
});
