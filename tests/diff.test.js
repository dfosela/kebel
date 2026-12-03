import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashDiff, getStagedDiff, diffForReviewer } from '../src/diff.js';

const section = (file, body = '+x\n') => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n${body}`;

test('hashDiff is deterministic and content-sensitive', () => {
  const a = hashDiff('diff --git a/x b/x\n+hello\n');
  const b = hashDiff('diff --git a/x b/x\n+hello\n');
  const c = hashDiff('diff --git a/x b/x\n+bye\n');

  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^[0-9a-f]{64}$/);
});

test('getStagedDiff runs git diff --cached in the given cwd and returns its stdout', async () => {
  const calls = [];
  const runCapture = async (cmd, args, opts) => {
    calls.push([cmd, args, opts]);
    return { stdout: 'diff --git a/x b/x\n+hi\n', stderr: '' };
  };

  const diff = await getStagedDiff({ runCapture, cwd: '/some/project' });

  assert.equal(diff, 'diff --git a/x b/x\n+hi\n');
  assert.deepEqual(calls, [['git', ['diff', '--cached'], { cwd: '/some/project', timeoutMs: 30_000 }]]);
});

// Issues #92 and #99: kb review writes .kebel/verdict.json itself, so a staged
// copy changed the hash after every review; cards.json and TASKS.md are Kebel's
// own bookkeeping, not code to review.
test('getStagedDiff leaves out Kebel control files, so they neither reach the reviewer nor the hash', async () => {
  const code = section('src/app.js');
  const stdout = [section('.kebel/verdict.json'), code, section('.kebel/cards.json'), section('TASKS.md')].join('');
  const runCapture = async () => ({ stdout, stderr: '' });

  assert.equal(await getStagedDiff({ runCapture, cwd: '/p' }), code);
});

test('getStagedDiff keeps the Kebel config and same-named files elsewhere under review', async () => {
  const stdout = [section('.kebel/kebel.config.json'), section('docs/TASKS.md')].join('');
  const runCapture = async () => ({ stdout, stderr: '' });

  assert.equal(await getStagedDiff({ runCapture, cwd: '/p' }), stdout);
});

// Issue #102: a lockfile is hundreds of thousands of characters no AI can review,
// it overflowed the Windows command line (#91) and made the reviewer judge versions.
test('diffForReviewer hides lockfile contents and names them in one line instead', () => {
  const code = section('src/app.js');
  const diff = [section('package-lock.json', '+huge\n'.repeat(5)), code, section('web/pnpm-lock.yaml')].join('');

  const text = diffForReviewer(diff);

  assert.ok(text.startsWith(code));
  assert.doesNotMatch(text, /huge/);
  assert.match(text, /package-lock\.json, web\/pnpm-lock\.yaml/);
});

test('diffForReviewer returns the diff untouched when no lockfile changed', () => {
  const diff = section('src/app.js');
  assert.equal(diffForReviewer(diff), diff);
});
