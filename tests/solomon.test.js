import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runSolomon } from '../src/solomon.js';
import { hashDiff } from '../src/diff.js';
import { saveVerdict } from '../src/verdictStore.js';
import { saveConfig } from '../src/kebelConfig.js';

async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'kebel-solomon-'));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const DIFF = 'diff --git a/x b/x\n+hello\n';

test('runSolomon calls the configured solomon provider, parses its verdict and persists it', async () => {
  await withTempDir(async (cwd) => {
    await saveVerdict({ verdict: 'rejected', reason: 'missing tests', securityFinding: false, diffHash: hashDiff(DIFF) }, cwd);

    const runCapture = async (cmd, args) => {
      if (cmd === 'git') return { stdout: DIFF, stderr: '' };
      assert.equal(cmd, 'codex');
      assert.deepEqual(args[0], 'exec');
      return { stdout: '{"verdict": "approved", "reason": "tests exist, false alarm", "security_finding": false}', stderr: '' };
    };

    const record = await runSolomon({ runCapture, solomon: 'codex', cwd, log: () => {} });

    assert.equal(record.verdict, 'approved');
    assert.equal(record.reviewer, 'codex');
    assert.equal(record.solomon, true);
    assert.equal(record.diffHash, hashDiff(DIFF));

    const saved = JSON.parse(await readFile(path.join(cwd, '.kebel', 'verdict.json'), 'utf8'));
    assert.equal(saved.verdict, 'approved');
    assert.equal(saved.solomon, true);
  });
});

test('the wait for the soldado goes through the progress line, named after the AI', async () => {
  await withTempDir(async (cwd) => {
    await saveVerdict({ verdict: 'rejected', reason: 'r', securityFinding: false, diffHash: hashDiff(DIFF) }, cwd);
    const runCapture = async (cmd) =>
      cmd === 'git' ? { stdout: DIFF, stderr: '' } : { stdout: '{"verdict": "approved", "reason": "ok", "security_finding": false}', stderr: '' };
    const labels = [];
    const progress = async (label, task) => {
      labels.push(label);
      return task();
    };
    const record = await runSolomon({ runCapture, solomon: 'codex', cwd, log: () => {}, progress });
    assert.deepEqual(labels, ['Arbitrando con codex']);
    assert.equal(record.verdict, 'approved');
  });
});

test('runSolomon does not send lockfile contents to the arbiter', async () => {
  await withTempDir(async (cwd) => {
    const diff = `${DIFF}diff --git a/yarn.lock b/yarn.lock\n+huge\n`;
    await saveVerdict({ verdict: 'rejected', reason: 'r', securityFinding: false, diffHash: hashDiff(diff) }, cwd);
    let sent = '';
    const runCapture = async (cmd, args, opts) => {
      if (cmd === 'git') return { stdout: diff, stderr: '' };
      sent = opts.input ?? args.join(' ');
      return { stdout: '{"verdict": "approved", "reason": "ok", "security_finding": false}', stderr: '' };
    };

    await runSolomon({ runCapture, solomon: 'codex', cwd, log: () => {} });

    assert.match(sent, /\+hello/);
    assert.doesNotMatch(sent, /huge/);
  });
});

test('runSolomon reads the solomon provider from .kebel/kebel.config.json when not passed explicitly', async () => {
  await withTempDir(async (cwd) => {
    await saveConfig({ version: 1, roles: { coder: 'claude', reviewer: 'agy', solomon: 'codex' } }, cwd);
    await saveVerdict({ verdict: 'rejected', reason: 'missing tests', securityFinding: false, diffHash: hashDiff(DIFF) }, cwd);

    let calledCodex = false;
    const runCapture = async (cmd) => {
      if (cmd === 'git') return { stdout: DIFF, stderr: '' };
      calledCodex = cmd === 'codex';
      return { stdout: '{"verdict": "approved", "reason": "ok", "security_finding": false}', stderr: '' };
    };

    await runSolomon({ runCapture, cwd, log: () => {} });

    assert.ok(calledCodex);
  });
});

test('runSolomon throws a clear error when there is no soldado and no portera and obrera to fall back on', async () => {
  await withTempDir(async (cwd) => {
    await saveVerdict({ verdict: 'rejected', reason: 'missing tests', securityFinding: false, diffHash: hashDiff(DIFF) }, cwd);
    const runCapture = async (cmd) => (cmd === 'git' ? { stdout: DIFF, stderr: '' } : assert.fail('no AI to call'));

    await assert.rejects(runSolomon({ runCapture, cwd, log: () => {} }), /hormiga soldado.*al menos una IA/);
  });
});

