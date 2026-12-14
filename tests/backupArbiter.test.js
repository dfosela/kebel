import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBackupArbitration, parseFixProposal, parseFixReview } from '../src/backupArbiter.js';

const DIFF = 'diff --git a/x.js b/x.js\n+const x = 1\n';
const REJECTION = 'x.js:1: falta el punto y coma';

// A fake runCapture that answers like each provider CLI and records the prompts it got.
const fakeProviders = (answers) => {
  const prompts = {};
  const runCapture = async (cmd, args, opts) => {
    prompts[cmd] = opts?.input ?? args.join(' ');
    return { stdout: answers[cmd], stderr: '' };
  };
  return { runCapture, prompts };
};

test('the portera proposes a fix and the obrera accepts it: the agreed fix comes back to apply', async () => {
  const { runCapture, prompts } = fakeProviders({
    codex: '{"fix": "const x = 1;", "explanation": "añade el punto y coma"}',
    claude: '{"decision": "apply", "reason": "tiene razón", "fix": "const x = 1;"}',
  });

  const result = await runBackupArbitration({ runCapture, portera: 'codex', obrera: 'claude', diff: DIFF, rejection: REJECTION });

  assert.deepEqual(result, {
    outcome: 'apply',
    fix: 'const x = 1;',
    reason: 'tiene razón',
    proposal: { fix: 'const x = 1;', explanation: 'añade el punto y coma' },
  });
  assert.match(prompts.codex, /falta el punto y coma/);
  assert.match(prompts.codex, /\+const x = 1/);
  assert.match(prompts.claude, /añade el punto y coma/);
});

test('the obrera can correct the proposal: its corrected fix is the one that comes back', async () => {
  const { runCapture } = fakeProviders({
    codex: '{"fix": "const x = 1;;", "explanation": "punto y coma"}',
    claude: '{"decision": "apply", "reason": "sobraba uno", "fix": "const x = 1;"}',
  });
  const result = await runBackupArbitration({ runCapture, portera: 'codex', obrera: 'claude', diff: DIFF, rejection: REJECTION });
  assert.equal(result.fix, 'const x = 1;');
});

test('the obrera disputes the proposal: both positions come back for the user to decide', async () => {
  const { runCapture } = fakeProviders({
    codex: '{"fix": "const x = 1;", "explanation": "añade el punto y coma"}',
    claude: '{"decision": "dispute", "reason": "el proyecto no usa punto y coma"}',
  });
  const result = await runBackupArbitration({ runCapture, portera: 'codex', obrera: 'claude', diff: DIFF, rejection: REJECTION });
  assert.deepEqual(result, {
    outcome: 'dispute',
    objection: 'el proyecto no usa punto y coma',
    proposal: { fix: 'const x = 1;', explanation: 'añade el punto y coma' },
  });
});

test('parseFixProposal takes the last JSON proposal in the output and requires both fields', () => {
  assert.deepEqual(parseFixProposal('log\n{"fix": "a", "explanation": "b"}\n'), { fix: 'a', explanation: 'b' });
  assert.throws(() => parseFixProposal('{"fix": "", "explanation": "b"}'), /portera.*arreglo/);
  assert.throws(() => parseFixProposal('sin json'), /portera.*arreglo/);
});

test('parseFixReview requires a fix to apply and a reason to dispute', () => {
  assert.throws(() => parseFixReview('{"decision": "apply", "reason": "ok"}'), /obrera/);
  assert.throws(() => parseFixReview('{"decision": "dispute", "reason": ""}'), /obrera/);
  assert.throws(() => parseFixReview('{"decision": "maybe", "reason": "x"}'), /obrera/);
  assert.deepEqual(parseFixReview('{"decision": "dispute", "reason": "no"}'), { decision: 'dispute', reason: 'no' });
});
