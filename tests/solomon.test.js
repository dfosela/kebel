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

// The backup round: no soldado available, so the portera (codex) proposes and the obrera (claude) weighs it.
const PROPOSAL = JSON.stringify({
  problem: 'x.js:1 — falta el punto y coma',
  why: 'el import siguiente se une a esta línea',
  fix: 'const x = 1;',
  explanation: 'añade el punto y coma',
});
const backupProviders = ({ obreraAnswer, soldado }) => {
  const called = [];
  const runCapture = async (cmd) => {
    if (cmd === 'git') return { stdout: DIFF, stderr: '' };
    called.push(cmd);
    if (cmd === soldado) throw new Error('Individual quota reached');
    return { stdout: cmd === 'codex' ? PROPOSAL : obreraAnswer, stderr: '' };
  };
  return { runCapture, called };
};
const withBackupSetup = (roles, fn) =>
  withTempDir(async (cwd) => {
    await saveConfig({ version: 1, roles }, cwd);
    await saveVerdict({ verdict: 'rejected', reason: 'falta ;', securityFinding: false, diffHash: hashDiff(DIFF) }, cwd);
    await fn(cwd);
  });
const APPLY = '{"decision": "apply", "reason": "tiene razón", "fix": "const x = 1;"}';
const DISPUTE = '{"decision": "dispute", "reason": "el proyecto no usa punto y coma"}';

test('when the portera and the obrera agree, the user still decides, with the agreed fix explained', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex' }, async (cwd) => {
    const lines = [];
    const asked = [];
    const askHumanApproval = async ({ promptText }) => asked.push(promptText) && false;
    const { runCapture, called } = backupProviders({ obreraAnswer: APPLY });
    const record = await runSolomon({ runCapture, cwd, log: (l) => lines.push(l), isInteractive: true, askHumanApproval });
    assert.deepEqual(called, ['codex', 'claude']);
    assert.equal(asked.length, 1);
    const shown = lines.join('\n');
    assert.match(shown, /Qué falla: x\.js:1 — falta el punto y coma/);
    assert.match(shown, /Por qué: el import siguiente se une a esta línea/);
    assert.match(shown, /Solución que propone Kebel \(codex\)/);
    assert.match(shown, /está de acuerdo.*tiene razón/);
    assert.equal(record.verdict, 'rejected');
    assert.match(record.reason, /const x = 1;/);
    assert.match(record.reason, /kb review --staged/);
  });
});

test('with a single AI, that same AI proposes the fix, with a warning, and the user decides', async () => {
  await withBackupSetup({ obrera: 'codex' }, async (cwd) => {
    const lines = [];
    const { runCapture, called } = backupProviders({});
    const record = await runSolomon({ runCapture, cwd, log: (l) => lines.push(l), isInteractive: true, askHumanApproval: async () => true });
    assert.deepEqual(called, ['codex']);
    assert.match(lines.join('\n'), /Solo hay una IA \(codex\).*escribió el código/);
    assert.match(lines.join('\n'), /Qué falla: x\.js:1/);
    assert.match(lines.join('\n'), /Solución que propone Kebel \(codex\):\n\s*const x = 1;/);
    assert.equal(record.verdict, 'approved');
    assert.equal(record.reviewer, 'human');
  });
});

test('when the soldado AI fails, kb soldado falls back to the portera and the obrera and says why', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex', soldado: 'agy' }, async (cwd) => {
    const { runCapture, called } = backupProviders({ obreraAnswer: APPLY, soldado: 'agy' });
    const lines = [];
    const record = await runSolomon({ runCapture, cwd, log: (l) => lines.push(l) });
    assert.deepEqual(called, ['agy', 'codex', 'claude']);
    assert.equal(record.verdict, 'rejected');
    assert.match(lines.join('\n'), /agy.*no está disponible.*Individual quota reached/);
  });
});

test('when the obrera disputes the fix, the user decides with both positions in front of them', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex' }, async (cwd) => {
    const lines = [];
    const askHumanApproval = async () => true;
    const { runCapture } = backupProviders({ obreraAnswer: DISPUTE });
    const record = await runSolomon({ runCapture, cwd, log: (l) => lines.push(l), isInteractive: true, askHumanApproval });
    const shown = lines.join('\n');
    assert.match(shown, /Qué falla: x\.js:1 — falta el punto y coma/);
    assert.match(shown, /Por qué: /);
    assert.match(shown, /const x = 1;/);
    assert.match(shown, /no está de acuerdo: el proyecto no usa punto y coma/);
    assert.equal(record.verdict, 'approved');
    assert.equal(record.reviewer, 'human');
  });
});

test('when the user does not approve a disputed diff, the rejection stands with the proposed fix', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex' }, async (cwd) => {
    const { runCapture } = backupProviders({ obreraAnswer: DISPUTE });
    const record = await runSolomon({ runCapture, cwd, log: () => {}, isInteractive: true, askHumanApproval: async () => false });
    assert.equal(record.verdict, 'rejected');
    assert.match(record.reason, /const x = 1;/);
  });
});

test('a disputed diff without a terminal stops without asking and tells the AI to ask its user', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex' }, async (cwd) => {
    const { runCapture } = backupProviders({ obreraAnswer: DISPUTE });
    const askHumanApproval = async () => assert.fail('nobody to ask');
    const record = await runSolomon({ runCapture, cwd, log: () => {}, isInteractive: false, askHumanApproval });
    assert.equal(record.verdict, 'rejected');
    assert.match(record.reason, /el proyecto no usa punto y coma/);
    assert.match(record.reason, /tu usuario/);
  });
});

test('running kb soldado again after a deferred dispute still arbitrates the original rejection', async () => {
  await withBackupSetup({ obrera: 'claude', portera: 'codex' }, async (cwd) => {
    const { runCapture } = backupProviders({ obreraAnswer: DISPUTE });
    await runSolomon({ runCapture, cwd, log: () => {}, isInteractive: false });

    const prompts = [];
    const recording = async (cmd, args, opts) => {
      if (cmd !== 'git') prompts.push(opts?.input ?? args.join(' '));
      return runCapture(cmd, args, opts);
    };
    await runSolomon({ runCapture: recording, cwd, log: () => {}, isInteractive: true, askHumanApproval: async () => true });

    assert.match(prompts[0], /"falta ;"/);
    assert.doesNotMatch(prompts[0], /le toca decidir/);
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
