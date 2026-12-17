import { access, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const SCAFFOLD_FILENAMES = ['AGENTS.md', 'CLAUDE.md'];
export const TASKS_RULES_MARKER = '<!-- kebel:tasks -->';

const TASKS_RULES = `${TASKS_RULES_MARKER}
## Cómo trabajar con las tareas (TASKS.md)

\`TASKS.md\` es la lista de tareas que ve y edita tu usuario; Kebel la sincroniza con sus tarjetas.

1. Con el primer encargo del usuario, divídelo en tareas pequeñas y regístralas en orden con
   \`kb card add "<título claro>" --id <id>\`. Aparecen en TASKS.md.
2. Haz las tareas en el orden de "Pendiente" de TASKS.md. Al empezar una, \`kb card move <id> running\`;
   al terminarla, \`kb card move <id> done\`.
3. Antes de empezar cada tarea, ejecuta \`kb card sync\`: recoge lo que el usuario haya escrito o
   cambiado en TASKS.md. Si lista tareas "por revisar", reescríbelas en TASKS.md con un título claro
   y su id, divide las grandes, ordénalas y vuelve a ejecutar \`kb card sync\`.
4. Si una tarea no está clara, o dudas del orden, pregunta a tu usuario antes de seguir.
5. Si el usuario te pide algo nuevo en el chat, regístralo como tarea con \`kb card add\` y, si no es
   obvio dónde va en el orden, pregúntaselo.
6. Para colocar una tarea en su sitio usa \`--before <id>\` o \`--after <id>\`: en \`kb card add\` al
   crearla, o con \`kb card move <id> --before <id>\` para reordenar una que ya existe.
`;

export const REPORT_RULES_MARKER = '<!-- kebel:report -->';

const REPORT_RULES = `${REPORT_RULES_MARKER}
## Si Kebel falla

Si un comando \`kb\` falla o hace algo raro, díselo a tu usuario y propónle reportarlo con
\`kb report "<qué pasó>" --command "<comando>" --error "<error>"\`. Enseña el reporte sin datos
personales y un enlace para enviarlo. Usa \`--publish\` solo si tu usuario dice que sí: la issue
queda pública en el repo de Kebel.
`;

export const BRANCH_RULES_MARKER = '<!-- kebel:branch -->';

const BRANCH_RULES = `${BRANCH_RULES_MARKER}
## Trabaja siempre en una rama

El commit en la rama base se bloquea. Antes de tocar código, crea una rama para la tarea
(\`git checkout -b <tipo>/<id-de-la-tarea>\`) y lleva los cambios a la rama base con un merge o
una PR. \`kb review --staged\` se niega a revisar en la rama base.
`;

export const LONG_TASKS_RULES_MARKER = '<!-- kebel:long-tasks -->';

// A task left running in the background shows the person nothing: without these
// rules they cannot tell whether it is still working, hung or failed silently.
const LONG_TASKS_RULES = `${LONG_TASKS_RULES_MARKER}
## Tareas largas en segundo plano

Cuando lances algo que tarda (tests e2e, builds, instalaciones) en segundo plano:

1. Di a tu usuario qué lanzas y cuánto tardará como mucho.
2. Ponle siempre un límite de tiempo, para que nunca pueda quedarse colgado.
3. Avisa siempre al terminar, también si falla o se pasa del tiempo: qué ha pasado y qué haces ahora.
4. Si tu usuario pregunta "¿cómo va?", mira la salida y contéstale con lo que veas.
`;

// Each block is appended once to a file the person already had, recognized by its marker.
const RULE_BLOCKS = [
  { marker: BRANCH_RULES_MARKER, text: BRANCH_RULES },
  { marker: TASKS_RULES_MARKER, text: TASKS_RULES },
  { marker: REPORT_RULES_MARKER, text: REPORT_RULES },
  { marker: LONG_TASKS_RULES_MARKER, text: LONG_TASKS_RULES },
];

async function defaultFileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export function buildScaffoldContent({ roles }) {
  return `# Kebel

Este proyecto usa [Kebel](https://github.com/dfosela/kebel) para TDD-first,
revisión cruzada entre IAs y gates de git reales.

## Roles de IA configurados

- obrera: ${roles.obrera ?? '— sin asignar'}
- portera: ${roles.portera ?? '— sin asignar'}
- soldado: ${roles.soldado ?? '— sin asignar'}

## Convenciones

- Antes de cada commit: \`kb review --staged\`. El commit se bloquea sin un
  veredicto aprobado y con el hash del diff intacto.
- Todo archivo en \`src/\` necesita su test correspondiente en \`tests/\`
  antes de commitear — se comprueba automáticamente en el hook de
  pre-commit, no es un subcomando \`kb\` a ejecutar a mano.
- ADRs ligeras en markdown: \`kb adr add/list\`.
- Diagnóstico del setup (incluye login de cada proveedor): \`kb doctor\`.

${RULE_BLOCKS.map(({ text }) => text).join('\n')}`;
}

export async function writeScaffoldFiles({
  roles,
  cwd = process.cwd(),
  fileExists = defaultFileExists,
  writeFileImpl = writeFile,
  readFileImpl = readFile,
}) {
  const content = buildScaffoldContent({ roles });
  return Promise.all(
    SCAFFOLD_FILENAMES.map(async (filename) => {
      const filePath = path.join(cwd, filename);
      if (!(await fileExists(filePath))) {
        await writeFileImpl(filePath, content, 'utf8');
        return { filename, written: true, rulesAdded: false };
      }
      const rulesAdded = await appendMissingRules(filePath, { writeFileImpl, readFileImpl });
      return { filename, written: false, rulesAdded };
    }),
  );
}

// An existing file is the person's: only the rule blocks it lacks are appended.
async function appendMissingRules(filePath, { writeFileImpl = writeFile, readFileImpl = readFile } = {}) {
  const existing = await readFileImpl(filePath, 'utf8');
  const missing = RULE_BLOCKS.filter(({ marker }) => !existing.includes(marker));
  if (missing.length === 0) return false;
  const appended = missing.map(({ text }) => text).join('\n');
  await writeFileImpl(filePath, `${existing.trimEnd()}\n\n${appended}`, 'utf8');
  return true;
}

// After a Kebel update, brings the rules of the AGENTS.md/CLAUDE.md that exist up to date.
// Returns the files that got new rules; never creates a file.
export async function addMissingRules({ cwd = process.cwd() } = {}) {
  const updated = [];
  for (const filename of SCAFFOLD_FILENAMES) {
    const filePath = path.join(cwd, filename);
    if ((await defaultFileExists(filePath)) && (await appendMissingRules(filePath))) updated.push(filename);
  }
  return updated;
}
