import { runCapture as defaultRunCapture } from './exec.js';

const REPO = 'dfosela/kebel';
const MAX_TITLE = 80;

// The repo is public: nothing that identifies the person or their machine leaves it.
function sanitize(text, home) {
  let out = String(text ?? '');
  if (home) {
    for (const variant of new Set([home, home.replaceAll('\\', '/'), home.replaceAll('/', '\\')])) {
      out = out.split(variant).join('~');
    }
  }
  return out
    .replace(/[A-Za-z]:\\Users\\[^\\\s]+/gi, '~')
    .replace(/\/(?:home|Users)\/[^/\s]+/g, '~')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .replace(/\b(?:npm_|gh[pousr]_|github_pat_|sk-|xox[abprs]-)[\w-]{8,}/g, '<token>');
}

export function buildReport({ description, command, error, version, platform, node, home }) {
  const what = sanitize(description, home).trim();
  const firstLine = what.split('\n')[0];
  const title = firstLine.length > MAX_TITLE ? `${firstLine.slice(0, MAX_TITLE - 1)}…` : firstLine;
  const lines = [`**Qué pasó:** ${what}`];
  if (command) lines.push('', `**Comando:** \`${sanitize(command, home)}\``);
  if (error) lines.push('', '**Error:**', '```', sanitize(error, home).trim(), '```');
  lines.push('', '**Entorno:**', `- kebel-code ${version}`, `- ${platform}`, `- Node ${node}`);
  lines.push('', '_Enviado con `kb report` (sin rutas, emails ni tokens)._');
  return { title, body: lines.join('\n') };
}

export function issueUrl({ title, body }) {
  return `https://github.com/${REPO}/issues/new?${new URLSearchParams({ title, body })}`;
}

// gh is a real executable: no shell, and the multi-line body goes through stdin.
export async function publishReport({ title, body }, { runCapture = defaultRunCapture } = {}) {
  const args = ['issue', 'create', '--repo', REPO, '--title', title, '--body-file', '-'];
  const { stdout } = await runCapture('gh', args, { input: body, shell: false, timeoutMs: 60_000 });
  return stdout.trim();
}
