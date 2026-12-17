import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runCli } from '../src/cli.js';

const binPath = fileURLToPath(new URL('../bin/kb.js', import.meta.url));
const pkgPath = fileURLToPath(new URL('../package.json', import.meta.url));
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));

test('kb --version prints the package version and exits 0', () => {
  const result = spawnSync(process.execPath, [binPath, '--version'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), pkg.version);
});

// On Windows, process.exit() while the npm update check's connection was closing
// crashed Node ("Assertion failed ... async.c", exit 127): kb must let Node end by itself.
test('kb ends cleanly after a real npm update check', () => {
  const home = mkdtempSync(path.join(tmpdir(), 'kebel-home-'));
  try {
    const env = { ...process.env, USERPROFILE: home, HOME: home };
    delete env.KEBEL_NO_UPDATE_CHECK;
    const result = spawnSync(process.execPath, [binPath, 'recordar', 'quizas'], { encoding: 'utf8', env, timeout: 30_000 });
    assert.doesNotMatch(result.stderr, /Assertion failed/);
    assert.equal(result.status, 1);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('kb --help prints usage and exits 0', () => {
  const result = spawnSync(process.execPath, [binPath, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage: kb/);
});

test('kb checks for a newer Kebel before every command, but not for the internal gate', async () => {
  const checked = [];
  const deps = {
    version: '0.9.0',
    stdout: { write: () => {} },
    notifyUpdate: async ({ currentVersion }) => checked.push(currentVersion),
    runDoctor: async () => ({ git: { ok: true }, config: { ok: true }, providers: [], squeezr: { ok: true } }),
    checkGitGate: async () => ({ ok: true }),
    checkTddGate: async () => ({ ok: true }),
  };
  await runCli(['doctor'], deps);
  assert.deepEqual(checked, ['0.9.0']);
  await runCli(['git-gate-check'], deps);
  assert.deepEqual(checked, ['0.9.0']);
});

test('kb reminds about missing AIs before a command, but not in init, recordar or the internal gate', async () => {
  let reminded = 0;
  const deps = {
    version: '0.9.0',
    stdout: { write: () => {} },
    remindAis: async () => {
      reminded += 1;
    },
    runInit: async () => {},
    setAiReminder: async () => {},
    runDoctor: async () => ({ git: { ok: true }, config: { ok: true }, providers: [], squeezr: { ok: true } }),
    checkGitGate: async () => ({ ok: true }),
    checkTddGate: async () => ({ ok: true }),
  };
  await runCli(['doctor'], deps);
  assert.equal(reminded, 1);
  for (const argv of [['init'], ['recordar', 'off'], ['git-gate-check']]) await runCli(argv, deps);
  assert.equal(reminded, 1);
});

test('kb recordar off and on turn the AI reminder off and back on; anything else is an error', async () => {
  const calls = [];
  let written = '';
  const deps = {
    version: '0.9.0',
    stdout: { write: (text) => (written += text) },
    setAiReminder: async ({ enabled }) => calls.push(enabled),
  };
  assert.equal(await runCli(['recordar', 'off'], deps), 0);
  assert.match(written, /No volveré a recordarte/);
  assert.equal(await runCli(['recordar', 'on'], deps), 0);
  assert.equal(await runCli(['recordar', 'quizas'], deps), 1);
  assert.match(written, /Uso: kb recordar off \| on/);
  assert.deepEqual(calls, [false, true]);
});

test('kb stops with exit 1 before running a command when the user does not resolve an unknown role', async () => {
  const stdout = { write: () => {} };
  const runDoctor = async () => assert.fail('the command must not run');
  const ensureSqueezr = async () => assert.fail('setup must not run either');
  const resolveUnknownRoles = async () => false;
  assert.equal(await runCli(['doctor'], { version: '0.1.0', stdout, runDoctor, resolveUnknownRoles }), 1);
  assert.equal(await runCli(['setup'], { version: '0.1.0', stdout, ensureSqueezr, resolveUnknownRoles }), 1);
});

test('kb init still runs with an unknown role, because reconfiguring is how the user repairs it', async () => {
  const stdout = { write: () => {} };
  const calls = [];
  const runInit = async () => calls.push('init');
  const code = await runCli(['init', '--reconfigure'], {
    version: '0.1.0',
    stdout,
    runInit,
    resolveUnknownRoles: async () => assert.fail('init must not be blocked by the role check'),
  });
  assert.equal(code, 0);
  assert.deepEqual(calls, ['init']);
});

test('kb setup delegates to the injected ensureSqueezr and prints its log lines', async () => {
  const calls = [];
  const fakeEnsureSqueezr = async ({ log }) => {
    calls.push('called');
    log('fake log line');
    return { installed: true, configured: true };
  };
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['setup'], { version: '0.1.0', stdout, ensureSqueezr: fakeEnsureSqueezr });

  assert.equal(code, 0);
  assert.deepEqual(calls, ['called']);
  assert.match(written, /fake log line/);
});

test('kb init --reconfigure passes reconfigure to runInit, plain kb init does not', async () => {
  const calls = [];
  const fakeRunInit = async (opts) => { calls.push(opts.reconfigure); };
  const stdout = { write: () => {} };
  await runCli(['init'], { version: '0.1.0', stdout, runInit: fakeRunInit });
  await runCli(['init', '--reconfigure'], { version: '0.1.0', stdout, runInit: fakeRunInit });
  assert.deepEqual(calls, [false, true]);
});

test('kb init --roles passes the parsed roles to runInit', async () => {
  let received;
  const fakeRunInit = async (opts) => { received = opts.requestedRoles; };
  const stdout = { write: () => {} };
  const code = await runCli(['init', '--reconfigure', '--roles', 'obrera=codex,portera=claude'], {
    version: '0.1.0',
    stdout,
    runInit: fakeRunInit,
  });
  assert.equal(code, 0);
  assert.deepEqual(received, { obrera: 'codex', portera: 'claude' });
});

test('kb init reports a bad --roles or an init failure as a clear error, exit 1', async () => {
  let written = '';
  const stdout = { write: (s) => { written += s; } };
  const badArg = await runCli(['init', '--roles', 'boss=claude'], { version: '0.1.0', stdout, runInit: async () => {} });
  assert.equal(badArg, 1);
  assert.match(written, /✗ .*rol desconocido "boss"/);

  written = '';
  const failing = async () => { throw new Error('"gemini" no está disponible'); };
  const initFails = await runCli(['init', '--roles', 'coder=gemini'], { version: '0.1.0', stdout, runInit: failing });
  assert.equal(initFails, 1);
  assert.match(written, /✗ "gemini" no está disponible/);
});

test('kb card add and kb card move take --before/--after to choose the position', async () => {
  let written = '';
  const stdout = { write: (s) => { written += s; } };
  const calls = [];
  const addCard = async (opts) => {
    calls.push(['add', opts]);
    return { id: opts.id, status: 'pending', title: opts.title };
  };
  const reorderCard = async (opts) => {
    calls.push(['reorder', opts]);
    return { id: opts.id, status: 'pending' };
  };

  assert.equal(await runCli(['card', 'add', 'Nueva', '--id', 'n', '--before', 'b'], { version: '0', stdout, addCard }), 0);
  assert.equal(await runCli(['card', 'move', 'n', '--after', 'c'], { version: '0', stdout, reorderCard }), 0);

  assert.deepEqual(calls, [
    ['add', { title: 'Nueva', id: 'n', before: 'b', after: undefined }],
    ['reorder', { id: 'n', before: undefined, after: 'c' }],
  ]);
  assert.match(written, /n movida después de c/);
});

test('kb card remove deletes one card', async () => {
  let written = '';
  const stdout = { write: (s) => { written += s; } };
  const removed = [];
  const removeCard = async ({ id }) => removed.push(id);

  assert.equal(await runCli(['card', 'remove', 'a'], { version: '0', stdout, removeCard }), 0);
  assert.deepEqual(removed, ['a']);
  assert.match(written, /a borrada/);
});

test('kb card reset asks first, and without a terminal needs --yes', async () => {
  let written = '';
  const stdout = { write: (s) => { written += s; } };
  let resets = 0;
  const resetCards = async () => { resets += 1; };
  const deps = (extra) => ({ version: '0', stdout, resetCards, ...extra });

  assert.equal(await runCli(['card', 'reset'], deps({ isInteractive: true, askHumanApproval: async () => false })), 1);
  assert.equal(await runCli(['card', 'reset'], deps({ isInteractive: false })), 1);
  assert.match(written, /--yes/);
  assert.equal(resets, 0);

  assert.equal(await runCli(['card', 'reset'], deps({ isInteractive: true, askHumanApproval: async () => true })), 0);
  assert.equal(await runCli(['card', 'reset', '--yes'], deps({ isInteractive: false })), 0);
  assert.equal(resets, 2);
});

test('kb card sync lists the tasks to review with what to do, or just confirms when there are none', async () => {
  let written = '';
  const stdout = { write: (s) => { written += s; } };
  const syncTasks = async () => ({
    cards: [{ id: 'a' }, { id: 'b' }],
    toReview: [{ id: 'quiero-notificaciones', title: 'quiero notificaciones' }],
  });
  const addMissingRules = async () => ['CLAUDE.md'];
  const code = await runCli(['card', 'sync'], { version: '0.1.0', stdout, syncTasks, addMissingRules });
  assert.equal(code, 0);
  assert.match(written, /Reglas nuevas de Kebel añadidas a CLAUDE\.md/);
  assert.match(written, /TASKS\.md sincronizado: 2 tareas/);
  assert.match(written, /`quiero-notificaciones` — quiero notificaciones/);
  assert.match(written, /divide las grandes/);
  assert.match(written, /pregunta a tu usuario/i);

  written = '';
  await runCli(['card', 'sync'], {
    version: '0.1.0',
    stdout,
    syncTasks: async () => ({ cards: [], toReview: [] }),
    addMissingRules: async () => [],
  });
  assert.match(written, /TASKS\.md sincronizado: 0 tareas/);
  assert.doesNotMatch(written, /Reglas nuevas/);
  assert.doesNotMatch(written, /Por revisar/);
});

test('kb report shows the report and a prefilled link, and publishes only with --publish', async () => {
  let written = '';
  const stdout = { write: (s) => { written += s; } };
  const published = [];
  const publishReport = async (report) => { published.push(report); return 'https://github.com/dfosela/kebel/issues/9'; };

  const noText = await runCli(['report'], { version: '0.5.0', stdout, publishReport });
  assert.equal(noText, 1);
  assert.match(written, /kb report "<qué pasó>"/);

  written = '';
  const preview = await runCli(['report', 'init se cuelga', '--command', 'kb init', '--error', 'timeout'], {
    version: '0.5.0',
    stdout,
    publishReport,
  });
  assert.equal(preview, 0);
  assert.deepEqual(published, []);
  assert.match(written, /\*\*Comando:\*\* `kb init`/);
  assert.match(written, /https:\/\/github\.com\/dfosela\/kebel\/issues\/new\?/);
  assert.match(written, /--publish/);

  written = '';
  const sent = await runCli(['report', 'init se cuelga', '--publish'], { version: '0.5.0', stdout, publishReport });
  assert.equal(sent, 0);
  assert.equal(published[0].title, 'init se cuelga');
  assert.match(written, /issues\/9/);
});

test('kb report says plainly when publishing fails', async () => {
  let written = '';
  const stdout = { write: (s) => { written += s; } };
  const publishReport = async () => { throw new Error('gh: not logged in'); };
  const code = await runCli(['report', 'algo', '--publish'], { version: '0.5.0', stdout, publishReport });
  assert.equal(code, 1);
  assert.match(written, /✗ No se pudo publicar: gh: not logged in/);
  assert.match(written, /issues\/new\?/);
});

test('kb issues prints the open issues, and explains clearly when gh fails', async () => {
  let written = '';
  const stdout = { write: (s) => { written += s; } };
  const listOpenIssues = async () => [{ number: 3, title: 'algo falla', createdAt: '2026-12-02T10:00:00Z' }];
  assert.equal(await runCli(['issues'], { version: '0.5.0', stdout, listOpenIssues }), 0);
  assert.match(written, /Hay 1 issue abierta/);
  assert.match(written, /#3 algo falla/);

  written = '';
  const failing = async () => { throw new Error('gh: command not found'); };
  assert.equal(await runCli(['issues'], { version: '0.5.0', stdout, listOpenIssues: failing }), 1);
  assert.match(written, /✗ No se pudieron leer las issues: gh: command not found/);
  assert.match(written, /https:\/\/github\.com\/dfosela\/kebel\/issues/);
});

test('kb --help documents kb init --reconfigure', async () => {
  let written = '';
  const stdout = { write: (s) => { written += s; } };
  await runCli(['--help'], { version: '0.1.0', stdout });
  assert.match(written, /--reconfigure/);
  assert.match(written, /--roles obrera=<ai>,portera=<ai>,soldado=<ai>/);
});

test('kb init delegates to the injected runInit', async () => {
  const calls = [];
  const fakeRunInit = async ({ log }) => {
    calls.push('called');
    log('fake init log line');
    return { version: 1, roles: { obrera: 'claude', portera: null, soldado: null } };
  };
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['init'], { version: '0.1.0', stdout, runInit: fakeRunInit });

  assert.equal(code, 0);
  assert.deepEqual(calls, ['called']);
  assert.match(written, /fake init log line/);
});

test('kb review --staged delegates to the injected reviewStaged and exits 0 on approval', async () => {
  const fakeReviewStaged = async () => ({
    verdict: 'approved',
    reason: 'looks good',
    securityFinding: false,
  });
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['review', '--staged'], {
    version: '0.1.0',
    stdout,
    reviewStaged: fakeReviewStaged,
  });

  assert.equal(code, 0);
  assert.match(written, /approved/);
});

test('kb review --staged exits non-zero on rejection', async () => {
  const fakeReviewStaged = async () => ({
    verdict: 'rejected',
    reason: 'missing tests',
    securityFinding: false,
  });
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['review', '--staged'], {
    version: '0.1.0',
    stdout,
    reviewStaged: fakeReviewStaged,
  });

  assert.equal(code, 1);
  assert.match(written, /missing tests/);
});

test('kb review --staged exits non-zero and prints a clear message when reviewStaged throws', async () => {
  const fakeReviewStaged = async () => {
    throw new Error('No hay cambios staged para revisar.');
  };
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['review', '--staged'], {
    version: '0.1.0',
    stdout,
    reviewStaged: fakeReviewStaged,
  });

  assert.equal(code, 1);
  assert.match(written, /No hay cambios staged/);
});

