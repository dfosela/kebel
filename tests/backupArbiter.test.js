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

// The proposal says what fails, why, and the fix, so the user can decide knowing all three.
const PROPOSAL = {
  problem: 'x.js:1 — falta el punto y coma',
  why: 'el import siguiente se une a esta línea',
  fix: 'const x = 1;',
  explanation: 'añade el punto y coma',
};
const PROPOSAL_JSON = JSON.stringify(PROPOSAL);

test('the portera proposes a fix and the obrera accepts it: the agreed fix comes back to apply', async () => {
  const { runCapture, prompts } = fakeProviders({
    codex: PROPOSAL_JSON,
    claude: '{"decision": "apply", "reason": "tiene razón", "fix": "const x = 1;"}',
  });

  const result = await runBackupArbitration({ runCapture, portera: 'codex', obrera: 'claude', diff: DIFF, rejection: REJECTION });

  assert.deepEqual(result, { outcome: 'apply', fix: 'const x = 1;', reason: 'tiene razón', proposal: PROPOSAL });
  assert.match(prompts.codex, /falta el punto y coma/);
  assert.match(prompts.codex, /"problem"/);
  assert.match(prompts.codex, /"why"/);
  assert.match(prompts.codex, /\+const x = 1/);
  assert.match(prompts.claude, /el import siguiente se une a esta línea/);
});

test('the obrera can correct the proposal: its corrected fix is the one that comes back', async () => {
  const { runCapture } = fakeProviders({
    codex: JSON.stringify({ ...PROPOSAL, fix: 'const x = 1;;' }),
    claude: '{"decision": "apply", "reason": "sobraba uno", "fix": "const x = 1;"}',
  });
  const result = await runBackupArbitration({ runCapture, portera: 'codex', obrera: 'claude', diff: DIFF, rejection: REJECTION });
  assert.equal(result.fix, 'const x = 1;');
});

test('the obrera disputes the proposal: both positions come back for the user to decide', async () => {
  const { runCapture } = fakeProviders({
    codex: PROPOSAL_JSON,
    claude: '{"decision": "dispute", "reason": "el proyecto no usa punto y coma"}',
  });
  const result = await runBackupArbitration({ runCapture, portera: 'codex', obrera: 'claude', diff: DIFF, rejection: REJECTION });
  assert.deepEqual(result, { outcome: 'dispute', objection: 'el proyecto no usa punto y coma', proposal: PROPOSAL });
});

test('parseFixProposal takes the last JSON proposal and requires what fails, why, the fix and what it changes', () => {
  assert.deepEqual(parseFixProposal(`log\n${PROPOSAL_JSON}\n`), PROPOSAL);
  for (const missing of ['problem', 'why', 'fix', 'explanation']) {
    assert.throws(() => parseFixProposal(JSON.stringify({ ...PROPOSAL, [missing]: '' })), /arreglo válido/);
  }
  assert.throws(() => parseFixProposal('sin json'), /arreglo válido/);
});

test('parseFixReview requires a fix to apply and a reason to dispute', () => {
  assert.throws(() => parseFixReview('{"decision": "apply", "reason": "ok"}'), /obrera/);
  assert.throws(() => parseFixReview('{"decision": "dispute", "reason": ""}'), /obrera/);
  assert.throws(() => parseFixReview('{"decision": "maybe", "reason": "x"}'), /obrera/);
  assert.deepEqual(parseFixReview('{"decision": "dispute", "reason": "no"}'), { decision: 'dispute', reason: 'no' });
});
