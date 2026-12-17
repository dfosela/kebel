import { hashDiff, getStagedDiff, diffForReviewer } from './diff.js';
import { buildSolomonPrompt } from './solomonPrompt.js';
import { runProvider } from './providerArgs.js';
import { parseVerdict } from './verdictParser.js';
import { loadVerdict, saveVerdict } from './verdictStore.js';
import { loadConfig } from './kebelConfig.js';
import { negotiateFix, proposeFix } from './backupArbiter.js';
import { promptLine as defaultPromptLine } from './humanApproval.js';

const indent = (code) => code.split('\n').map((line) => `  ${line}`).join('\n');

// What failed, why, and the fix: what the user needs to understand it.
const explainError = ({ problem, why, fix, explanation }, proposedAs) =>
  [`Hubo este error: ${problem}`, `Por qué: ${why}`, `${proposedAs}:`, indent(fix), `  Qué cambia: ${explanation}`].join('\n');

// Each ant introduced with its AI and what it does, so a non-programmer follows who is who.
const ROLE_DUTIES = { portera: 'que revisa el código', obrera: 'que escribió el código' };
const introduce = (role, provider) => `la ${role} (la IA ${provider}, ${ROLE_DUTIES[role]})`;
const capitalize = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;

// Who corrected the first fix into the agreed one, told by the portera.
const describeCorrection = (corrector, fix) => {
  const who = corrector.role === 'portera' ? 'Lo corregí' : `${capitalize(introduce('obrera', corrector.by))} lo corrigió`;
  return `${who} (${corrector.reason}) y lo dejamos así:\n${indent(fix)}`;
};

// The portera tells the user, in first person, the error, its fix and how the talk with the obrera ended.
function porteraStory({ portera, obrera, result }) {
  const { proposal, fix, turns, agreed } = result;
  const opening = `Soy ${introduce('portera', portera)}. ${explainError(proposal, 'Lo señalé y propuse este arreglo')}`;
  const theObrera = capitalize(introduce('obrera', obrera));
  if (!agreed) {
    const objection = turns.findLast((turn) => turn.role === 'obrera').reason;
    return `${opening}\nNo nos pusimos de acuerdo. ${theObrera} dice: ${objection}\nComo revisora, mantengo mi arreglo:\n${indent(fix)}`;
  }
  const corrected = fix === proposal.fix ? '' : `\n${describeCorrection(turns.at(-2), fix)}`;
  return `${opening}${corrected}\n${theObrera} y yo estamos de acuerdo: ${turns.at(-1).reason}`;
}

// The fix the AIs settled on, told so the user understands it: { story, fix }.
async function proposeWithoutSoldado({ portera, obrera, runCapture, cwd, diff, rejection, userNote, log }) {
  if (!portera) {
    log?.(`Sin hormiga soldado ni portera: la obrera (${obrera}) propone el arreglo...`);
    const proposal = await proposeFix({ runCapture, cwd, provider: obrera, diff, rejection, userNote });
    const warning = `Soy ${introduce('obrera', obrera)} y la única IA: tómate mi propuesta con cautela.`;
    return { story: `${warning}\n${explainError(proposal, 'Para arreglarlo, propongo este arreglo')}`, fix: proposal.fix };
  }
  const result = await negotiateFix({ runCapture, cwd, portera, obrera, diff, rejection, userNote, log });
  return { story: porteraStory({ portera, obrera, result }), fix: result.fix };
}

const ACCEPT_PROMPT = '¿Aceptas el arreglo? Pulsa Enter para aceptarlo, o escribe qué corregirías: ';
const accepts = (answer) => /^(|s|si|sí|y|yes)$/i.test(answer.trim());

// The user's correction plus the fix it corrects, for the AIs to redo it.
const correctionNote = (correction, fix) => `${correction}\nEl arreglo anterior era:\n${fix}`;

// Told to the person's AI when nobody can answer in a terminal: it shows the user the
// fix and, with the user's words, either applies it or asks for a corrected one.
const TELL_USER_AI =
  'Enséñale esto a tu usuario tal cual. Si quiere otro arreglo, ejecuta: kb soldado --corrige "<lo que pide tu usuario>".';

// No soldado could arbitrate: the change never passes as it is. The user accepts the fix,
// or corrects it and the AIs redo it, until the user accepts one.
async function settleWithoutSoldado({ config, runCapture, cwd, diff, rejection, log, isInteractive, promptLine, correction }) {
  const portera = config?.roles?.portera ?? null;
  const obrera = config?.roles?.obrera;
  if (!obrera) {
    throw new Error(
      'No hay ninguna hormiga soldado disponible, y el desempate de reserva necesita al menos una IA configurada. Elige las IAs con "kb init --reconfigure".',
    );
  }
  let request = correction;
  let userNote = correction ? correctionNote(correction.text, correction.fix) : undefined;
  for (;;) {
    const proposed = await proposeWithoutSoldado({ portera, obrera, runCapture, cwd, diff, rejection, userNote, log });
    const story = request ? `Corrección que pidió tu usuario: ${request.text}\n${proposed.story}` : proposed.story;
    const settled = (reason) => ({ reviewer: portera ?? obrera, verdict: 'rejected', reason, fix: proposed.fix, backupArbiter: true });
    log?.(`\nNo hay hormiga soldado.\n${story}\n`);
    const applyFix = `vuelve a ejecutar "kb review --staged":\n${proposed.fix}`;
    if (!isInteractive) return settled(`${story}\n${TELL_USER_AI}\nSi lo acepta, aplica el arreglo y ${applyFix}`);
    const answer = await promptLine(ACCEPT_PROMPT);
    if (accepts(answer)) return settled(`${story}\nAceptaste el arreglo. Aplícalo y ${applyFix}`);
    request = { text: answer.trim() };
    userNote = correctionNote(request.text, proposed.fix);
  }
}

// A --corrige run redoes the backup fix stored by the previous kb soldado: { text, fix }.
function correctionFor(correction, previous) {
  if (correction === undefined) return undefined;
  if (!previous.backupArbiter || !previous.fix) {
    throw new Error(
      'No hay un arreglo que corregir: "kb soldado --corrige" solo sirve después de que "kb soldado" proponga uno sin hormiga soldado.',
    );
  }
  const text = correction.trim();
  if (!text) throw new Error('La corrección de "kb soldado --corrige" está vacía: escribe qué quiere cambiar tu usuario.');
  return { text, fix: previous.fix };
}

export async function runSolomon({
  runCapture,
  cwd = process.cwd(),
  solomon,
  log,
  isInteractive = false,
  promptLine = defaultPromptLine,
  correction,
  // The CLI passes a live progress line; by default the wait is just announced.
  progress = async (label, task) => {
    log?.(`${label}...`);
    return task();
  },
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
  // A correction redoes the backup fix: the soldado already failed or is missing, so it is not asked again.
  const userCorrection = correctionFor(correction, previous);
  const answer =
    soldado && !userCorrection
      ? await askSoldado({ soldado, runCapture, cwd, diff, rejection, log, progress })
      : null;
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
        promptLine,
        correction: userCorrection,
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
async function askSoldado({ soldado, runCapture, cwd, diff, rejection, log, progress }) {
  const prompt = buildSolomonPrompt({ diff: diffForReviewer(diff), previousReason: rejection });
  try {
    return await progress(`Arbitrando con ${soldado}`, () => runProvider({ runCapture, provider: soldado, prompt, cwd }));
  } catch (error) {
    log?.(`La hormiga soldado (${soldado}) no está disponible: ${error.message}`);
    return null;
  }
}