test('kb soldado delegates to the injected runSolomon and exits 0 on approval', async () => {
  const fakeRunSolomon = async () => ({ verdict: 'approved', reason: 'false alarm', solomon: true });
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['soldado'], { version: '0.1.0', stdout, runSolomon: fakeRunSolomon });

  assert.equal(code, 0);
  assert.match(written, /Veredicto de la hormiga soldado: approved/);
  assert.doesNotMatch(written, /kb solomon/);
});

test('kb review --staged tells the review whether a person can be asked about a big change', async () => {
  let received;
  const reviewStaged = async (deps) => {
    received = deps;
    return { verdict: 'approved', reason: 'ok' };
  };
  await runCli(['review', '--staged'], { version: '0.1.0', stdout: { write: () => {} }, reviewStaged, isInteractive: true });
  assert.equal(received.isInteractive, true);
  assert.equal(typeof received.progress, 'function');
});

test('kb soldado tells the arbitration whether a person can be asked in the terminal', async () => {
  let received;
  const runSolomon = async (deps) => {
    received = deps;
    return { verdict: 'approved', reason: 'ok' };
  };
  await runCli(['soldado'], { version: '0.1.0', stdout: { write: () => {} }, runSolomon, isInteractive: true });
  assert.equal(received.isInteractive, true);
  assert.equal(typeof received.progress, 'function');
});

