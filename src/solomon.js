import { hashDiff, getStagedDiff, diffForReviewer } from './diff.js';
import { buildSolomonPrompt } from './solomonPrompt.js';
import { runProvider } from './providerArgs.js';
import { parseVerdict } from './verdictParser.js';
import { loadVerdict, saveVerdict } from './verdictStore.js';
import { loadConfig } from './kebelConfig.js';
import { runBackupArbitration } from './backupArbiter.js';
import { askHumanApproval as defaultAskHumanApproval } from './humanApproval.js';

const describeDispute = ({ portera, obrera, rejection, result }) =>
  [
    `La portera (${portera}) rechazó el cambio: ${rejection}`,
    `Propuso este arreglo (${result.proposal.explanation}):`,
    result.proposal.fix,
    `La obrera (${obrera}) no está de acuerdo: ${result.objection}`,
  ].join('\n');

// No soldado could arbitrate: the portera and the obrera settle it, and the user decides if they cannot.
async function settleWithoutSoldado({ config, runCapture, cwd, diff, rejection, log, isInteractive, askHumanApproval }) {
  const portera = config?.roles?.portera;
  const obrera = config?.roles?.obrera;
  if (!portera || !obrera) {
    throw new Error(
      'No hay ninguna hormiga soldado disponible, y el desempate de reserva necesita una portera y una obrera configuradas. Elige una soldado con "kb init --reconfigure --roles soldado=<ia>".',
    );
  }
  const result = await runBackupArbitration({ runCapture, cwd, portera, obrera, diff, rejection, log });
  if (result.outcome === 'apply') {
    const reason = `La portera (${portera}) y la obrera (${obrera}) acordaron este arreglo. Aplícalo y vuelve a ejecutar "kb review --staged":\n${result.fix}\nMotivo de la obrera: ${result.reason}`;
    return { reviewer: portera, verdict: 'rejected', reason, backupArbiter: true };
  }
  const dispute = describeDispute({ portera, obrera, rejection, result });
  log?.(`\nNo hay acuerdo y no hay hormiga soldado: decides tú.\n${dispute}\n`);
  if (!isInteractive) {
    const reason = `No hay acuerdo y no hay hormiga soldado: le toca decidir a tu usuario. Cuéntale esto y, si aprueba el cambio tal como está, que ejecute "kb soldado" en su terminal.\n${dispute}`;
    return { reviewer: portera, verdict: 'rejected', reason, backupArbiter: true };
  }
  const approved = await askHumanApproval({
    promptText: '¿Apruebas el cambio tal como está, sin el arreglo de la portera? [s/N] ',
  });
  const reason = approved
    ? `Lo aprobaste tú: la portera y la obrera no se pusieron de acuerdo.\n${dispute}`
    : `No lo aprobaste. Aplica el arreglo de la portera y vuelve a ejecutar "kb review --staged":\n${result.proposal.fix}`;
  return { reviewer: 'human', verdict: approved ? 'approved' : 'rejected', reason, backupArbiter: true };
}

export async function runSolomon({
  runCapture,
  cwd = process.cwd(),
  solomon,
  log,
  isInteractive = false,
  askHumanApproval = defaultAskHumanApproval,
}) {
  const config = await loadConfig(cwd);
  const soldado = solomon ?? config?.roles?.soldado ?? null;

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

  // A deferred dispute rewrites "reason" with its explanation: arbitrate the original rejection.
  const rejection = previous.originalReason ?? previous.reason;
  const answer = soldado ? await askSoldado({ soldado, runCapture, cwd, diff, rejection, log }) : null;
  const outcome = answer
    ? { reviewer: soldado, ...parseVerdict(answer), solomon: true }
    : await settleWithoutSoldado({
        config,
        runCapture,
        cwd,
        diff: diffForReviewer(diff),
        rejection,
        log,
        isInteractive,
        askHumanApproval,
      });

  const record = {
    diffHash,
    securityFinding: false,
    ...outcome,
    originalReason: rejection,
    reviewedAt: new Date().toISOString(),
  };
  await saveVerdict(record, cwd);
  return record;
}

// The soldado's raw answer, or null when its AI cannot answer (out of quota, no service...).
async function askSoldado({ soldado, runCapture, cwd, diff, rejection, log }) {
  const prompt = buildSolomonPrompt({ diff: diffForReviewer(diff), previousReason: rejection });
  log?.(`Arbitrando con ${soldado}...`);
  try {
    return await runProvider({ runCapture, provider: soldado, prompt, cwd });
  } catch (error) {
    log?.(`La hormiga soldado (${soldado}) no está disponible: ${error.message}`);
    return null;
  }
}
