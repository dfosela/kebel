import { hashDiff, getStagedDiff, diffForReviewer } from './diff.js';
import { buildSolomonPrompt } from './solomonPrompt.js';
import { runProvider } from './providerArgs.js';
import { parseVerdict } from './verdictParser.js';
import { loadVerdict, saveVerdict } from './verdictStore.js';
import { loadConfig } from './kebelConfig.js';

export async function runSolomon({ runCapture, cwd = process.cwd(), solomon, log }) {
  let effectiveSolomon = solomon;
  if (!effectiveSolomon) {
    const config = await loadConfig(cwd);
    effectiveSolomon = config?.roles?.soldado ?? null;
  }
  if (!effectiveSolomon) {
    throw new Error(
      'No hay una hormiga soldado configurada. Elige una con "kb init --reconfigure --roles soldado=<ia>".',
    );
  }

  const previous = await loadVerdict(cwd);
  if (!previous) {
    throw new Error('No hay un veredicto previo que arbitrar. Ejecuta "kb review --staged" primero.');
  }
  if (previous.verdict === 'approved') {
    throw new Error('El veredicto previo ya está aprobado; no hay nada que arbitrar.');
  }
  if (previous.securityFinding) {
    throw new Error(
      `Hallazgo de seguridad: no se puede arbitrar, ni con la hormiga soldado. ${previous.reason}`,
    );
  }

  const diff = await getStagedDiff({ runCapture, cwd });
  if (!diff.trim()) {
    throw new Error('No hay cambios staged para arbitrar (git diff --cached está vacío).');
  }

  const diffHash = hashDiff(diff);
  if (diffHash !== previous.diffHash) {
    throw new Error('El diff staged cambió desde el veredicto original. Vuelve a ejecutar "kb review --staged".');
  }

  const prompt = buildSolomonPrompt({ diff: diffForReviewer(diff), previousReason: previous.reason });
  log?.(`Arbitrando con ${effectiveSolomon}...`);
  const answer = await runProvider({ runCapture, provider: effectiveSolomon, prompt, cwd });
  const { verdict, reason, securityFinding } = parseVerdict(answer);

  const record = {
    diffHash,
    reviewer: effectiveSolomon,
    verdict,
    reason,
    securityFinding,
    solomon: true,
    reviewedAt: new Date().toISOString(),
  };
  await saveVerdict(record, cwd);
  return record;
}
