import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { unknownRoleNames, describeUnknownRoles } from './roles.js';

const CONFIG_DIR = '.kebel';
const CONFIG_FILE = 'kebel.config.json';

export function configPath(cwd) {
  return path.join(cwd, CONFIG_DIR, CONFIG_FILE);
}

export async function loadConfig(cwd) {
  try {
    const raw = await readFile(configPath(cwd), 'utf8');
    return JSON.parse(raw);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function saveConfig(config, cwd) {
  await mkdir(path.join(cwd, CONFIG_DIR), { recursive: true });
  await writeFile(configPath(cwd), `${JSON.stringify(config, null, 2)}\n`, 'utf8');
}

// An unknown role stops kb with the exact error; the user decides: fix the file or go on without it.
// Reads the raw file on purpose: loadConfig may reject the very roles this has to report.
export async function resolveUnknownRoles({ cwd, isInteractive, askHumanApproval, log }) {
  let raw;
  try {
    raw = JSON.parse(await readFile(configPath(cwd), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    throw error;
  }
  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
  if (!isObject(raw)) throw new Error(`Configuración de Kebel: ${configPath(cwd)} no es un objeto JSON.`);
  if (raw.roles !== undefined && !isObject(raw.roles)) {
    throw new Error(`Configuración de Kebel: en ${configPath(cwd)}, "roles" debe ser un objeto.`);
  }
  const unknown = unknownRoleNames(raw.roles);
  if (unknown.length === 0) return true;
  log(`✗ Kebel no continúa: hay un error en ${configPath(cwd)}`);
  log(`  ${describeUnknownRoles(unknown)}`);
  if (!isInteractive) {
    log('  Corrige el nombre en ese archivo, vuelve a elegir los roles con kb init --reconfigure,');
    log('  o ejecuta kb en una terminal para elegir qué hacer.');
    return false;
  }
  const goOn = await askHumanApproval({
    promptText: '¿Seguir sin ese rol? Se quitará de la configuración. [s/N] (N = parar y arreglarlo tú) ',
  });
  if (!goOn) {
    log('  Kebel se detiene. Corrige el nombre en ese archivo (o usa kb init --reconfigure)');
    log('  y vuelve a ejecutar el comando.');
    return false;
  }
  const roles = Object.fromEntries(Object.entries(raw.roles).filter(([name]) => !unknown.includes(name)));
  await saveConfig({ ...raw, roles }, cwd);
  log(`  Quitado de la configuración: ${unknown.join(', ')}. Kebel sigue.`);
  return true;
}
