const EXTENSIONS = ['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs'];
const SOURCE_PATTERN = new RegExp(`^src/(.+)\\.(${EXTENSIONS.join('|')})$`);

function parseSource(sourceFile) {
  const normalized = sourceFile.replace(/\\/g, '/');
  if (normalized.endsWith('.d.ts')) return null; // type declarations have no behavior to test
  const match = SOURCE_PATTERN.exec(normalized);
  return match && { base: match[1], ext: match[2] };
}

export function expectedTestPath(sourceFile) {
  const source = parseSource(sourceFile);
  return source && `tests/${source.base}.test.${source.ext}`;
}

// A test in any supported extension counts (src/Button.jsx ↔ tests/Button.test.js).
const hasAnyTest = (sourceFile, testFileExists) =>
  EXTENSIONS.some((ext) => testFileExists(`tests/${parseSource(sourceFile).base}.test.${ext}`));

export function evaluateTddCheck({ files, testFileExists }) {
  const missing = files
    .map((source) => ({ source, expectedTest: expectedTestPath(source) }))
    .filter(({ source, expectedTest }) => expectedTest && !hasAnyTest(source, testFileExists));

  if (missing.length > 0) {
    const list = missing.map(({ source, expectedTest }) => `  - ${source} → falta ${expectedTest}`).join('\n');
    return {
      ok: false,
      reason: `TDD-first: hay código sin test correspondiente.\n${list}`,
    };
  }
  return { ok: true };
}

export async function checkTddGate({ runCapture, cwd = process.cwd(), fileExists }) {
  const { stdout: changedOut } = await runCapture(
    'git',
    ['diff', '--cached', '--name-only', '--diff-filter=ACMR'],
    { cwd, timeoutMs: 10_000 },
  );
  const files = changedOut.split('\n').map((f) => f.trim()).filter(Boolean);

  let testFileExists = fileExists;
  if (!testFileExists) {
    const { stdout: trackedOut } = await runCapture('git', ['ls-files'], { cwd, timeoutMs: 10_000 });
    const tracked = new Set(trackedOut.split('\n').map((f) => f.trim()).filter(Boolean));
    testFileExists = (relativePath) => tracked.has(relativePath);
  }

  return evaluateTddCheck({ files, testFileExists });
}