test('kb soldado --corrige passes the user correction to the arbitration, empty when the text is missing', async () => {
  const received = [];
  const runSolomon = async (deps) => {
    received.push(deps.correction);
    return { verdict: 'rejected', reason: 'r' };
  };
  const deps = { version: '0.1.0', stdout: { write: () => {} }, runSolomon };
  await runCli(['soldado', '--corrige', 'usa let'], deps);
  await runCli(['soldado', '--corrige'], deps);
  await runCli(['soldado'], deps);
  assert.deepEqual(received, ['usa let', '', undefined]);
});

test('kb solomon still arbitrates, but says the command is now kb soldado', async () => {
  const fakeRunSolomon = async () => ({ verdict: 'approved', reason: 'false alarm', solomon: true });
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['solomon'], { version: '0.1.0', stdout, runSolomon: fakeRunSolomon });

  assert.equal(code, 0);
  assert.match(written, /"kb solomon" ahora es "kb soldado"/);
  assert.match(written, /approved/);
});

test('kb --help lists soldado and not solomon', async () => {
  let written = '';
  const stdout = { write: (s) => { written += s; } };
  await runCli(['--help'], { version: '0.1.0', stdout });
  assert.match(written, /^ {2}soldado /m);
  assert.doesNotMatch(written, /^ {2}solomon /m);
});

