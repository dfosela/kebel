import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOnboardingMessage } from '../src/onboarding.js';

test('buildOnboardingMessage explains each role and how work is tracked', () => {
  const message = buildOnboardingMessage({ roles: { obrera: 'claude', portera: 'agy', soldado: 'codex' } });

  assert.match(message, /hormiga obrera \(claude\)/);
  assert.match(message, /hormiga portera \(agy\)/);
  assert.match(message, /hormiga soldado \(codex\)/);
  assert.match(message, /"kb soldado"/);
  assert.doesNotMatch(message, /solomon/);
  assert.match(message, /kb review --staged/);
  assert.match(message, /kb card/);
  assert.match(message, /TASKS\.md/);
  assert.match(message, /Cola del usuario/);
  assert.match(message, /kb adr/);
  assert.match(message, /kb doctor/);
});

test('buildOnboardingMessage marks unassigned roles clearly instead of printing null/undefined', () => {
  const message = buildOnboardingMessage({ roles: { obrera: 'claude', portera: null, soldado: null } });

  assert.doesNotMatch(message, /null/);
  assert.doesNotMatch(message, /undefined/);
  assert.match(message, /hormiga portera \(— sin asignar\)/);
});
