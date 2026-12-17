import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertWorkCommitted } from '../src/closeGuard.js';

const statusOf = (stdout) => async (command, args) => {
  assert.equal(command, 'git');
  assert.deepEqual(args, ['status', '--porcelain']);
  return { stdout, stderr: '' };
};

test('a clean tree lets the task close', async () => {
  await assertWorkCommitted({ runCapture: statusOf(''), cwd: '.' });
});

test('uncommitted tracked changes stop the close and are listed', async () => {
  const runCapture = statusOf(' M src/app.js\nM  src/db.js\n D old.js\n');
  await assert.rejects(assertWorkCommitted({ runCapture, cwd: '.' }), (error) => {
    assert.match(error.message, /sin commit/);
    assert.match(error.message, /src\/app\.js/);
    assert.match(error.message, /src\/db\.js/);
    assert.match(error.message, /old\.js/);
    return true;
  });
});

test("kebel's own bookkeeping files do not block the close", async () => {
  const runCapture = statusOf(' M .kebel/cards.json\n M TASKS.md\n');
  await assertWorkCommitted({ runCapture, cwd: '.' });
});

test('untracked files alone do not block the close here', async () => {
  await assertWorkCommitted({ runCapture: statusOf('?? notes.txt\n'), cwd: '.' });
});

test('outside a git repository the close fails loudly', async () => {
  const runCapture = async () => {
    throw new Error('git status --porcelain exited with code 128');
  };
  await assert.rejects(assertWorkCommitted({ runCapture, cwd: '.' }), /git/);
});