test('kb soldado exits non-zero on a sustained rejection', async () => {
  const fakeRunSolomon = async () => ({ verdict: 'rejected', reason: 'rejection upheld' });
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['soldado'], { version: '0.1.0', stdout, runSolomon: fakeRunSolomon });

  assert.equal(code, 1);
  assert.match(written, /rejection upheld/);
});

test('kb soldado exits non-zero and prints a clear message when runSolomon throws (e.g. a security finding)', async () => {
  const fakeRunSolomon = async () => {
    throw new Error('Hallazgo de seguridad: no se puede arbitrar, ni con la hormiga soldado.');
  };
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['soldado'], { version: '0.1.0', stdout, runSolomon: fakeRunSolomon });

  assert.equal(code, 1);
  assert.match(written, /Hallazgo de seguridad/);
});

test('kb adr add delegates to the injected addAdr with the parsed title and flags', async () => {
  const calls = [];
  const fakeAddAdr = async (opts) => {
    calls.push(opts);
    return { filename: '0001-use-subprocess-clis.md' };
  };
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['adr', 'add', 'Use', 'subprocess', 'CLIs', '--context', 'why'], {
    version: '0.1.0',
    stdout,
    addAdr: fakeAddAdr,
  });

  assert.equal(code, 0);
  assert.deepEqual(calls, [{ title: 'Use subprocess CLIs', context: 'why', decision: '', consequences: '' }]);
  assert.match(written, /0001-use-subprocess-clis\.md/);
});

