import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getProviderInvocation, buildProviderCall, runProvider } from '../src/providerArgs.js';

// Issue #114: a 1.9M-character diff only showed "codex exec exited with code 1".
test('runProvider refuses a prompt over the provider limit before sending it, saying how to split', async () => {
  const runCapture = async () => assert.fail('sent to codex');
  await assert.rejects(
    runProvider({ runCapture, provider: 'codex', prompt: 'x'.repeat(1_048_577) }),
    /demasiado grande para codex: 1\.048\.577 caracteres \(máximo 1\.048\.576\).*Parte el commit/s,
  );
});

test('runProvider returns the answer text and shows the real error when the AI fails', async () => {
  const ok = async () => ({ stdout: 'respuesta', stderr: '' });
  assert.equal(await runProvider({ runCapture: ok, provider: 'claude', prompt: 'p' }), 'respuesta');

  const failing = async () => {
    throw Object.assign(new Error('codex exec exited with code 1'), { stderr: 'banner\nturn/start failed: input_too_large\n' });
  };
  await assert.rejects(runProvider({ runCapture: failing, provider: 'codex', prompt: 'p' }), /codex falló: turn\/start failed: input_too_large/);
});

test('claude/codex/gemini take the prompt via stdin through a .cmd shim, needing a shell to launch it on Windows', () => {
  for (const provider of ['claude', 'codex', 'gemini']) {
    const call = buildProviderCall(provider, 'ping', { platform: 'win32' });
    assert.equal(call.input, 'ping');
    assert.equal(call.shell, true);
  }
  assert.deepEqual(getProviderInvocation('claude').baseArgs, ['-p']);
  assert.deepEqual(getProviderInvocation('codex').baseArgs, ['exec']);
});

// Regression coverage for a real audit finding (2026-11-02): claude/codex/
// gemini are only .cmd shims on Windows — on macOS/Linux npm installs them
// as plain shebang executables, which need no shell to launch. Forcing
// shell:true unconditionally there was unnecessary (not a vulnerability by
// itself, but needless attack surface and a platform-inconsistency smell).
test('claude/codex/gemini need no shell outside Windows (npm installs them as plain shebang executables there)', () => {
  for (const provider of ['claude', 'codex', 'gemini']) {
    for (const platform of ['linux', 'darwin']) {
      assert.equal(getProviderInvocation(provider, { platform }).shell, false);
    }
  }
});

// Gemini CLI 0.68 rejects a bare `-p` ("Not enough arguments following: p");
// its -p value is appended to stdin, so a blank one leaves the stdin prompt intact.
test('gemini gets a blank -p value so its CLI accepts the stdin prompt', () => {
  const call = buildProviderCall('gemini', 'ping\nmultiline');
  assert.deepEqual(call.args, ['-p', ' ']);
  assert.equal(call.input, 'ping\nmultiline');
});

// Issue #91: a prompt passed as an argv element hit Windows' ~32k command-line
// limit (spawn ENAMETOOLONG) with big diffs. agy only reads stdin in stream-json.
test('agy gets the prompt on stdin as one stream-json message, never as an argument', () => {
  const prompt = `revisa\n${'x'.repeat(40_000)}`;
  const call = buildProviderCall('agy', prompt);

  assert.deepEqual(call.args.slice(0, 4), ['--input-format', 'stream-json', '--output-format', 'stream-json']);
  assert.equal(call.args.at(-1), '-p=');
  assert.equal(call.shell, false);
  assert.deepEqual(JSON.parse(call.input), { event: 'user', message: { content: prompt } });
});

// kb-agycost-50: low effort caught the same planted bugs (SQL injection, off-by-one,
// missing await) and approved the same good diff, with fewer tokens and a third of the time.
test('agy runs with low effort to spend less quota', () => {
  const { args } = buildProviderCall('agy', 'revisa');
  assert.deepEqual(args.slice(args.indexOf('--effort'), args.indexOf('--effort') + 2), ['--effort', 'low']);
});

test('agy output is read from its result event', () => {
  const stdout = [
    '{"event":"init","init":{}}',
    '{"event":"step_update","step_update":{"text_delta":"{\\"verdict\\""}}',
    '{"event":"result","result":{"status":"SUCCESS","response":"{\\"verdict\\": \\"approved\\"}\\n"}}',
  ].join('\n');

  assert.equal(buildProviderCall('agy', 'p').readOutput(stdout), '{"verdict": "approved"}\n');
});

test('agy output fails loudly when agy reports an error or gives no result', () => {
  const { readOutput } = buildProviderCall('agy', 'p');
  const failed = '{"event":"result","result":{"status":"ERROR","response":"","error":"quota exceeded"}}';

  assert.throws(() => readOutput(failed), /quota exceeded/);
  assert.throws(() => readOutput('{"event":"init"}\n'), /agy/);
});

test('the other providers output is used as is', () => {
  assert.equal(buildProviderCall('codex', 'p').readOutput('texto\n'), 'texto\n');
});

test('agy never needs a shell, on any platform', () => {
  for (const platform of ['win32', 'linux', 'darwin']) {
    assert.equal(getProviderInvocation('agy', { platform }).shell, false);
  }
});

test('getProviderInvocation throws for an unknown provider', () => {
  assert.throws(() => getProviderInvocation('nope'), /nope/);
});

test('buildProviderCall puts the prompt on stdin, leaving args as the bare baseArgs, when promptVia is "stdin"', () => {
  const call = buildProviderCall('claude', 'hola', { platform: 'win32' });
  assert.deepEqual(call.args, ['-p']);
  assert.equal(call.input, 'hola');
  assert.equal(call.shell, true);
});
