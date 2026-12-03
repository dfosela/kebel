import { hashDiff, getStagedDiff, diffForReviewer } from './diff.js';
import { buildReviewPrompt } from './reviewPrompt.js';
import { buildProviderCall } from './providerArgs.js';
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
}) {
  const config = await loadConfig(cwd);
  const effectiveReviewer = reviewer ?? config?.roles?.reviewer ?? null;
  const coder = reviewer ? null : (config?.roles?.coder ?? null);
  await assertNotOnBaseBranch({ runCapture, cwd, baseBranch: config?.baseBranch });

  const diff = await getStagedDiff({ runCapture, cwd });
  if (!diff.trim()) {
    throw new Error('No hay cambios staged para revisar (git diff --cached está vacío).');
  }
  const diffHash = hashDiff(diff);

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
  const { args, input, shell, readOutput } = buildProviderCall(effectiveReviewer, prompt);

  log?.(`Revisando con ${effectiveReviewer}...`);
  const { stdout } = await runCapture(effectiveReviewer, args, {
    timeoutMs: 180_000,
    cwd,
    shell,
    input,
  });
  const { verdict, reason, securityFinding } = parseVerdict(readOutput(stdout));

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
