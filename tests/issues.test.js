import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listOpenIssues, formatIssues } from '../src/issues.js';

test('listOpenIssues asks gh for the open issues of dfosela/kebel, without a shell', async () => {
  const calls = [];
  const runCapture = async (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    return { stdout: '[{"number":12,"title":"init se cuelga","createdAt":"2026-12-01T09:00:00Z"}]', stderr: '' };
  };
  const issues = await listOpenIssues({ runCapture });
  assert.deepEqual(issues, [{ number: 12, title: 'init se cuelga', createdAt: '2026-12-01T09:00:00Z' }]);
  assert.equal(calls[0].cmd, 'gh');
  assert.deepEqual(calls[0].args.slice(0, 5), ['issue', 'list', '--repo', 'dfosela/kebel', '--state']);
  assert.ok(calls[0].args.includes('--json'));
  assert.equal(calls[0].opts.shell, false);
});

test('formatIssues says how many there are and lists number, title and date', () => {
  const lines = formatIssues([
    { number: 12, title: 'init se cuelga', createdAt: '2026-12-01T09:00:00Z' },
    { number: 9, title: 'Gemini no detectado', createdAt: '2026-11-28T18:30:00Z' },
  ]);
  assert.match(lines[0], /Hay 2 issues abiertas en dfosela\/kebel/);
  assert.match(lines[1], /#12 init se cuelga \(2026-12-01\)/);
  assert.match(lines[2], /#9 Gemini no detectado \(2026-11-28\)/);
  assert.match(lines.at(-1), /https:\/\/github\.com\/dfosela\/kebel\/issues/);
});

test('formatIssues uses the singular for one issue and says so plainly when there are none', () => {
  assert.match(formatIssues([{ number: 1, title: 'x', createdAt: '2026-12-01T00:00:00Z' }])[0], /Hay 1 issue abierta/);
  assert.deepEqual(formatIssues([]), ['No hay issues abiertas en dfosela/kebel.']);
});
