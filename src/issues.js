import { runCapture as defaultRunCapture } from './exec.js';

const REPO = 'dfosela/kebel';
export const ISSUES_URL = `https://github.com/${REPO}/issues`;

export async function listOpenIssues({ runCapture = defaultRunCapture } = {}) {
  const args = ['issue', 'list', '--repo', REPO, '--state', 'open', '--json', 'number,title,createdAt', '--limit', '100'];
  const { stdout } = await runCapture('gh', args, { shell: false, timeoutMs: 30_000 });
  return JSON.parse(stdout);
}

export function formatIssues(issues) {
  if (issues.length === 0) return [`No hay issues abiertas en ${REPO}.`];
  const count = issues.length === 1 ? 'Hay 1 issue abierta' : `Hay ${issues.length} issues abiertas`;
  return [
    `${count} en ${REPO}:`,
    ...issues.map(({ number, title, createdAt }) => `  #${number} ${title} (${createdAt.slice(0, 10)})`),
    `Verlas en GitHub: ${ISSUES_URL}`,
  ];
}
