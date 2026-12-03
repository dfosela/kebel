// How to hand a (potentially multi-line) prompt to each provider's CLI
// without going through cmd.exe's command-line parser, which truncates a
// joined shell:true argument at its first embedded newline on Windows:
//
// - claude/codex/gemini are npm .cmd shims (need a shell to launch at
//   all), but all read the prompt from stdin when none is given as an
//   argv element — so the prompt never touches cmd.exe's parser.
// - agy is a real .exe, spawned without a shell. Its plain print mode only
//   takes the prompt as an argv value, which hit Windows' ~32k command-line
//   limit with big diffs (spawn ENAMETOOLONG), so it gets the prompt on
//   stdin as a stream-json message and answers in stream-json too.
// claude/codex/gemini are .cmd shims only on Windows — npm installs them as
// plain shebang executables on macOS/Linux, which need no shell to launch.
const asIs = (text) => text;

function readAgyResult(stdout) {
  const result = stdout
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line))
    .findLast((message) => message.event === 'result')?.result;
  if (!result) throw new Error('agy terminó sin devolver un resultado.');
  if (result.status !== 'SUCCESS') throw new Error(`agy devolvió un error: ${result.error ?? result.status}`);
  return result.response;
}

const PROVIDERS = {
  claude: { baseArgs: ['-p'], shellOnlyOnWindows: true },
  codex: { baseArgs: ['exec'], shellOnlyOnWindows: true },
  // Gemini CLI rejects a bare `-p`; its value is appended to stdin, so a blank one is neutral.
  gemini: { baseArgs: ['-p', ' '], shellOnlyOnWindows: true },
  agy: {
    baseArgs: ['--input-format', 'stream-json', '--output-format', 'stream-json', '-p='],
    shellOnlyOnWindows: false,
    encodeInput: (prompt) => `${JSON.stringify({ event: 'user', message: { content: prompt } })}\n`,
    readOutput: readAgyResult,
  },
};

export function getProviderInvocation(provider, { platform = process.platform } = {}) {
  const config = PROVIDERS[provider];
  if (!config) {
    throw new Error(`Proveedor de IA desconocido: "${provider}".`);
  }
  const { shellOnlyOnWindows, encodeInput = asIs, readOutput = asIs, baseArgs } = config;
  return { baseArgs, encodeInput, readOutput, shell: shellOnlyOnWindows && platform === 'win32' };
}

// Every provider reads the prompt from stdin; readOutput turns its stdout into the answer text.
export function buildProviderCall(provider, prompt, { platform } = {}) {
  const { baseArgs, encodeInput, readOutput, shell } = getProviderInvocation(provider, { platform });
  return { args: baseArgs, input: encodeInput(prompt), shell, readOutput };
}
