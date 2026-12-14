import { test } from 'node:test';
import assert from 'node:assert/strict';
import { negotiateFix, parseFixProposal, parseNegotiationReply } from '../src/backupArbiter.js';

const DIFF = 'diff --git a/x.js b/x.js\n+const x = 1\n';
const REJECTION = 'x.js:1: falta el punto y coma';

// The proposal says what fails, why, and the fix, so the user can decide knowing all three.
const PROPOSAL = {
  problem: 'x.js:1 — falta el punto y coma',
  why: 'el import siguiente se une a esta línea',
  fix: 'const x = 1;',
  explanation: 'añade el punto y coma',
};
const PROPOSAL_JSON = JSON.stringify(PROPOSAL);

test('parseFixProposal takes the last JSON proposal and requires what fails, why, the fix and what it changes', () => {
  assert.deepEqual(parseFixProposal(`log\n${PROPOSAL_JSON}\n`), PROPOSAL);
  for (const missing of ['problem', 'why', 'fix', 'explanation']) {
    assert.throws(() => parseFixProposal(JSON.stringify({ ...PROPOSAL, [missing]: '' })), /arreglo válido/);
  }
  assert.throws(() => parseFixProposal('sin json'), /arreglo válido/);
});

// A fake runCapture where each provider CLI answers its replies in order and records its prompts.
const scriptedProviders = (scripts) => {
  const prompts = { codex: [], claude: [] };
  const runCapture = async (cmd, args, opts) => {
    prompts[cmd].push(opts?.input ?? args.join(' '));
    return { stdout: scripts[cmd].shift(), stderr: '' };
  };
  return { runCapture, prompts };
};
const agree = (reason) => JSON.stringify({ decision: 'agree', reason });
const counter = (reason, fix) => JSON.stringify({ decision: 'counter', reason, fix });
const negotiate = (runCapture) =>
  negotiateFix({ runCapture, portera: 'codex', obrera: 'claude', diff: DIFF, rejection: REJECTION });

test('negotiateFix: the obrera agrees with the portera fix in the first round', async () => {
  const { runCapture, prompts } = scriptedProviders({ codex: [PROPOSAL_JSON], claude: [agree('tiene razón')] });
  const result = await negotiate(runCapture);
  assert.deepEqual(result, {
    agreed: true,
    proposal: PROPOSAL,
    fix: 'const x = 1;',
    turns: [{ by: 'claude', role: 'obrera', decision: 'agree', reason: 'tiene razón' }],
  });
  assert.match(prompts.codex[0], /falta el punto y coma/);
  assert.match(prompts.codex[0], /"problem"/);
  assert.match(prompts.codex[0], /\+const x = 1/);
  assert.match(prompts.claude[0], /el import siguiente se une a esta línea/);
  assert.match(prompts.claude[0], /const x = 1;/);
  assert.match(prompts.claude[0], /no puede quedarse sin arreglo/);
});

test('negotiateFix: when the obrera corrects the fix, the portera reviews the correction', async () => {
  const { runCapture, prompts } = scriptedProviders({
    codex: [PROPOSAL_JSON, agree('mejor así')],
    claude: [counter('falta exportarla', 'export const x = 1;')],
  });
  const result = await negotiate(runCapture);
  assert.equal(result.agreed, true);
  assert.equal(result.fix, 'export const x = 1;');
  assert.match(prompts.codex[1], /export const x = 1;/);
  assert.match(prompts.codex[1], /falta exportarla/);
  assert.deepEqual(result.turns.map((turn) => turn.role), ['obrera', 'portera']);
});

test('negotiateFix: after 3 rounds without agreement the portera fix stands and the objection comes back', async () => {
  const { runCapture, prompts } = scriptedProviders({
    codex: [PROPOSAL_JSON, counter('así no compila', 'const x = 2;')],
    claude: [counter('mejor 3', 'const x = 3;'), counter('sigo pensando que 3', 'const x = 3;')],
  });
  const result = await negotiate(runCapture);
  assert.equal(result.agreed, false);
  assert.equal(result.fix, 'const x = 2;');
  assert.equal(result.turns.length, 3);
  assert.equal(result.turns.at(-1).reason, 'sigo pensando que 3');
  assert.equal(prompts.codex.length + prompts.claude.length, 4);
});

test('negotiateFix: the user correction reaches both the portera and the obrera', async () => {
  const { runCapture, prompts } = scriptedProviders({ codex: [PROPOSAL_JSON], claude: [agree('ok')] });
  const userNote = 'usa let en vez de const';
  await negotiateFix({ runCapture, portera: 'codex', obrera: 'claude', diff: DIFF, rejection: REJECTION, userNote });
  assert.match(prompts.codex[0], /Tu usuario corrige el arreglo anterior: usa let en vez de const/);
  assert.match(prompts.claude[0], /Tu usuario corrige el arreglo anterior: usa let en vez de const/);
});

test('parseNegotiationReply requires a reason, and a fix to counter', () => {
  assert.deepEqual(parseNegotiationReply(agree('ok'), 'obrera'), { decision: 'agree', reason: 'ok' });
  assert.deepEqual(parseNegotiationReply(counter('no', 'y'), 'portera'), { decision: 'counter', reason: 'no', fix: 'y' });
  assert.throws(() => parseNegotiationReply('{"decision": "counter", "reason": "no"}', 'portera'), /portera/);
  assert.throws(() => parseNegotiationReply(agree(''), 'obrera'), /obrera/);
  assert.throws(() => parseNegotiationReply('{"decision": "dispute", "reason": "x"}', 'obrera'), /obrera/);
});

