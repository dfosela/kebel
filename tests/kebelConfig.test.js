import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { configPath, loadConfig, saveConfig, resolveUnknownRoles } from '../src/kebelConfig.js';

async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'kebel-config-'));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('configPath points at .kebel/kebel.config.json under the given cwd', () => {
  assert.equal(configPath('/repo'), path.join('/repo', '.kebel', 'kebel.config.json'));
});

test('loadConfig returns null when no config file exists yet', async () => {
  await withTempDir(async (cwd) => {
    assert.equal(await loadConfig(cwd), null);
  });
});

test('loadConfig rethrows when the config file is not valid JSON (no silent fallback)', async () => {
  await withTempDir(async (cwd) => {
    await mkdir(path.join(cwd, '.kebel'), { recursive: true });
    await writeFile(path.join(cwd, '.kebel', 'kebel.config.json'), '{ not valid json', 'utf8');
    await assert.rejects(() => loadConfig(cwd), SyntaxError);
  });
});

// Projects set up before the ant names keep working: their roles are read converted.
test('loadConfig reads an old coder/reviewer/solomon config with the ant role names', async () => {
  await withTempDir(async (cwd) => {
    await saveConfig({ version: 1, roles: { coder: 'claude', reviewer: 'agy', solomon: 'codex' } }, cwd);
    assert.deepEqual((await loadConfig(cwd)).roles, { obrera: 'claude', portera: 'agy', soldado: 'codex' });
  });
});

test('saveConfig always writes the ant role names, even when given the old ones', async () => {
  await withTempDir(async (cwd) => {
    await saveConfig({ version: 1, roles: { coder: 'claude', reviewer: 'agy' } }, cwd);
    const raw = JSON.parse(await readFile(configPath(cwd), 'utf8'));
    assert.deepEqual(raw.roles, { obrera: 'claude', portera: 'agy' });
  });
});

test('saveConfig creates .kebel/ and writes formatted JSON that loadConfig reads back identically', async () => {
  await withTempDir(async (cwd) => {
    const config = { version: 1, roles: { obrera: 'claude', portera: 'agy', soldado: null }, baseBranch: 'main' };

    await saveConfig(config, cwd);

    const raw = await readFile(configPath(cwd), 'utf8');
    assert.equal(raw, `${JSON.stringify(config, null, 2)}\n`);
    assert.deepEqual(await loadConfig(cwd), config);
  });
});

const writeRawConfig = async (cwd, config) => {
  await mkdir(path.join(cwd, '.kebel'), { recursive: true });
  await writeFile(configPath(cwd), JSON.stringify(config), 'utf8');
};
const UNKNOWN_ROLE_CONFIG = { version: 1, roles: { coder: 'claude', soldad: 'agy' } };

test('resolveUnknownRoles lets the command run when every role is known', async () => {
  await withTempDir(async (cwd) => {
    await writeRawConfig(cwd, { version: 1, roles: { coder: 'claude', portera: 'codex' } });
    const asked = [];
    const ask = async ({ promptText }) => asked.push(promptText);
    assert.equal(await resolveUnknownRoles({ cwd, isInteractive: true, askHumanApproval: ask, log: () => {} }), true);
    assert.deepEqual(asked, []);
  });
});

test('resolveUnknownRoles names the unknown role, the file and the valid roles, then asks the user', async () => {
  await withTempDir(async (cwd) => {
    await writeRawConfig(cwd, UNKNOWN_ROLE_CONFIG);
    const lines = [];
    const ask = async () => false;
    const goOn = await resolveUnknownRoles({ cwd, isInteractive: true, askHumanApproval: ask, log: (l) => lines.push(l) });
    const output = lines.join('\n');
    assert.equal(goOn, false);
    assert.match(output, /"soldad"/);
    assert.match(output, /kebel\.config\.json/);
    assert.match(output, /obrera, portera, soldado/);
    assert.deepEqual(JSON.parse(await readFile(configPath(cwd), 'utf8')), UNKNOWN_ROLE_CONFIG);
  });
});

test('resolveUnknownRoles drops the unknown role from the config when the user chooses to go on', async () => {
  await withTempDir(async (cwd) => {
    await writeRawConfig(cwd, UNKNOWN_ROLE_CONFIG);
    const ask = async () => true;
    assert.equal(await resolveUnknownRoles({ cwd, isInteractive: true, askHumanApproval: ask, log: () => {} }), true);
    assert.deepEqual((await loadConfig(cwd)).roles, { obrera: 'claude' });
  });
});

test('resolveUnknownRoles reports a config that is not an object, or whose roles are not one', async () => {
  await withTempDir(async (cwd) => {
    const deps = { cwd, isInteractive: true, askHumanApproval: async () => true, log: () => {} };
    for (const config of [null, [], { roles: ['obrera'] }, { roles: 'claude' }]) {
      await writeRawConfig(cwd, config);
      await assert.rejects(() => resolveUnknownRoles(deps), /kebel\.config\.json.*(no es un objeto|"roles" debe ser un objeto)/);
    }
  });
});

test('loadConfig gives the same clear error for a malformed config, so init cannot misread one', async () => {
  await withTempDir(async (cwd) => {
    for (const config of [null, { roles: 'claude' }]) {
      await writeRawConfig(cwd, config);
      await assert.rejects(() => loadConfig(cwd), /kebel\.config\.json.*(no es un objeto|"roles" debe ser un objeto)/);
    }
  });
});

test('resolveUnknownRoles stops without asking when nobody can answer', async () => {
  await withTempDir(async (cwd) => {
    await writeRawConfig(cwd, UNKNOWN_ROLE_CONFIG);
    const ask = async () => assert.fail('must not ask without a terminal');
    const lines = [];
    const goOn = await resolveUnknownRoles({ cwd, isInteractive: false, askHumanApproval: ask, log: (l) => lines.push(l) });
    assert.equal(goOn, false);
    assert.match(lines.join('\n'), /"soldad"/);
  });
});

test('saveConfig overwrites a previously saved config', async () => {
  await withTempDir(async (cwd) => {
    await saveConfig({ version: 1, roles: { obrera: 'claude' } }, cwd);
    await saveConfig({ version: 1, roles: { obrera: 'codex' } }, cwd);

    assert.deepEqual(await loadConfig(cwd), { version: 1, roles: { obrera: 'codex' } });
  });
});