// The backup round: no soldado available, so the portera (codex) proposes and negotiates with the obrera (claude).
const PROPOSAL = JSON.stringify({
  problem: 'x.js:1 — falta el punto y coma',
  why: 'el import siguiente se une a esta línea',
  fix: 'const x = 1;',
  explanation: 'añade el punto y coma',
});
const AGREE = '{"decision": "agree", "reason": "tiene razón"}';
const counter = (reason, fix) => JSON.stringify({ decision: 'counter', reason, fix });
// Each AI answers its replies in order; the soldado, if named, is out of quota.
const backupProviders = ({ codex = [PROPOSAL], claude = [AGREE], soldado } = {}) => {
  const called = [];
  const scripts = { codex: [...codex], claude: [...claude] };
  const runCapture = async (cmd) => {
    if (cmd === 'git') return { stdout: DIFF, stderr: '' };
    called.push(cmd);
    if (cmd === soldado) throw new Error('Individual quota reached');
    return { stdout: scripts[cmd].shift(), stderr: '' };
  };
  return { runCapture, called };
};
const withBackupSetup = (roles, fn) =>
  withTempDir(async (cwd) => {
    await saveConfig({ version: 1, roles }, cwd);
    await saveVerdict({ verdict: 'rejected', reason: 'falta ;', securityFinding: false, diffHash: hashDiff(DIFF) }, cwd);
    await fn(cwd);
  });

test('when the portera and the obrera agree, the portera tells it in first person and the fix must be applied', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex' }, async (cwd) => {
    const lines = [];
    const { runCapture, called } = backupProviders();
    const record = await runSolomon({ runCapture, cwd, log: (l) => lines.push(l) });
    assert.deepEqual(called, ['codex', 'claude']);
    const shown = lines.join('\n');
    assert.match(shown, /Soy la portera \(la IA codex, que revisa el código\)\. Hubo este error: x\.js:1 — falta el punto y coma/);
    assert.match(shown, /Por qué: el import siguiente se une a esta línea/);
    assert.match(shown, /Lo señalé y propuse este arreglo:\n\s*const x = 1;/);
    assert.match(shown, /La obrera \(la IA claude, que escribió el código\) y yo estamos de acuerdo: tiene razón/);
    assert.equal(record.verdict, 'rejected');
    assert.equal(record.reviewer, 'codex');
    assert.match(record.reason, /aplica el arreglo y vuelve a ejecutar "kb review --staged":\nconst x = 1;/);
    assert.equal(record.fix, 'const x = 1;');
  });
});

test('when the obrera corrects the fix and the portera agrees, the corrected fix is the one to apply', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex' }, async (cwd) => {
    const { runCapture } = backupProviders({ codex: [PROPOSAL, AGREE], claude: [counter('falta exportarla', 'export const x = 1;')] });
    const record = await runSolomon({ runCapture, cwd, log: () => {} });
    assert.match(record.reason, /La obrera \(la IA claude, que escribió el código\) lo corrigió \(falta exportarla\) y lo dejamos así:\n\s*export const x = 1;/);
    assert.match(record.reason, /"kb review --staged":\nexport const x = 1;/);
    assert.equal(record.verdict, 'rejected');
  });
});

test('without agreement after 3 rounds, the portera keeps its fix and tells the obrera objection', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex' }, async (cwd) => {
    const { runCapture } = backupProviders({
      codex: [PROPOSAL, counter('así no compila', 'const x = 2;')],
      claude: [counter('mejor 3', 'const x = 3;'), counter('sigo pensando que 3', 'const x = 3;')],
    });
    const record = await runSolomon({ runCapture, cwd, log: () => {} });
    assert.match(record.reason, /No nos pusimos de acuerdo\. La obrera \(la IA claude, que escribió el código\) dice: sigo pensando que 3/);
    assert.match(record.reason, /Como revisora, mantengo mi arreglo:\n\s*const x = 2;/);
    assert.match(record.reason, /"kb review --staged":\nconst x = 2;/);
    assert.equal(record.verdict, 'rejected');
  });
});

