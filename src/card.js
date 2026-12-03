import { loadCards, saveCards } from './cardStore.js';
import { syncTasks, writeTasks } from './tasksSync.js';
import { slugify } from './adrFormat.js';

export const CARD_STATUSES = ['pending', 'running', 'done', 'skipped'];

const OPTION_FLAGS = new Map([['--id', 'id'], ['--before', 'before'], ['--after', 'after']]);

export function parseCardAddArgs(args) {
  const result = { title: '', id: '', before: '', after: '' };
  const titleParts = [];
  let i = 0;
  while (i < args.length) {
    const option = OPTION_FLAGS.get(args[i]);
    if (option) {
      result[option] = args[i + 1] ?? '';
      i += 2;
      continue;
    }
    titleParts.push(args[i]);
    i += 1;
  }
  result.title = titleParts.join(' ');
  return result;
}

// Puts `card` right before or after the card `before`/`after`; with neither, at the end.
function placeCard(cards, card, { before, after, required = false }) {
  if (before && after) throw new Error('Usa --before o --after, no los dos a la vez.');
  const reference = before || after;
  if (!reference) {
    if (required) throw new Error('Indica dónde va con --before o --after <id>.');
    return [...cards, card];
  }
  if (reference === card.id) throw new Error('Una card no se puede colocar respecto a sí misma.');
  const index = cards.findIndex((other) => other.id === reference);
  if (index === -1) throw new Error(`No existe ninguna card con id "${reference}".`);
  const at = before ? index : index + 1;
  return [...cards.slice(0, at), card, ...cards.slice(at)];
}

export async function addCard({ title, id, before, after, cwd = process.cwd(), now = () => new Date() }) {
  await syncTasks({ cwd, now });
  const cards = await loadCards(cwd);
  const cardId = id || slugify(title);
  if (!cardId) {
    throw new Error('No se pudo derivar un id de la card a partir del título. Usa --id para darle uno explícito.');
  }
  if (cards.some((card) => card.id === cardId)) {
    throw new Error(`Ya existe una card con id "${cardId}".`);
  }
  const card = { id: cardId, title, status: 'pending', createdAt: now().toISOString() };
  await saveCards(placeCard(cards, card, { before, after }), cwd);
  await writeTasks({ cwd });
  return card;
}

// Deleting from the cards and re-rendering TASKS.md removes its line too, so a
// later sync has nothing to bring back.
export async function removeCard({ id, cwd = process.cwd() }) {
  await syncTasks({ cwd });
  const cards = await loadCards(cwd);
  if (!cards.some((card) => card.id === id)) throw new Error(`No existe ninguna card con id "${id}".`);
  await saveCards(cards.filter((card) => card.id !== id), cwd);
  await writeTasks({ cwd });
}

// Starts the list over: no cards, and a TASKS.md with only its empty sections.
export async function resetCards({ cwd = process.cwd() } = {}) {
  await saveCards([], cwd);
  await writeTasks({ cwd });
}

export async function reorderCard({ id, before, after, cwd = process.cwd() }) {
  await syncTasks({ cwd });
  const cards = await loadCards(cwd);
  const card = cards.find((other) => other.id === id);
  if (!card) throw new Error(`No existe ninguna card con id "${id}".`);
  const rest = cards.filter((other) => other.id !== id);
  await saveCards(placeCard(rest, card, { before, after, required: true }), cwd);
  await writeTasks({ cwd });
  return card;
}

export async function listCards({ cwd = process.cwd() } = {}) {
  const { cards } = await syncTasks({ cwd });
  return cards;
}

export async function moveCard({ id, status, cwd = process.cwd() }) {
  if (!CARD_STATUSES.includes(status)) {
    throw new Error(`Estado desconocido "${status}". Usa uno de: ${CARD_STATUSES.join(', ')}.`);
  }
  await syncTasks({ cwd });
  const cards = await loadCards(cwd);
  const index = cards.findIndex((card) => card.id === id);
  if (index === -1) {
    throw new Error(`No existe ninguna card con id "${id}".`);
  }
  const updated = { ...cards[index], status };
  const next = [...cards];
  next[index] = updated;
  await saveCards(next, cwd);
  await writeTasks({ cwd });
  return updated;
}
