import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { reviewStaged } from '../src/review.js';
import { hashDiff } from '../src/diff.js';
import { saveConfig } from '../src/kebelConfig.js';
import { agyReply } from './helpers/agyReply.js';

async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'kebel-review-'));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('reviewStaged calls the configured reviewer, parses the verdict and persists it bound to the diff hash', async () => {
  await withTempDir(async (cwd) => {
    const runCapture = async (cmd, args) => {
      if (cmd === 'git') return { stdout: 'diff --git a/x b/x\n+hello\n', stderr: '' };
      assert.equal(cmd, 'agy');
      assert.equal(args.at(-1), '-p=');
      return {
        stdout: agyReply('{"verdict": "approved", "reason": "looks fine", "security_finding": false}'),
        stderr: '',
      };
    };

    const record = await reviewStaged({ runCapture, reviewer: 'agy', cwd, log: () => {} });

    assert.equal(record.verdict, 'approved');
    assert.equal(record.reviewer, 'agy');
    assert.equal(record.diffHash, hashDiff('diff --git a/x b/x\n+hello\n'));

    const saved = JSON.parse(await readFile(path.join(cwd, '.kebel', 'verdict.json'), 'utf8'));
    assert.equal(saved.diffHash, record.diffHash);
  });
});

test('reviewStaged does not send lockfile contents to the reviewer but still binds the verdict to them', async () => {
  await withTempDir(async (cwd) => {
    const diff = 'diff --git a/src/x.js b/src/x.js\n+code\ndiff --git a/package-lock.json b/package-lock.json\n+huge\n';
    let sent = '';
    const runCapture = async (cmd, args, opts) => {
      if (cmd === 'git') return { stdout: diff, stderr: '' };
      sent = opts.input ?? args.join(' ');
      return { stdout: '{"verdict": "approved", "reason": "ok", "security_finding": false}', stderr: '' };
    };

    const record = await reviewStaged({ runCapture, reviewer: 'codex', cwd, log: () => {} });

    assert.match(sent, /\+code/);
    assert.doesNotMatch(sent, /huge/);
    assert.equal(record.diffHash, hashDiff(diff));
  });
});

// A staged diff adding `lines` lines to `file`.
const addedLines = (file, lines) =>
  `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n${Array.from({ length: lines }, (_, i) => `+line ${i}`).join('\n')}\n`;

// A runCapture where git answers `diff` and any AI call is recorded.
const bigDiffSetup = (diff) => {
  const aiCalls = [];
  const runCapture = async (cmd) => {
    if (cmd === 'git') return { stdout: diff, stderr: '' };
    aiCalls.push(cmd);
    return { stdout: '{"verdict": "approved", "reason": "ok", "security_finding": false}', stderr: '' };
  };
  return { runCapture, aiCalls };
};
const passingTests = async () => ({ ran: true, ok: true });

test('a change over 250 lines of code: in a terminal the user decides, and "no" stops before tests and AI', async () => {
  await withTempDir(async (cwd) => {
    const { runCapture, aiCalls } = bigDiffSetup(addedLines('src/big.js', 251));
    const lines = [];
    const runProjectTests = async () => assert.fail('a cancelled review runs no tests');
    const askHumanApproval = async ({ promptText }) => {
      assert.match(promptText, /¿Revisarlo igualmente\?/);
      return false;
    };
    await assert.rejects(
      reviewStaged({ runCapture, reviewer: 'codex', cwd, log: (l) => lines.push(l), isInteractive: true, askHumanApproval, runProjectTests }),
      /Revisión cancelada: parte el cambio/,
    );
    assert.match(lines.join('\n'), /251 líneas de código añadidas.*250/s);
    assert.deepEqual(aiCalls, []);
  });
});

test('a change over 250 lines of code is reviewed when the user says yes', async () => {
  await withTempDir(async (cwd) => {
    const { runCapture, aiCalls } = bigDiffSetup(addedLines('src/big.js', 300));
    const record = await reviewStaged({
      runCapture, reviewer: 'codex', cwd, log: () => {}, isInteractive: true, askHumanApproval: async () => true, runProjectTests: passingTests,
    });
    assert.deepEqual(aiCalls, ['codex']);
    assert.equal(record.verdict, 'approved');
  });
});

test('a change over 250 lines of code without a terminal stops and tells the AI to split it or ask its user', async () => {
  await withTempDir(async (cwd) => {
    const { runCapture, aiCalls } = bigDiffSetup(addedLines('src/big.js', 251));
    const askHumanApproval = async () => assert.fail('nobody to ask');
    await assert.rejects(
      reviewStaged({ runCapture, reviewer: 'codex', cwd, log: () => {}, isInteractive: false, askHumanApproval, runProjectTests: passingTests }),
      /Pártelo en PRs más pequeñas.*tu usuario.*"kb review --staged" en su terminal/s,
    );
    assert.deepEqual(aiCalls, []);
  });
});

