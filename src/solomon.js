import { hashDiff, getStagedDiff, diffForReviewer } from './diff.js';
import { buildSolomonPrompt } from './solomonPrompt.js';
import { runProvider } from './providerArgs.js';
import { parseVerdict } from './verdictParser.js';
import { loadVerdict, saveVerdict } from './verdictStore.js';
import { loadConfig } from './kebelConfig.js';
import { runBackupArbitration, proposeFix } from './backupArbiter.js';
import { askHumanApproval as defaultAskHumanApproval } from './humanApproval.js';

const indent = (code) => code.split('\n').map((line) => `  ${line}`).join('\n');

// What fails, why, and Kebel's solution: what the user needs to decide.
const explainProposal = (proposal, by) =>
  [
    `Qué falla: ${proposal.problem}`,
    `Por qué: ${proposal.why}`,
    `Solución que propone Kebel (${by}):`,
    indent(proposal.fix),
    `  Qué cambia: ${proposal.explanation}`,
  ].join('\n');

// What the AIs proposed, told so the user can decide: { story, fix }.
async function proposeWithoutSoldado({ portera, obrera, runCapture, cwd, diff, rejection, log }) {
  if (!portera) {
    log?.(`Sin hormiga soldado ni portera: la obrera (${obrera}) propone el arreglo...`);
    const proposal = await proposeFix({ runCapture, cwd, provider: obrera, diff, rejection });
    const warning = `Solo hay una IA (${obrera}), y es la que escribió el código: tómate su propuesta con cautela.`;
    return { story: `${warning}\n${explainProposal(proposal, obrera)}`, fix: proposal.fix };
  }
  const result = await runBackupArbitration({ runCapture, cwd, portera, obrera, diff, rejection, log });
  const proposed = explainProposal(result.proposal, portera);
  if (result.outcome === 'apply') {
    const corrected = result.fix === result.proposal.fix ? '' : ` La deja así:\n${indent(result.fix)}`;
    const story = `${proposed}\nLa obrera (${obrera}) está de acuerdo: ${result.reason}.${corrected}`;
    return { story, fix: result.fix };
  }
  const story = `${proposed}\nLa obrera (${obrera}) no está de acuerdo: ${result.objection}`;
  return { story, fix: result.proposal.fix };
}

// No soldado could arbitrate: the other AIs propose a fix, and the user always has the last word.
async function settleWithoutSoldado({ config, runCapture, cwd, diff, rejection, log, isInteractive, askHumanApproval }) {
  const portera = config?.roles?.portera ?? null;
  const obrera = config?.roles?.obrera;
  if (!obrera) {
    throw new Error(
      'No hay ninguna hormiga soldado disponible, y el desempate de reserva necesita al menos una IA configurada. Elige las IAs con "kb init --reconfigure".',
    );
  }
  const { story, fix } = await proposeWithoutSoldado({ portera, obrera, runCapture, cwd, diff, rejection, log });
  log?.(`\nNo hay hormiga soldado: decides tú.\n${story}\n`);
  const applyFix = `Aplica el arreglo y vuelve a ejecutar "kb review --staged":\n${fix}`;
  if (!isInteractive) {
    const reason = `No hay hormiga soldado: le toca decidir a tu usuario. Cuéntale esto y, si aprueba el cambio tal como está, que ejecute "kb soldado" en su terminal. Si no, ${applyFix}\n${story}`;
    return { reviewer: portera ?? obrera, verdict: 'rejected', reason, backupArbiter: true };
  }
  const approved = await askHumanApproval({ promptText: '¿Apruebas el cambio tal como está, sin el arreglo? [s/N] ' });
  const reason = approved ? `Lo aprobaste tú, tal como está.\n${story}` : `No lo aprobaste. ${applyFix}`;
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
