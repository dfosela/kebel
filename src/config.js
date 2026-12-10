import { checkProvider as defaultCheckProvider } from './doctor.js';

// Order = proposal order in kb init. Gemini CLI goes last: Google no longer serves it to
// personal accounts, so agy is the third AI most users can actually log into.
export const KNOWN_PROVIDERS = ['claude', 'codex', 'agy', 'gemini'];

export async function detectProviders({ run, runCapture, checkProvider = defaultCheckProvider }) {
  const results = await Promise.all(
    KNOWN_PROVIDERS.map(async (name) => {
      const { ok } = await checkProvider({ provider: name, run, runCapture });
      return ok ? name : null;
    }),
  );
  return results.filter(Boolean);
}

export function assignRoles(available) {
  const [obrera = null, portera = null, soldado = null] = available;
  const warnings = [];
  if (!obrera) {
    warnings.push('Ninguna IA disponible para la hormiga obrera.');
  }
  if (!portera) {
    warnings.push(
      'Ninguna segunda IA para la hormiga portera: la revisión cruzada no funcionará hasta conectar otra IA.',
    );
  }
  if (!soldado) {
    warnings.push(
      'Ninguna tercera IA para la hormiga soldado: no habrá desempate hasta conectar una tercera IA.',
    );
  }
  return { obrera, portera, soldado, warnings };
}
