import { hashDiff, getStagedDiff, diffForReviewer, countAddedCodeLines } from './diff.js';
import { buildReviewPrompt } from './reviewPrompt.js';
import { runProvider } from './providerArgs.js';
import { parseVerdict } from './verdictParser.js';
import { saveVerdict } from './verdictStore.js';
import { loadConfig } from './kebelConfig.js';
import { runProjectTests as defaultRunProjectTests } from './projectTests.js';
import { summarizeDiff as defaultSummarizeDiff } from './diffSummary.js';
import { askHumanApproval as defaultAskHumanApproval } from './humanApproval.js';

async function reviewAsHuman({
  diff,
  diffHash,
  coder,
  runCapture,
  cwd,
  log,
  runProjectTests,
  summarizeDiff,
  askHumanApproval,
}) {
  const testResult = await runProjectTests({ runCapture, cwd });
  if (!testResult.ok) {
    const record = {
      diffHash,
      reviewer: 'human',
      verdict: 'rejected',
      reason: testResult.reason,
      securityFinding: false,
      reviewedAt: new Date().toISOString(),
    };
    await saveVerdict(record, cwd);
    return record;
  }

  let summary = '(no se pudo generar un resumen automático)';
  if (coder) {
    try {
      summary = await summarizeDiff({ runCapture, cwd, provider: coder, diff: diffForReviewer(diff) });
    } catch {
      // un resumen fallido nunca bloquea el criterio del humano: sigue adelante con el aviso por defecto
    }
  }

  log?.(`\nTests: ✓ pasan.\n\nResumen del diff (generado por ${coder}):\n${summary}\n`);
  const approved = await askHumanApproval({ promptText: '¿Apruebas este commit? [s/N] ' });

  const record = {
    diffHash,
    reviewer: 'human',
    verdict: approved ? 'approved' : 'rejected',
    reason: approved
      ? `Aprobado manualmente por el usuario (sin segundo proveedor de IA disponible). Resumen: ${summary}`
      : 'El usuario no aprobó el commit.',
    securityFinding: false,
    reviewedAt: new Date().toISOString(),
  };
  await saveVerdict(record, cwd);
  return record;
}

// A big diff gets a worse review: past this many lines of code (tests apart) the
// user decides whether to review it as is. Like Karajan, an oversized diff is split
// or the person says yes; the AI cannot wave it through on its own.
const MAX_REVIEW_LINES = 250;

async function confirmSize({ diff, log, isInteractive, askHumanApproval }) {
  const lines = countAddedCodeLines(diff);
  if (lines <= MAX_REVIEW_LINES) return;
  const warning = `Este cambio es grande: ${lines} líneas de código añadidas (sin contar tests), y el máximo recomendado son ${MAX_REVIEW_LINES}. Pártelo en PRs más pequeñas: se revisan mejor.`;
  if (!isInteractive) {
    throw new Error(
      `${warning} Si tu usuario quiere revisarlo así igualmente, pídele que ejecute "kb review --staged" en su terminal.`,
    );
  }
  log?.(warning);
  if (!(await askHumanApproval({ promptText: '¿Revisarlo igualmente? [s/N] ' }))) {
    throw new Error('Revisión cancelada: parte el cambio en PRs más pequeñas y revisa cada una.');
  }
}

// The commit is blocked on the base branch anyway (gitGate.js): say so before
// spending tests and tokens on a review that cannot lead to a commit (#94).
async function assertNotOnBaseBranch({ runCapture, cwd, baseBranch }) {
  if (!baseBranch) return;
  // symbolic-ref only fails on a detached HEAD, which is not on any branch.
  const branch = await runCapture('git', ['symbolic-ref', '--short', 'HEAD'], { cwd, timeoutMs: 10_000 })
    .then(({ stdout }) => stdout.trim(), () => null);
  if (branch === baseBranch) {
    throw new Error(
      `Estás en la rama base "${baseBranch}" y ahí el commit se bloquea. Crea una rama antes de revisar: git checkout -b <tipo>/<tarea>`,
    );
  }
}

export async function reviewStaged({
  runCapture,
  cwd = process.cwd(),
  reviewer,
  log,
  runProjectTests = defaultRunProjectTests,
  summarizeDiff = defaultSummarizeDiff,
  askHumanApproval = defaultAskHumanApproval,
  isInteractive = false,
  // The CLI passes a live progress line; by default the wait is just announced.
  progress = async (label, task) => {
    log?.(`${label}...`);
    return task();
  },
}) {
  const config = await loadConfig(cwd);
  const effectiveReviewer = reviewer ?? config?.roles?.portera ?? null;
  const coder = reviewer ? null : (config?.roles?.obrera ?? null);
  await assertNotOnBaseBranch({ runCapture, cwd, baseBranch: config?.baseBranch });

  const diff = await getStagedDiff({ runCapture, cwd });
  if (!diff.trim()) {
    throw new Error('No hay cambios staged para revisar (git diff --cached está vacío).');
  }
  const diffHash = hashDiff(diff);
  await confirmSize({ diff, log, isInteractive, askHumanApproval });

  if (!effectiveReviewer) {
    log?.('No hay un segundo proveedor de IA logado — pidiendo aprobación manual.');
    return reviewAsHuman({
      diff,
      diffHash,
      coder,
      runCapture,
      cwd,
      log,
      runProjectTests,
      summarizeDiff,
      askHumanApproval,
    });
  }

  // The tests run first: a failing suite is rejected without spending tokens,
  // and the reviewer is told the result so it does not guess it (#96).
  const tests = await runProjectTests({ runCapture, cwd });
  if (tests.ran && !tests.ok) {
    const record = {
      diffHash,
      reviewer: effectiveReviewer,
      verdict: 'rejected',
      reason: tests.reason,
      securityFinding: false,
      reviewedAt: new Date().toISOString(),
    };
    await saveVerdict(record, cwd);
    return record;
  }
  const testsNote = tests.ran
    ? 'Los tests del proyecto pasan (npm test), ya comprobado antes de esta revisión.'
    : 'El proyecto no tiene un script "test": no se ha ejecutado ningún test.';
  const prompt = buildReviewPrompt(diffForReviewer(diff), testsNote);
  const answer = await progress(`Revisando con ${effectiveReviewer}`, () =>
    runProvider({ runCapture, provider: effectiveReviewer, prompt, cwd }),
  );
  const { verdict, reason, securityFinding } = parseVerdict(answer);

  const record = {
    diffHash,
    reviewer: effectiveReviewer,
    verdict,
    reason,
    securityFinding,
    reviewedAt: new Date().toISOString(),
  };
  await saveVerdict(record, cwd);
  return record;
}