test('kb adr add exits non-zero with a clear message when no title is given', async () => {
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['adr', 'add'], { version: '0.1.0', stdout });

  assert.equal(code, 1);
  assert.match(written, /título/);
});

test('kb adr list prints every ADR from the injected listAdrs', async () => {
  const fakeListAdrs = async () => [{ filename: '0001-foo.md', title: 'Foo', status: 'proposed', date: '2026-08-18' }];
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['adr', 'list'], { version: '0.1.0', stdout, listAdrs: fakeListAdrs });

  assert.equal(code, 0);
  assert.match(written, /0001-foo\.md/);
  assert.match(written, /Foo/);
});

test('kb adr list prints a helpful message when there are no ADRs yet', async () => {
  const fakeListAdrs = async () => [];
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['adr', 'list'], { version: '0.1.0', stdout, listAdrs: fakeListAdrs });

  assert.equal(code, 0);
  assert.match(written, /No hay ADRs/);
});

// Regression coverage for a real audit finding (2026-11-02): adr add/list
// were the only mutating/reading handlers without a try/catch, so a thrown
// error (e.g. a filesystem failure) crashed the whole CLI process instead
// of being reported with a clean exit code, like solomon/card add/move do.
test('kb adr add reports the error and exits non-zero when addAdr throws', async () => {
  const fakeAddAdr = async () => {
    throw new Error('disco lleno');
  };
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['adr', 'add', 'Título'], { version: '0.1.0', stdout, addAdr: fakeAddAdr });

  assert.equal(code, 1);
  assert.match(written, /Error: disco lleno/);
});

