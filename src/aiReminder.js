// Kebel works best with three different AIs, one per ant. When a project has fewer,
// kb reminds the user now and then, until they add one or turn the reminder off.
// It only reads the config: checking each AI's login would spend its quota.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const REMIND_EVERY_MS = 24 * 60 * 60 * 1000;
const WANTED_AIS = 3;
export const DEFAULT_STATE_PATH = path.join(homedir(), '.kebel', 'reminders.json');

async function readState(statePath) {
  let raw;
  try {
    raw = await readFile(statePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`${statePath} no es un JSON válido: bórralo y Kebel lo vuelve a crear.`);
  }
}

async function writeState(statePath, state) {
  await mkdir(path.dirname(statePath), { recursive: true });
  await writeFile(statePath, JSON.stringify(state));
}

const distinctAis = (config) => [...new Set(Object.values(config?.roles ?? {}).filter(Boolean))];

// The reminder text when it is due (and records that it was shown), otherwise null.
export async function aiReminder({ config, statePath = DEFAULT_STATE_PATH, now = Date.now() }) {
  if (!config) return null;
  const ais = distinctAis(config);
  if (ais.length >= WANTED_AIS) return null;
  const state = await readState(statePath);
  if (state.off || now - (state.lastShownAt ?? -Infinity) < REMIND_EVERY_MS) return null;
  await writeState(statePath, { ...state, lastShownAt: now });
  return [
    `Kebel funciona mejor con ${WANTED_AIS} IAs distintas, una por hormiga, y tienes ${ais.length} IAs distintas: ${ais.join(', ')}.`,
    'Para añadir otra, inicia sesión en ella (por ejemplo "agy login" o "codex login") y ejecuta "kb init --reconfigure".',
    'Para no volver a ver este aviso: kb recordar off',
  ].join('\n');
}

export async function setAiReminder({ enabled, statePath = DEFAULT_STATE_PATH }) {
  const state = await readState(statePath);
  await writeState(statePath, { ...state, off: !enabled });
}
