import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProgress } from '../src/progress.js';

// A fake clock and timer: `tick(ms)` moves time forward and fires the interval.
const fakeTime = () => {
  let now = 0;
  let callback = null;
  return {
    clock: () => now,
    setIntervalFn: (fn) => {
      callback = fn;
      return 1;
    },
    clearIntervalFn: () => {
      callback = null;
    },
    tick: (ms) => {
      now += ms;
      callback?.();
    },
    running: () => callback !== null,
  };
};

test('in a terminal the waiting line updates its seconds and ends as done', async () => {
  const time = fakeTime();
  let screen = '';
  const progress = createProgress({ write: (text) => (screen += text), isInteractive: true, ...time });
  const result = await progress('Revisando con codex', async () => {
    time.tick(1000);
    time.tick(11_000);
    return 'veredicto';
  });
  assert.equal(result, 'veredicto');
  // Each redraw goes back to the line start and erases it (\r + ESC[K).
  assert.match(screen, /\r\x1b\[KRevisando con codex… 0 s/);
  assert.match(screen, /\r\x1b\[KRevisando con codex… 12 s/);
  assert.match(screen, /\r\x1b\[KRevisando con codex… listo \(12 s\)\n$/);
  assert.equal(time.running(), false);
});

test('in a terminal a failure ends the line as failed and the error still surfaces', async () => {
  const time = fakeTime();
  let screen = '';
  const progress = createProgress({ write: (text) => (screen += text), isInteractive: true, ...time });
  await assert.rejects(
    progress('Revisando con codex', async () => {
      time.tick(3000);
      throw new Error('sin cuota');
    }),
    /sin cuota/,
  );
  assert.match(screen, /Revisando con codex… falló \(3 s\)\n$/);
  assert.equal(time.running(), false);
});

test('without a terminal there is nothing to redraw: one plain line, no timer', async () => {
  const time = fakeTime();
  let screen = '';
  const progress = createProgress({ write: (text) => (screen += text), isInteractive: false, ...time });
  assert.equal(await progress('Revisando con codex', async () => 'ok'), 'ok');
  assert.equal(screen, 'Revisando con codex...\n');
  assert.equal(time.running(), false);
});