test('with a single AI, that same AI proposes the fix, with a warning, and the fix must be applied', async () => {
  await withBackupSetup({ obrera: 'codex' }, async (cwd) => {
    const lines = [];
    const { runCapture, called } = backupProviders();
    const record = await runSolomon({ runCapture, cwd, log: (l) => lines.push(l) });
    assert.deepEqual(called, ['codex']);
    const shown = lines.join('\n');
    assert.match(shown, /Soy la obrera \(la IA codex, que escribió el código\) y la única IA: tómate mi propuesta con cautela/);
    assert.match(shown, /Hubo este error: x\.js:1/);
    assert.match(shown, /propongo este arreglo:\n\s*const x = 1;/);
    assert.equal(record.verdict, 'rejected');
    assert.equal(record.reviewer, 'codex');
    assert.match(record.reason, /"kb review --staged":\nconst x = 1;/);
  });
});

test('when the soldado AI fails, kb soldado falls back to the portera and the obrera and says why', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex', soldado: 'agy' }, async (cwd) => {
    const { runCapture, called } = backupProviders({ soldado: 'agy' });
    const lines = [];
    const record = await runSolomon({ runCapture, cwd, log: (l) => lines.push(l) });
    assert.deepEqual(called, ['agy', 'codex', 'claude']);
    assert.equal(record.verdict, 'rejected');
    assert.match(lines.join('\n'), /agy.*no está disponible.*Individual quota reached/);
  });
});

test('in a terminal the user accepts the fix with Enter, and it must be applied', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex' }, async (cwd) => {
    const asked = [];
    const promptLine = async (text) => asked.push(text) && '';
    const { runCapture, called } = backupProviders();
    const record = await runSolomon({ runCapture, cwd, log: () => {}, isInteractive: true, promptLine });
    assert.deepEqual(called, ['codex', 'claude']);
    assert.match(asked[0], /Enter para aceptarlo.*escribe qué corregirías/);
    assert.equal(record.verdict, 'rejected');
    assert.match(record.reason, /Aceptaste el arreglo\. Aplícalo y vuelve a ejecutar "kb review --staged":\nconst x = 1;/);
  });
});

test('in a terminal the user corrects the fix: it goes back to the AIs and is shown again', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex' }, async (cwd) => {
    const answers = ['usa let', 's'];
    const lines = [];
    const prompts = [];
    const { runCapture } = backupProviders({
      codex: [PROPOSAL, JSON.stringify({ ...JSON.parse(PROPOSAL), fix: 'let x = 1;' })],
      claude: [AGREE, AGREE],
    });
    const recording = async (cmd, args, opts) => {
      if (cmd === 'codex') prompts.push(opts?.input ?? args.join(' '));
      return runCapture(cmd, args, opts);
    };
    const record = await runSolomon({
      runCapture: recording, cwd, log: (l) => lines.push(l), isInteractive: true, promptLine: async () => answers.shift(),
    });
    assert.match(prompts[1], /Tu usuario corrige el arreglo anterior: usa let\nEl arreglo anterior era:\nconst x = 1;/);
    assert.equal(lines.filter((line) => line.includes('Hubo este error')).length, 2);
    assert.match(record.reason, /"kb review --staged":\nlet x = 1;/);
  });
});

test('without a terminal kb soldado asks nothing and tells the AI to tell its user, who can correct it', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex' }, async (cwd) => {
    const { runCapture } = backupProviders();
    const promptLine = async () => assert.fail('nobody to ask');
    const record = await runSolomon({ runCapture, cwd, log: () => {}, isInteractive: false, promptLine });
    assert.equal(record.verdict, 'rejected');
    assert.match(record.reason, /Enséñale esto a tu usuario tal cual/);
    assert.match(record.reason, /kb soldado --corrige "<lo que pide tu usuario>"/);
    assert.match(record.reason, /Si lo acepta, aplica el arreglo/);
    assert.match(record.reason, /"kb review --staged":\nconst x = 1;/);
  });
});

