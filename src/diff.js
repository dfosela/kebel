import { createHash } from 'node:crypto';

export function hashDiff(diffText) {
  return createHash('sha256').update(diffText, 'utf8').digest('hex');
}

// Kebel's own bookkeeping: kb review rewrites verdict.json itself, so it can
// never be part of the diff the verdict is bound to.
const CONTROL_FILES = new Set(['.kebel/verdict.json', '.kebel/cards.json', 'TASKS.md']);
const LOCKFILES = new Set([
  'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock',
  'bun.lockb', 'Cargo.lock', 'poetry.lock', 'uv.lock', 'composer.lock', 'Gemfile.lock', 'go.sum',
]);

function splitByFile(diff) {
  return diff.split(/^(?=diff --git )/m).filter(Boolean).map((text) => ({
    text,
    file: text.match(/^diff --git a\/.+? b\/(.+)$/m)?.[1] ?? null,
  }));
}

const isLockfile = (file) => LOCKFILES.has(file?.split('/').at(-1));

export async function getStagedDiff({ runCapture, cwd }) {
  const { stdout } = await runCapture('git', ['diff', '--cached'], { cwd, timeoutMs: 30_000 });
  return splitByFile(stdout)
    .filter(({ file }) => !CONTROL_FILES.has(file))
    .map(({ text }) => text)
    .join('');
}

// Test files, by folder or by name (as Karajan counts them apart from code).
const isTestFile = (file) => /(^|\/)(tests?|__tests__|e2e|spec)\/|\.(test|spec)\.[a-z]+$/.test(file ?? '');

// Lines of code a diff adds: tests and lockfiles do not count, as they do not make a
// change harder to review the way code does.
export function countAddedCodeLines(diff) {
  return splitByFile(diff)
    .filter(({ file }) => !isTestFile(file) && !isLockfile(file))
    .reduce((total, { text }) => total + text.split('\n').filter((line) => /^\+(?!\+\+ )/.test(line)).length, 0);
}

// What the AI reads: lockfile contents are left out (the verdict hash still
// covers them), named in one line so the reviewer knows they changed.
export function diffForReviewer(diff) {
  const sections = splitByFile(diff);
  const lockfiles = sections.filter(({ file }) => isLockfile(file)).map(({ file }) => file);
  if (lockfiles.length === 0) return diff;
  const code = sections.filter(({ file }) => !isLockfile(file)).map(({ text }) => text).join('');
  return `${code}\n(Lockfiles cambiados, contenido no mostrado: ${lockfiles.join(', ')})\n`;
}
