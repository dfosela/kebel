import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROLES, ROLE_LABELS, normalizeRoles, unknownRoleNames } from '../src/roles.js';

test('the roles are ant castes: obrera builds, portera guards the entrance, soldado settles conflicts', () => {
  assert.deepEqual(ROLES, ['obrera', 'portera', 'soldado']);
  assert.deepEqual(ROLE_LABELS, { obrera: 'hormiga obrera', portera: 'hormiga portera', soldado: 'hormiga soldado' });
});

test('unknownRoleNames accepts the ant names and the old ones, and returns only the rest', () => {
  assert.deepEqual(unknownRoleNames({ coder: 'claude', portera: 'codex', soldad: 'agy', toString: 'x' }), [
    'soldad',
    'toString',
  ]);
  assert.deepEqual(unknownRoleNames(undefined), []);
});

test('normalizeRoles converts the old coder/reviewer/solomon names to the ant names', () => {
  assert.deepEqual(normalizeRoles({ coder: 'claude', reviewer: 'codex', solomon: null }), {
    obrera: 'claude',
    portera: 'codex',
    soldado: null,
  });
  assert.deepEqual(normalizeRoles({ obrera: 'claude', portera: 'agy' }), { obrera: 'claude', portera: 'agy' });
});

test('normalizeRoles keeps the new name when a config has both, and rejects unknown roles', () => {
  assert.deepEqual(normalizeRoles({ reviewer: 'codex', portera: 'agy' }), { portera: 'agy' });
  assert.throws(() => normalizeRoles({ jefe: 'claude' }), /Rol desconocido: "jefe"\. Los roles válidos son: obrera, portera, soldado\./);
});
