// A task is only done once its work is committed (KB-RITMO-67): closing it with
// changes still in the tree lets the next task pile on top of them unreviewed.

// Kebel writes these itself on every card command; they are not the task's work.
const BOOKKEEPING = [/^\.kebel\//, /^TASKS\.md$/];
const UNTRACKED = '??';

const pathOf = (line) => line.slice(3);

export async function assertWorkCommitted({ runCapture, cwd }) {
  let stdout;
  try {
    ({ stdout } = await runCapture('git', ['status', '--porcelain'], { cwd, timeoutMs: 10_000 }));
  } catch (error) {
    throw new Error(`No se pudo leer el estado de git para cerrar la tarea: ${error.message}`);
  }
  const pending = stdout
    .split('\n')
    .filter((line) => line.trim() && !line.startsWith(UNTRACKED))
    .map(pathOf)
    .filter((file) => !BOOKKEEPING.some((pattern) => pattern.test(file)));
  if (pending.length === 0) return;
  throw new Error(
    [
      'La tarea no se puede cerrar: hay cambios sin commit.',
      ...pending.map((file) => `  - ${file}`),
      'Revísalos (kb review --staged), haz commit y vuelve a cerrarla.',
    ].join('\n'),
  );
}