test('tests and lockfiles do not count towards the 250 lines', async () => {
  await withTempDir(async (cwd) => {
    const diff = addedLines('tests/big.test.js', 400) + addedLines('package-lock.json', 900) + addedLines('src/small.js', 250);
    const { runCapture, aiCalls } = bigDiffSetup(diff);
    const askHumanApproval = async () => assert.fail('a small change asks nothing');
    await reviewStaged({ runCapture, reviewer: 'codex', cwd, log: () => {}, isInteractive: true, askHumanApproval, runProjectTests: passingTests });
    assert.deepEqual(aiCalls, ['codex']);
  });
});

test('the wait for the reviewer goes through the progress line, named after the AI', async () => {
  await withTempDir(async (cwd) => {
    const { runCapture } = bigDiffSetup(addedLines('src/x.js', 1));
    const labels = [];
    const progress = async (label, task) => {
      labels.push(label);
      return task();
    };
    const record = await reviewStaged({ runCapture, reviewer: 'codex', cwd, log: () => {}, progress, runProjectTests: passingTests });
    assert.deepEqual(labels, ['Revisando con codex']);
    assert.equal(record.verdict, 'approved');
  });
});

// Issue #96: the reviewer claimed tests were broken because it never knew they pass.
test('reviewStaged rejects without calling the AI when the project tests fail', async () => {
  await withTempDir(async (cwd) => {
    const runCapture = async (cmd) => (cmd === 'git' ? { stdout: 'diff\n', stderr: '' } : assert.fail('AI called'));
    const runProjectTests = async () => ({ ok: false, ran: true, reason: 'Los tests del proyecto fallan.' });

    const record = await reviewStaged({ runCapture, reviewer: 'codex', cwd, log: () => {}, runProjectTests });

    assert.equal(record.verdict, 'rejected');
    assert.equal(record.reviewer, 'codex');
    assert.match(record.reason, /fallan/);
  });
});

for (const [result, expected] of [
  [{ ok: true, ran: true }, /Los tests del proyecto pasan \(npm test\)/],
  [{ ok: false, ran: false }, /no tiene un script "test"/],
]) {
  test(`reviewStaged tells the reviewer the test status: ${expected}`, async () => {
    await withTempDir(async (cwd) => {
      let sent = '';
      const runCapture = async (cmd, args, opts) => {
        if (cmd === 'git') return { stdout: 'diff\n', stderr: '' };
        sent = opts.input;
        return { stdout: '{"verdict": "approved", "reason": "ok", "security_finding": false}', stderr: '' };
      };

      await reviewStaged({ runCapture, reviewer: 'codex', cwd, log: () => {}, runProjectTests: async () => result });

      assert.match(sent, expected);
    });
  });
}

test('reviewStaged stops on the base branch before running tests or calling the AI', async () => {
  await withTempDir(async (cwd) => {
    await saveConfig({ version: 1, baseBranch: 'main', roles: { coder: 'claude', reviewer: 'codex', solomon: null } }, cwd);
    const runCapture = async (cmd, args) => {
      if (cmd === 'git' && args[0] === 'symbolic-ref') return { stdout: 'main\n', stderr: '' };
      if (cmd === 'git') return { stdout: 'diff\n', stderr: '' };
      return assert.fail('AI called');
    };
    const runProjectTests = async () => assert.fail('tests run');

    await assert.rejects(reviewStaged({ runCapture, cwd, log: () => {}, runProjectTests }), /rama base "main".*git checkout -b/s);
  });
});

test('reviewStaged still reviews on a detached HEAD, which is not the base branch', async () => {
  await withTempDir(async (cwd) => {
    await saveConfig({ version: 1, baseBranch: 'main', roles: { coder: 'claude', reviewer: 'codex', solomon: null } }, cwd);
    const runCapture = async (cmd, args) => {
      if (cmd === 'git' && args[0] === 'symbolic-ref') throw new Error('fatal: ref HEAD is not a symbolic ref');
      if (cmd === 'git') return { stdout: 'diff\n', stderr: '' };
      return { stdout: '{"verdict": "approved", "reason": "ok", "security_finding": false}', stderr: '' };
    };

    const record = await reviewStaged({ runCapture, cwd, log: () => {}, runProjectTests: async () => ({ ok: true, ran: true }) });

    assert.equal(record.verdict, 'approved');
  });
});

