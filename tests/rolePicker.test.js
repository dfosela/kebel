import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseRoles, parseRolesArg } from '../src/rolePicker.js';

const answers = (list) => {
  const asked = [];
  const ask = async (text) => {
    asked.push(text);
    return list.shift() ?? '';
  };
  return { ask, asked };
};

test('without an interactive terminal it keeps the ordered proposal and asks nothing', async () => {
  const roles = await chooseRoles({
    available: ['claude', 'codex', 'agy'],
    log: () => {},
    isInteractive: false,
    ask: async () => { throw new Error('must not ask'); },
  });
  assert.deepEqual([roles.obrera, roles.portera, roles.soldado], ['claude', 'codex', 'agy']);
});

test('without an interactive terminal it tells an AI assistant to ask its user, with the command to run', async () => {
  const logs = [];
  await chooseRoles({ available: ['claude', 'codex', 'agy'], log: (m) => logs.push(m), isInteractive: false });
  const text = logs.join('\n');
  assert.match(text, /Si eres un asistente de IA/);
  assert.match(text, /pregunta a tu usuario/i);
  assert.match(text, /obrera=claude, portera=codex, soldado=agy/);
  assert.match(text, /kb init --reconfigure --roles obrera=<ia>,portera=<ia>,soldado=<ia>/);
});

test('requested roles are applied as given, without asking', async () => {
  const logs = [];
  const roles = await chooseRoles({
    available: ['claude', 'codex', 'agy'],
    log: (m) => logs.push(m),
    isInteractive: false,
    requested: { obrera: 'codex', portera: 'agy', soldado: 'claude' },
    ask: async () => { throw new Error('must not ask'); },
  });
  assert.deepEqual([roles.obrera, roles.portera, roles.soldado], ['codex', 'agy', 'claude']);
  assert.doesNotMatch(logs.join('\n'), /asistente de IA/);
});

test('requested roles fill any role left out from the remaining AIs, in order', async () => {
  const roles = await chooseRoles({
    available: ['claude', 'codex', 'agy'],
    log: () => {},
    isInteractive: false,
    requested: { portera: 'claude' },
  });
  assert.deepEqual([roles.obrera, roles.portera, roles.soldado], ['codex', 'claude', 'agy']);
});

test('a requested AI that is not available fails loudly', async () => {
  await assert.rejects(
    chooseRoles({ available: ['claude', 'codex'], log: () => {}, isInteractive: false, requested: { obrera: 'gemini' } }),
    /"gemini" no está disponible.*claude, codex/,
  );
});

test('the same AI requested for two roles fails loudly', async () => {
  await assert.rejects(
    chooseRoles({
      available: ['claude', 'codex'],
      log: () => {},
      isInteractive: false,
      requested: { obrera: 'claude', portera: 'claude' },
    }),
    /"claude" no puede tener dos roles/,
  );
});

test('parseRolesArg reads obrera=x,portera=y,soldado=z', () => {
  assert.deepEqual(parseRolesArg('obrera=claude,portera=codex,soldado=agy'), {
    obrera: 'claude',
    portera: 'codex',
    soldado: 'agy',
  });
  assert.deepEqual(parseRolesArg(' portera = Codex '), { portera: 'codex' });
});

test('parseRolesArg still accepts the old coder/reviewer/solomon names', () => {
  assert.deepEqual(parseRolesArg('coder=claude,reviewer=codex,solomon=agy'), {
    obrera: 'claude',
    portera: 'codex',
    soldado: 'agy',
  });
});

test('parseRolesArg rejects an unknown role or a malformed pair', () => {
  assert.throws(() => parseRolesArg('boss=claude'), /rol desconocido "boss"/);
  assert.throws(() => parseRolesArg('obrera'), /formato.*rol=ia/);
});

test('Enter on every role accepts the proposal', async () => {
  const { ask, asked } = answers(['', '', '']);
  const roles = await chooseRoles({ available: ['claude', 'codex', 'agy'], log: () => {}, isInteractive: true, ask });
  assert.deepEqual([roles.obrera, roles.portera, roles.soldado], ['claude', 'codex', 'agy']);
  assert.equal(asked.length, 3);
  assert.match(asked[0], /¿claude como obrera\? \(Enter = sí, o escribe otra: codex, agy\)/);
});

test('picking another AI for a role moves the rest of the proposal along', async () => {
  const { ask, asked } = answers(['', 'agy', '']);
  const roles = await chooseRoles({ available: ['claude', 'codex', 'agy'], log: () => {}, isInteractive: true, ask });
  assert.deepEqual([roles.obrera, roles.portera, roles.soldado], ['claude', 'agy', 'codex']);
  assert.match(asked[2], /¿codex como soldado\? \(Enter = sí\)/);
});

test('an answer that is not an available AI is reported and the proposal stays', async () => {
  const logs = [];
  const { ask } = answers(['gemini', '', '']);
  const roles = await chooseRoles({ available: ['claude', 'codex'], log: (m) => logs.push(m), isInteractive: true, ask });
  assert.deepEqual([roles.obrera, roles.portera, roles.soldado], ['claude', 'codex', null]);
  assert.match(logs.join('\n'), /"gemini" no está disponible para obrera/);
});

test('with a single AI there is nothing to choose', async () => {
  const roles = await chooseRoles({
    available: ['claude'],
    log: () => {},
    isInteractive: true,
    ask: async () => { throw new Error('must not ask'); },
  });
  assert.equal(roles.obrera, 'claude');
  assert.equal(roles.portera, null);
});
