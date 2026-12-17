import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  buildScaffoldContent,
  writeScaffoldFiles,
  addMissingRules,
  SCAFFOLD_FILENAMES,
  TASKS_RULES_MARKER,
  REPORT_RULES_MARKER,
} from '../src/scaffold.js';

async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'kebel-scaffold-'));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('buildScaffoldContent mentions each configured role and the key kb commands', () => {
  const content = buildScaffoldContent({ roles: { obrera: 'claude', portera: 'agy', soldado: null } });
  assert.match(content, /obrera: claude/);
  assert.match(content, /portera: agy/);
  assert.match(content, /soldado: — sin asignar/);
  assert.match(content, /kb review --staged/);
  assert.match(content, /kb doctor/);
});

// Regression coverage for a real audit finding (2026-11-02): the scaffold
// linked to the wrong repo (manufosela/kebel) and suggested running a
// `kb-tdd-check` command that doesn't exist — the TDD check runs
// automatically via the git pre-commit hook, not as a `kb` subcommand.
test('buildScaffoldContent links to the real repo and does not suggest a nonexistent kb-tdd-check command', () => {
  const content = buildScaffoldContent({ roles: { obrera: 'claude', portera: null, soldado: null } });
  assert.match(content, /https:\/\/github\.com\/dfosela\/kebel/);
  assert.doesNotMatch(content, /`kb-tdd-check`/);
});

test('writeScaffoldFiles creates AGENTS.md and CLAUDE.md when neither exists', async () => {
  await withTempDir(async (cwd) => {
    const results = await writeScaffoldFiles({ roles: { obrera: 'claude', portera: null, soldado: null }, cwd });

    assert.deepEqual(results, SCAFFOLD_FILENAMES.map((filename) => ({ filename, written: true, rulesAdded: false })));
    for (const filename of SCAFFOLD_FILENAMES) {
      const content = await readFile(path.join(cwd, filename), 'utf8');
      assert.match(content, /obrera: claude/);
    }
  });
});

test('the scaffold tells the AI how to work with TASKS.md', () => {
  const content = buildScaffoldContent({ roles: { obrera: 'claude', portera: null, soldado: null } });
  assert.match(content, /divide/i);
  assert.match(content, /kb card add/);
  assert.match(content, /orden de "Pendiente"/);
  assert.match(content, /Antes de empezar cada tarea, ejecuta `kb card sync`/);
  assert.match(content, /pregunta a tu usuario/i);
  assert.match(content, /te pide algo nuevo en el chat/);
});

test('the scaffold asks the AI to offer kb report when kebel fails, publishing only with a yes', () => {
  const content = buildScaffoldContent({ roles: { obrera: 'claude', portera: null, soldado: null } });
  assert.match(content, /Si un comando `kb` falla/);
  assert.match(content, /kb report "<qué pasó>"/);
  assert.match(content, /--publish` solo si tu usuario dice que sí/);
});

// Issue #95: projects that updated Kebel kept the old rules, because only kb init added them.
test('addMissingRules appends the missing rule blocks to existing files only, once', async () => {
  await withTempDir(async (cwd) => {
    await writeFile(path.join(cwd, 'CLAUDE.md'), `mío\n${TASKS_RULES_MARKER}\n`, 'utf8');

    assert.deepEqual(await addMissingRules({ cwd }), ['CLAUDE.md']);
    assert.deepEqual(await addMissingRules({ cwd }), []);

    const content = await readFile(path.join(cwd, 'CLAUDE.md'), 'utf8');
    assert.match(content, /^mío\n/);
    assert.equal(content.split(TASKS_RULES_MARKER).length, 2);
    assert.equal(content.split(REPORT_RULES_MARKER).length, 2);
    await assert.rejects(readFile(path.join(cwd, 'AGENTS.md'), 'utf8'), { code: 'ENOENT' });
  });
});

// The user saw "tests running in the background" and then nothing: no idea whether it hung or failed.
test('the scaffold tells the AI to announce, time-box and always report long background tasks', async () => {
  const content = buildScaffoldContent({ roles: { obrera: 'claude', portera: null, soldado: null } });
  assert.match(content, /<!-- kebel:long-tasks -->/);
  assert.match(content, /qué lanzas y cuánto tardará como mucho/);
  assert.match(content, /límite de tiempo/);
  assert.match(content, /Avisa siempre al terminar, también si falla o se pasa del tiempo/);
  assert.match(content, /"¿cómo va\?"/);
  await withTempDir(async (cwd) => {
    await writeFile(path.join(cwd, 'CLAUDE.md'), `mío\n${TASKS_RULES_MARKER}\n${REPORT_RULES_MARKER}\n`, 'utf8');
    await addMissingRules({ cwd });
    assert.match(await readFile(path.join(cwd, 'CLAUDE.md'), 'utf8'), /<!-- kebel:long-tasks -->/);
  });
});

// Issue #94: branch-first was only discovered when the commit failed.
test('the scaffold tells the AI to work on a branch, never on the base branch', () => {
  const content = buildScaffoldContent({ roles: { obrera: 'claude', portera: null, soldado: null } });
  assert.match(content, /<!-- kebel:branch -->/);
  assert.match(content, /git checkout -b/);
  assert.match(content, /Antes de tocar código, crea una rama/);
});

test('writeScaffoldFiles keeps an existing file and adds the TASKS.md rules to it only once', async () => {
  await withTempDir(async (cwd) => {
    await writeFile(path.join(cwd, 'AGENTS.md'), 'contenido ya existente\n', 'utf8');
    const roles = { obrera: 'claude', portera: null, soldado: null };

    const results = await writeScaffoldFiles({ roles, cwd });
    await writeScaffoldFiles({ roles, cwd });

    assert.deepEqual(results, [
      { filename: 'AGENTS.md', written: false, rulesAdded: true },
      { filename: 'CLAUDE.md', written: true, rulesAdded: false },
    ]);
    const content = await readFile(path.join(cwd, 'AGENTS.md'), 'utf8');
    assert.match(content, /^contenido ya existente\n/);
    assert.equal(content.split(TASKS_RULES_MARKER).length, 2, 'the rules are added exactly once');
    assert.equal(content.split(REPORT_RULES_MARKER).length, 2, 'the report rule is added exactly once');
    assert.doesNotMatch(content, /obrera: claude/);
  });
});