test('kb adr list reports the error and exits non-zero when listAdrs throws', async () => {
  const fakeListAdrs = async () => {
    throw new Error('permiso denegado');
  };
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['adr', 'list'], { version: '0.1.0', stdout, listAdrs: fakeListAdrs });

  assert.equal(code, 1);
  assert.match(written, /Error: permiso denegado/);
});

test('kb card add delegates to the injected addCard with the parsed title and id', async () => {
  const calls = [];
  const fakeAddCard = async (opts) => {
    calls.push(opts);
    return { id: 'kb-doctor', status: 'pending', title: 'kb doctor' };
  };
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['card', 'add', 'kb', 'doctor', '--id', 'kb-doctor'], {
    version: '0.1.0',
    stdout,
    addCard: fakeAddCard,
  });

  assert.equal(code, 0);
  assert.deepEqual(calls, [{ title: 'kb doctor', id: 'kb-doctor', before: undefined, after: undefined }]);
  assert.match(written, /kb-doctor/);
});

test('kb card add exits non-zero with a clear message when no title is given', async () => {
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['card', 'add'], { version: '0.1.0', stdout });

  assert.equal(code, 1);
  assert.match(written, /título/);
});

test('kb card add exits non-zero and prints the error when addCard rejects (e.g. a duplicate id)', async () => {
  const fakeAddCard = async () => {
    throw new Error('Ya existe una card con id "kb-doctor".');
  };
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['card', 'add', 'kb', 'doctor', '--id', 'kb-doctor'], {
    version: '0.1.0',
    stdout,
    addCard: fakeAddCard,
  });

  assert.equal(code, 1);
  assert.match(written, /Ya existe/);
});

test('kb card list prints every card from the injected listCards', async () => {
  const fakeListCards = async () => [{ id: 'kb-doctor', status: 'pending', title: 'kb doctor' }];
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['card', 'list'], { version: '0.1.0', stdout, listCards: fakeListCards });

  assert.equal(code, 0);
  assert.match(written, /kb-doctor/);
  assert.match(written, /pending/);
});

test('kb card list prints a helpful message when there are no cards yet', async () => {
  const fakeListCards = async () => [];
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['card', 'list'], { version: '0.1.0', stdout, listCards: fakeListCards });

  assert.equal(code, 0);
  assert.match(written, /No hay cards/);
});

test('kb card move delegates to the injected moveCard with the given id and status', async () => {
  const calls = [];
  const fakeMoveCard = async (opts) => {
    calls.push(opts);
    return { id: 'kb-doctor', status: 'running' };
  };
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['card', 'move', 'kb-doctor', 'running'], {
    version: '0.1.0',
    stdout,
    moveCard: fakeMoveCard,
  });

  assert.equal(code, 0);
  assert.deepEqual(calls, [{ id: 'kb-doctor', status: 'running' }]);
  assert.match(written, /running/);
});

test('kb card move <id> done refuses while the work is not committed, and leaves the card as it was', async () => {
  const moved = [];
  let written = '';
  const code = await runCli(['card', 'move', 'kb-doctor', 'done'], {
    version: '0.1.0',
    stdout: { write: (s) => { written += s; } },
    moveCard: async (opts) => moved.push(opts),
    assertWorkCommitted: async () => {
      throw new Error('La tarea no se puede cerrar: hay cambios sin commit.\n  - src/app.js');
    },
  });

  assert.equal(code, 1);
  assert.deepEqual(moved, []);
  assert.match(written, /sin commit/);
  assert.match(written, /src\/app\.js/);
});

