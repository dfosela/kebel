// Tells the user when npm has a newer Kebel, so they update before starting to work.
// Modelled on Karajan's update check: cached, time-boxed, and it never blocks a command.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const PACKAGE = 'kebel-code';
const REGISTRY_LATEST_URL = `https://registry.npmjs.org/${PACKAGE}/latest`;
const CHANGELOG_URL = 'https://github.com/dfosela/kebel/blob/main/CHANGELOG.md';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 3000;
export const DEFAULT_CACHE_PATH = path.join(homedir(), '.kebel', 'update-check.json');

const numeric = (version) => String(version).split(/[.-]/, 3).map((n) => Number.parseInt(n, 10) || 0);

export function isNewerVersion(a, b) {
  const [x, y] = [numeric(a), numeric(b)];
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

async function readCache(cachePath) {
  try {
    return JSON.parse(await readFile(cachePath, 'utf8'));
  } catch {
    return null; // No cache yet, or unreadable: ask npm again.
  }
}

async function fetchLatest(fetchFn) {
  const response = await fetchFn(REGISTRY_LATEST_URL, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`npm respondió ${response.status}`);
  return (await response.json()).version;
}

// { current, latest } when npm has a newer version, otherwise null. An update notice is
// advisory: offline or a registry error must never stop the user's command, so any
// failure reports nothing (as in Karajan).
export async function checkForUpdate({
  currentVersion,
  fetchFn = fetch,
  cachePath = DEFAULT_CACHE_PATH,
  now = Date.now(),
  env = process.env,
}) {
  if (env.KEBEL_NO_UPDATE_CHECK === '1') return null;
  try {
    const cache = await readCache(cachePath);
    let latest = cache?.latest;
    if (!latest || !(now - cache.checkedAt < CACHE_TTL_MS)) {
      latest = await fetchLatest(fetchFn);
      await mkdir(path.dirname(cachePath), { recursive: true });
      await writeFile(cachePath, JSON.stringify({ latest, checkedAt: now }));
    }
    return isNewerVersion(latest, currentVersion) ? { current: currentVersion, latest } : null;
  } catch {
    return null;
  }
}

export const formatUpdateNotice = ({ current, latest }) =>
  [
    '',
    `Hay una versión nueva de Kebel: ${current} → ${latest}. Actualiza antes de empezar a trabajar:`,
    '  npm install -g kebel-code@latest',
    `Qué trae: ${CHANGELOG_URL}`,
    'Si eres una IA: díselo a tu usuario y pregúntale antes de actualizar; nunca actualices por tu cuenta.',
    '',
  ].join('\n');

export async function notifyUpdate({ currentVersion, write, check = checkForUpdate }) {
  const update = await check({ currentVersion });
  if (update) write(`${formatUpdateNotice(update)}\n`);
}
