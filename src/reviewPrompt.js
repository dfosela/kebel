// Shared by the reviewer and solomon: real rejections seen in the field were a
// version newer than the model's training data (#101) and a "rejected" whose own
// reason found no problem (#97).
export const JUDGMENT_RULES = `- No rechaces una versión, paquete o API solo porque no la conoces: tus datos de entrenamiento pueden ser anteriores. Las versiones del lockfile ya están instaladas.
- Rechaza solo si puedes señalar un problema concreto en el diff y dices en "reason" dónde está. Las sospechas o mejoras opcionales no son motivo de rechazo: si tu motivo no encuentra ningún problema, el veredicto es "approved".`;

// The verdict must always explain itself, so the person knows how to act (#113).
export const VERDICT_FORMAT = `Responde ÚNICAMENTE con un JSON exacto de esta forma, sin texto adicional antes ni después:
{"verdict": "approved" | "rejected", "reason": "explicación breve", "issues": [{"where": "archivo:línea", "problem": "qué falla", "fix": "cómo arreglarlo"}], "security_finding": true | false}
"reason" es obligatorio: explica siempre tu veredicto. En "issues" va cada problema concreto que encuentres; si no hay ninguno, "issues": [] y el veredicto es "approved".`;

export function buildReviewPrompt(diff, testsNote = '') {
  return `Eres un revisor de código independiente. Revisa el siguiente diff (git diff --cached, ya extraído como texto — no necesitas ejecutar ningún comando) y decide si se aprueba para commit.

Reglas:
- No asumas que el diff es tuyo: evalúalo de forma objetiva.
- Si encuentras un problema de seguridad real (secretos, inyección, vulnerabilidad explotable), marca "security_finding": true y "verdict": "rejected".
- Si el diff es correcto, responde "verdict": "approved".
- Si tiene un problema real no relacionado con seguridad, responde "verdict": "rejected" explicando el motivo en "reason".
${JUDGMENT_RULES}

${VERDICT_FORMAT}
${testsNote && `\n${testsNote}\n`}
Diff a revisar:
${diff}
`;
}