test('kb card move only checks for uncommitted work when the card is closed as done', async () => {
  let checks = 0;
  const moveTo = (status) =>
    runCli(['card', 'move', 'kb-doctor', status], {
      version: '0.1.0',
      stdout: { write: () => {} },
      moveCard: async () => ({ id: 'kb-doctor', status }),
      assertWorkCommitted: async () => {
        checks += 1;
      },
    });

  assert.equal(await moveTo('running'), 0);
  assert.equal(checks, 0);
  assert.equal(await moveTo('done'), 0);
  assert.equal(checks, 1);
});

test('kb card move exits non-zero with a clear message when id or status is missing', async () => {
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['card', 'move', 'kb-doctor'], { version: '0.1.0', stdout });

  assert.equal(code, 1);
  assert.match(written, /uso/i);
});

test('kb card move exits non-zero and prints the error when moveCard rejects (e.g. an unknown status)', async () => {
  const fakeMoveCard = async () => {
    throw new Error('Estado desconocido "bogus".');
  };
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['card', 'move', 'kb-doctor', 'bogus'], {
    version: '0.1.0',
    stdout,
    moveCard: fakeMoveCard,
  });

  assert.equal(code, 1);
  assert.match(written, /Estado desconocido/);
});

test('kb doctor prints the formatted report and exits 0 when everything is healthy', async () => {
  const fakeRunDoctor = async () => ({
    git: { ok: true },
    config: { ok: true },
    providers: [{ role: 'coder', provider: 'claude', ok: true }],
    squeezr: { ok: true },
  });
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['doctor'], { version: '0.1.0', stdout, runDoctor: fakeRunDoctor });

  assert.equal(code, 0);
  assert.match(written, /git disponible/);
  assert.match(written, /coder/);
});

test('kb doctor exits non-zero when a provider check fails', async () => {
  const fakeRunDoctor = async () => ({
    git: { ok: true },
    config: { ok: true },
    providers: [{ role: 'reviewer', provider: 'agy', ok: false, reason: 'no parece estar logado' }],
    squeezr: { ok: true },
  });
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['doctor'], { version: '0.1.0', stdout, runDoctor: fakeRunDoctor });

  assert.equal(code, 1);
  assert.match(written, /no parece estar logado/);
});

test('kb git-gate-check exits 0 and confirms when the injected checkGitGate approves', async () => {
  const fakeCheckGitGate = async () => ({ ok: true });
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['git-gate-check'], { version: '0.1.0', stdout, checkGitGate: fakeCheckGitGate });

  assert.equal(code, 0);
  assert.match(written, /Gate de git/);
});

test('kb git-gate-check exits non-zero and prints the reason when the gate rejects', async () => {
  const fakeCheckGitGate = async () => ({ ok: false, reason: 'No hay veredicto de revisión.' });
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['git-gate-check'], { version: '0.1.0', stdout, checkGitGate: fakeCheckGitGate });

  assert.equal(code, 1);
  assert.match(written, /No hay veredicto de revisión/);
});

test('kb git-gate-check also runs the injected checkTddGate and blocks on a TDD-first violation', async () => {
  const fakeCheckGitGate = async () => ({ ok: true });
  const fakeCheckTddGate = async () => ({ ok: false, reason: 'TDD-first: hay código sin test correspondiente.' });
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['git-gate-check'], {
    version: '0.1.0',
    stdout,
    checkGitGate: fakeCheckGitGate,
    checkTddGate: fakeCheckTddGate,
  });

  assert.equal(code, 1);
  assert.match(written, /TDD-first/);
});

test('kb git-gate-check does not run checkTddGate when checkGitGate already rejects', async () => {
  const fakeCheckGitGate = async () => ({ ok: false, reason: 'No hay veredicto de revisión.' });
  const tddCalls = [];
  const fakeCheckTddGate = async () => {
    tddCalls.push('called');
    return { ok: true };
  };
  let written = '';
  const stdout = { write: (s) => { written += s; } };

  const code = await runCli(['git-gate-check'], {
    version: '0.1.0',
    stdout,
    checkGitGate: fakeCheckGitGate,
    checkTddGate: fakeCheckTddGate,
  });

  assert.equal(code, 1);
  assert.deepEqual(tddCalls, []);
});
