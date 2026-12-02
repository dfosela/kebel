import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, issueUrl, publishReport } from '../src/report.js';

const env = { version: '0.5.0', platform: 'win32-x64', node: 'v24.13.1', home: 'C:\\Users\\ana' };

test('buildReport includes what is needed to reproduce: version, system, node, command and error', () => {
  const { title, body } = buildReport({
    description: 'kb init se cuelga',
    command: 'kb init --reconfigure',
    error: 'Error: timeout',
    ...env,
  });
  assert.equal(title, 'kb init se cuelga');
  assert.match(body, /kb init se cuelga/);
  assert.match(body, /\*\*Comando:\*\* `kb init --reconfigure`/);
  assert.match(body, /Error: timeout/);
  assert.match(body, /kebel-code 0\.5\.0/);
  assert.match(body, /win32-x64/);
  assert.match(body, /Node v24\.13\.1/);
});

test('buildReport removes personal data: home paths, emails and token-looking strings', () => {
  const fakeEmail = ['ana', 'example.com'].join('@');
  const fakeNpm = `npm_${'x'.repeat(16)}`;
  const fakeGh = `ghp_${'y'.repeat(16)}`;
  const { title, body } = buildReport({
    description: `falla en C:\\Users\\ana\\proyectos\\web, avisar a ${fakeEmail}`,
    error: `at /home/ana/x.js token ${fakeNpm} y ${fakeGh}`,
    ...env,
    home: '/home/ana',
  });
  const all = `${title}\n${body}`;
  assert.doesNotMatch(all, /ana/);
  assert.doesNotMatch(all, /npm_x/);
  assert.doesNotMatch(all, /ghp_y/);
  assert.match(all, /<email>/);
  assert.match(all, /<token>/);
});

test('buildReport keeps a long description out of the title', () => {
  const { title } = buildReport({ description: 'x'.repeat(200), ...env });
  assert.ok(title.length <= 80);
});

test('issueUrl opens a prefilled new issue on dfosela/kebel', () => {
  const url = issueUrl({ title: 'Falla init', body: 'línea 1\nlínea 2' });
  assert.match(url, /^https:\/\/github\.com\/dfosela\/kebel\/issues\/new\?/);
  const params = new URL(url).searchParams;
  assert.equal(params.get('title'), 'Falla init');
  assert.equal(params.get('body'), 'línea 1\nlínea 2');
});

test('publishReport creates the issue with gh, body through stdin and no shell', async () => {
  const calls = [];
  const runCapture = async (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    return { stdout: 'https://github.com/dfosela/kebel/issues/7\n', stderr: '' };
  };
  const url = await publishReport({ title: 'Falla', body: 'a\nb' }, { runCapture });
  assert.equal(url, 'https://github.com/dfosela/kebel/issues/7');
  assert.deepEqual(calls[0].args, ['issue', 'create', '--repo', 'dfosela/kebel', '--title', 'Falla', '--body-file', '-']);
  assert.equal(calls[0].cmd, 'gh');
  assert.equal(calls[0].opts.input, 'a\nb');
  assert.equal(calls[0].opts.shell, false);
});
