// When no hormiga soldado can arbitrate (none configured, or its AI fails), the two
// ants that disagree settle it themselves: the portera turns its rejection into a
// concrete fix and the obrera accepts it (correcting it if needed) or disputes it.
// Kebel never edits code: an accepted fix goes back to the person's AI to apply.
import { runProvider } from './providerArgs.js';
import { extractJsonObjects } from './verdictParser.js';

const lastWith = (raw, isMatch) => extractJsonObjects(raw).findLast(isMatch);
const filled = (value) => typeof value === 'string' && value.trim() !== '';

export function buildFixProposalPrompt({ diff, rejection }) {
  return `Rechazaste este diff (git diff --cached) con este motivo: "${rejection}". No hay árbitro disponible, así que en vez de solo rechazar, propón el arreglo concreto.

La persona que decide puede no ser programadora: explícalo claro y concreto.

Responde ÚNICAMENTE con un JSON exacto de esta forma, sin texto adicional antes ni después:
{"problem": "qué falla exactamente y dónde (archivo:línea)", "why": "por qué es un problema", "fix": "el código corregido, o un diff, que lo resuelve", "explanation": "qué cambia el arreglo"}

Diff rechazado:
${diff}
`;
}

export function buildFixReviewPrompt({ diff, rejection, proposal }) {
  return `Escribiste este diff (git diff --cached). La revisora lo rechazó con este motivo: "${rejection}".
Según ella, falla esto: ${proposal.problem}
Por qué: ${proposal.why}
Propone este arreglo:
${proposal.fix}
Qué cambia: ${proposal.explanation}

Valóralo con objetividad. Si el arreglo es correcto, acéptalo; si le falta algo, corrígelo y devuelve tu versión. Si crees que el diff original ya estaba bien y el arreglo no hace falta, discútelo con un motivo concreto.

Responde ÚNICAMENTE con un JSON exacto de una de estas formas, sin texto adicional:
{"decision": "apply", "reason": "por qué lo aceptas", "fix": "el arreglo final, corregido si hacía falta"}
{"decision": "dispute", "reason": "por qué el diff original ya estaba bien"}

Diff original:
${diff}
`;
}

const PROPOSAL_FIELDS = ['problem', 'why', 'fix', 'explanation'];

export function parseFixProposal(raw) {
  const proposal = lastWith(raw, (c) => PROPOSAL_FIELDS.every((field) => filled(c?.[field])));
  if (!proposal) {
    throw new Error(`La IA no devolvió un arreglo válido: hacen falta ${PROPOSAL_FIELDS.join(', ')}.`);
  }
  return Object.fromEntries(PROPOSAL_FIELDS.map((field) => [field, proposal[field]]));
}

export function parseFixReview(raw) {
  const review = lastWith(raw, (c) => c?.decision === 'apply' || c?.decision === 'dispute');
  const valid = review && filled(review.reason) && (review.decision === 'dispute' || filled(review.fix));
  if (!valid) {
    throw new Error('La obrera no devolvió una valoración válida: "apply" con "fix", o "dispute" con su motivo.');
  }
  return review.decision === 'apply'
    ? { decision: 'apply', reason: review.reason, fix: review.fix }
    : { decision: 'dispute', reason: review.reason };
}

export async function proposeFix({ runCapture, cwd, provider, diff, rejection }) {
  const prompt = buildFixProposalPrompt({ diff, rejection });
  return parseFixProposal(await runProvider({ runCapture, provider, prompt, cwd }));
}

export async function runBackupArbitration({ runCapture, cwd, portera, obrera, diff, rejection, log }) {
  log?.(`Sin hormiga soldado: la portera (${portera}) propone el arreglo...`);
  const proposal = await proposeFix({ runCapture, cwd, provider: portera, diff, rejection });

  log?.(`La obrera (${obrera}) valora el arreglo...`);
  const reviewPrompt = buildFixReviewPrompt({ diff, rejection, proposal });
  const review = parseFixReview(await runProvider({ runCapture, provider: obrera, prompt: reviewPrompt, cwd }));

  return review.decision === 'apply'
    ? { outcome: 'apply', fix: review.fix, reason: review.reason, proposal }
    : { outcome: 'dispute', objection: review.reason, proposal };
}