test('kb soldado --corrige sends the user correction and the previous fix back to the AIs, without a terminal', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex' }, async (cwd) => {
    await runSolomon({ runCapture: backupProviders().runCapture, cwd, log: () => {} });
    const prompts = [];
    const { runCapture } = backupProviders({ codex: [JSON.stringify({ ...JSON.parse(PROPOSAL), fix: 'let x = 1;' })] });
    const recording = async (cmd, args, opts) => {
      if (cmd === 'codex') prompts.push(opts?.input ?? args.join(' '));
      return runCapture(cmd, args, opts);
    };
    const record = await runSolomon({ runCapture: recording, cwd, log: () => {}, correction: '  usa let ' });
    assert.match(prompts[0], /"falta ;"/);
    assert.match(prompts[0], /Tu usuario corrige el arreglo anterior: usa let\nEl arreglo anterior era:\nconst x = 1;/);
    assert.match(record.reason, /^Corrección que pidió tu usuario: usa let\n/);
    assert.match(record.reason, /"kb review --staged":\nlet x = 1;/);
    assert.equal(record.verdict, 'rejected');
  });
});

test('kb soldado --corrige needs a previous backup fix and a non-empty correction', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex' }, async (cwd) => {
    const { runCapture } = backupProviders();
    await assert.rejects(runSolomon({ runCapture, cwd, log: () => {}, correction: 'usa let' }), /no hay un arreglo que corregir/i);
    await runSolomon({ runCapture, cwd, log: () => {} });
    await assert.rejects(runSolomon({ runCapture, cwd, log: () => {}, correction: '   ' }), /--corrige.*vacía/);
  });
});

test('running kb soldado again after a backup round still arbitrates the original rejection', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex' }, async (cwd) => {
    const first = backupProviders();
    await runSolomon({ runCapture: first.runCapture, cwd, log: () => {} });

    const prompts = [];
    const { runCapture } = backupProviders();
    const recording = async (cmd, args, opts) => {
      if (cmd !== 'git') prompts.push(opts?.input ?? args.join(' '));
      return runCapture(cmd, args, opts);
    };
    await runSolomon({ runCapture: recording, cwd, log: () => {} });

    assert.match(prompts[0], /"falta ;"/);
    assert.doesNotMatch(prompts[0], /Hubo este error/);
  });
});

test('runSolomon throws when there is no previous verdict to arbitrate', async () => {
  await withTempDir(async (cwd) => {
    const runCapture = async () => assert.fail('should not be called');

    await assert.rejects(runSolomon({ runCapture, solomon: 'codex', cwd, log: () => {} }), /veredicto/i);
  });
});

test('runSolomon throws when the previous verdict is already approved (nothing to arbitrate)', async () => {
  await withTempDir(async (cwd) => {
    await saveVerdict({ verdict: 'approved', reason: 'ok', securityFinding: false, diffHash: hashDiff(DIFF) }, cwd);
    const runCapture = async () => assert.fail('should not be called');

    await assert.rejects(runSolomon({ runCapture, solomon: 'codex', cwd, log: () => {} }), /aprobado/i);
  });
});

test('runSolomon refuses to arbitrate a security finding and never calls the solomon provider', async () => {
  await withTempDir(async (cwd) => {
    await saveVerdict(
      { verdict: 'rejected', reason: 'hardcoded API key', securityFinding: true, diffHash: hashDiff(DIFF) },
      cwd,
    );
    const runCapture = async (cmd) => {
      if (cmd === 'git') return { stdout: DIFF, stderr: '' };
      assert.fail('solomon must never be invoked to override a security finding');
    };

    await assert.rejects(
      runSolomon({ runCapture, solomon: 'codex', cwd, log: () => {} }),
      /seguridad: no se puede arbitrar, ni con la hormiga soldado/i,
    );
  });
});

test('runSolomon throws when there is no staged diff', async () => {
  await withTempDir(async (cwd) => {
    await saveVerdict({ verdict: 'rejected', reason: 'missing tests', securityFinding: false, diffHash: hashDiff(DIFF) }, cwd);
    const runCapture = async (cmd) =>
      cmd === 'git' ? { stdout: '   \n', stderr: '' } : assert.fail('should not call solomon');

    await assert.rejects(runSolomon({ runCapture, solomon: 'codex', cwd, log: () => {} }), /staged/i);
  });
});

test('runSolomon throws when the staged diff changed since the previous verdict', async () => {
  await withTempDir(async (cwd) => {
    await saveVerdict(
      { verdict: 'rejected', reason: 'missing tests', securityFinding: false, diffHash: hashDiff('diff --git a/x b/x\n+old\n') },
      cwd,
    );
    const runCapture = async (cmd) =>
      cmd === 'git' ? { stdout: DIFF, stderr: '' } : assert.fail('should not call solomon');

    await assert.rejects(runSolomon({ runCapture, solomon: 'codex', cwd, log: () => {} }), /camb/i);
  });
});