test('reviewStaged reads the reviewer from .kebel/kebel.config.json when not passed explicitly', async () => {
  await withTempDir(async (cwd) => {
    await saveConfig({ version: 1, roles: { coder: 'claude', reviewer: 'codex', solomon: null } }, cwd);
    let calledCodex = false;
    const runCapture = async (cmd) => {
      if (cmd === 'git') return { stdout: 'diff\n', stderr: '' };
      calledCodex = cmd === 'codex';
      return { stdout: '{"verdict": "approved", "reason": "ok", "security_finding": false}', stderr: '' };
    };

    await reviewStaged({ runCapture, cwd, log: () => {} });

    assert.ok(calledCodex);
  });
});

test('reviewStaged throws a clear error when there is no staged diff', async () => {
  await withTempDir(async (cwd) => {
    const runCapture = async (cmd) =>
      cmd === 'git' ? { stdout: '   \n', stderr: '' } : assert.fail('should not call the reviewer');

    await assert.rejects(
      reviewStaged({ runCapture, reviewer: 'agy', cwd, log: () => {} }),
      /staged/i,
    );
  });
});

test('reviewStaged falls back to human approval when no reviewer is configured, rejecting immediately if tests fail', async () => {
  await withTempDir(async (cwd) => {
    await saveConfig({ version: 1, roles: { coder: 'claude', reviewer: null, solomon: null } }, cwd);
    const runCapture = async (cmd) => (cmd === 'git' ? { stdout: 'diff --git a/x b/x\n+hi\n', stderr: '' } : assert.fail('unexpected call'));
    const runProjectTests = async () => ({ ok: false, ran: true, reason: 'Los tests del proyecto fallan.' });
    const summarizeDiff = async () => assert.fail('should not summarize when tests already failed');
    const askHumanApproval = async () => assert.fail('should not ask when tests already failed');

    const record = await reviewStaged({ runCapture, cwd, log: () => {}, runProjectTests, summarizeDiff, askHumanApproval });

    assert.equal(record.verdict, 'rejected');
    assert.equal(record.reviewer, 'human');
    assert.match(record.reason, /fallan/);
  });
});

test('reviewStaged asks the human for approval, with a coder-generated summary, when tests pass and no reviewer is configured', async () => {
  await withTempDir(async (cwd) => {
    await saveConfig({ version: 1, roles: { coder: 'claude', reviewer: null, solomon: null } }, cwd);
    const runCapture = async (cmd) => (cmd === 'git' ? { stdout: 'diff --git a/x b/x\n+hi\n', stderr: '' } : assert.fail('unexpected call'));
    const runProjectTests = async () => ({ ok: true, ran: true, output: 'all green' });
    const summarizeCalls = [];
    const summarizeDiff = async (opts) => {
      summarizeCalls.push(opts);
      return 'Añade una función de saludo.';
    };
    const askHumanApproval = async () => true;

    const record = await reviewStaged({ runCapture, cwd, log: () => {}, runProjectTests, summarizeDiff, askHumanApproval });

    assert.equal(record.verdict, 'approved');
    assert.equal(record.reviewer, 'human');
    assert.match(record.reason, /Añade una función de saludo\./);
    assert.deepEqual(summarizeCalls, [{ runCapture, cwd, provider: 'claude', diff: 'diff --git a/x b/x\n+hi\n' }]);
  });
});

test('reviewStaged records a rejected verdict when the human declines', async () => {
  await withTempDir(async (cwd) => {
    await saveConfig({ version: 1, roles: { coder: 'claude', reviewer: null, solomon: null } }, cwd);
    const runCapture = async (cmd) => (cmd === 'git' ? { stdout: 'diff --git a/x b/x\n+hi\n', stderr: '' } : assert.fail('unexpected call'));
    const runProjectTests = async () => ({ ok: true, ran: true });
    const summarizeDiff = async () => 'resumen';
    const askHumanApproval = async () => false;

    const record = await reviewStaged({ runCapture, cwd, log: () => {}, runProjectTests, summarizeDiff, askHumanApproval });

    assert.equal(record.verdict, 'rejected');
    assert.equal(record.reviewer, 'human');
  });
});

test('reviewing a different diff produces a different diff hash (the old verdict no longer matches)', async () => {
  await withTempDir(async (cwd) => {
    let call = 0;
    const runCapture = async (cmd) => {
      if (cmd === 'git') {
        call += 1;
        return { stdout: call === 1 ? 'diff A\n' : 'diff B\n', stderr: '' };
      }
      return { stdout: agyReply('{"verdict": "approved", "reason": "ok", "security_finding": false}'), stderr: '' };
    };

    const first = await reviewStaged({ runCapture, reviewer: 'agy', cwd, log: () => {} });
    const second = await reviewStaged({ runCapture, reviewer: 'agy', cwd, log: () => {} });

    assert.notEqual(first.diffHash, second.diffHash);
  });
});
