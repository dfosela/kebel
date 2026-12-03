import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  addCard,
  listCards,
  moveCard,
  reorderCard,
  removeCard,
  resetCards,
  parseCardAddArgs,
  CARD_STATUSES,
} from '../src/card.js';

async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'kebel-card-'));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('addCard derives the id from the title when none is given and defaults to pending', async () => {
  await withTempDir(async (cwd) => {
    const card = await addCard({ title: 'kb doctor', cwd, now: () => new Date('2026-08-18T00:00:00Z') });

    assert.equal(card.id, 'kb-doctor');
    assert.equal(card.status, 'pending');
    assert.equal(card.createdAt, '2026-08-18T00:00:00.000Z');
  });
});

test('card commands first pick up hand edits in TASKS.md, then leave it up to date', async () => {
  await withTempDir(async (cwd) => {
    await addCard({ title: 'Login', id: 'login', cwd });
    const file = path.join(cwd, 'TASKS.md');
    await writeFile(file, (await readFile(file, 'utf8')).replace('Login', 'Login con Google'));

    await addCard({ title: 'Perfil', id: 'perfil', cwd });
    await moveCard({ id: 'login', status: 'running', cwd });

    const text = await readFile(file, 'utf8');
    assert.match(text, /## En curso\n- \[ \] `login` — Login con Google\n/);
    assert.match(text, /## Pendiente\n- \[ \] `perfil` — Perfil\n/);
    assert.deepEqual((await listCards({ cwd })).map(({ id }) => id), ['login', 'perfil']);
  });
});

test('addCard uses an explicit id when given', async () => {
  await withTempDir(async (cwd) => {
    const card = await addCard({ title: 'kb doctor', id: 'doctor', cwd });
    assert.equal(card.id, 'doctor');
  });
});

test('addCard throws when the title has no usable characters and no id was given', async () => {
  await withTempDir(async (cwd) => {
    await assert.rejects(addCard({ title: '???', cwd }), /id/i);
  });
});

test('addCard throws when the id already exists', async () => {
  await withTempDir(async (cwd) => {
    await addCard({ title: 'kb doctor', id: 'doctor', cwd });
    await assert.rejects(addCard({ title: 'kb doctor otra vez', id: 'doctor', cwd }), /ya existe/i);
  });
});

test('listCards returns every added card in insertion order', async () => {
  await withTempDir(async (cwd) => {
    await addCard({ title: 'First', id: 'first', cwd });
    await addCard({ title: 'Second', id: 'second', cwd });

    const cards = await listCards({ cwd });

    assert.deepEqual(cards.map((card) => card.id), ['first', 'second']);
  });
});

test('moveCard updates the status of an existing card', async () => {
  await withTempDir(async (cwd) => {
    await addCard({ title: 'kb doctor', id: 'doctor', cwd });

    const updated = await moveCard({ id: 'doctor', status: 'running', cwd });

    assert.equal(updated.status, 'running');
    const [card] = await listCards({ cwd });
    assert.equal(card.status, 'running');
  });
});

test('moveCard throws for an unknown status', async () => {
  await withTempDir(async (cwd) => {
    await addCard({ title: 'kb doctor', id: 'doctor', cwd });
    await assert.rejects(moveCard({ id: 'doctor', status: 'bogus', cwd }), /estado/i);
  });
});

test('moveCard throws when the card id does not exist', async () => {
  await withTempDir(async (cwd) => {
    await assert.rejects(moveCard({ id: 'missing', status: 'done', cwd }), /no existe/i);
  });
});

test('CARD_STATUSES lists the valid lifecycle values', () => {
  assert.deepEqual(CARD_STATUSES, ['pending', 'running', 'done', 'skipped']);
});

test('parseCardAddArgs separates --id from the title', () => {
  const result = parseCardAddArgs(['kb', 'doctor', '--id', 'kb-doctor']);
  assert.equal(result.title, 'kb doctor');
  assert.equal(result.id, 'kb-doctor');
});

test('parseCardAddArgs defaults id to empty when not given', () => {
  const result = parseCardAddArgs(['kb', 'doctor']);
  assert.equal(result.title, 'kb doctor');
  assert.equal(result.id, '');
});

// Issue #98: a task found mid-project could only go to the end of Pendiente.
const ids = async (cwd) => (await listCards({ cwd })).map((card) => card.id);

test('addCard places the new card before or after another one', async () => {
  await withTempDir(async (cwd) => {
    await addCard({ title: 'a', cwd });
    await addCard({ title: 'c', cwd });
    await addCard({ title: 'b', cwd, before: 'c' });
    await addCard({ title: 'd', cwd, after: 'c' });
    assert.deepEqual(await ids(cwd), ['a', 'b', 'c', 'd']);
  });
});

test('reorderCard moves a card before or after another one without changing its status', async () => {
  await withTempDir(async (cwd) => {
    // TASKS.md groups cards by status: the order that matters is within Pendiente.
    for (const title of ['a', 'b', 'c']) await addCard({ title, cwd });

    await reorderCard({ id: 'c', before: 'a', cwd });
    assert.deepEqual(await ids(cwd), ['c', 'a', 'b']);
    await reorderCard({ id: 'c', after: 'b', cwd });
    assert.deepEqual(await ids(cwd), ['a', 'b', 'c']);
    assert.ok((await listCards({ cwd })).every((card) => card.status === 'pending'));
  });
});

test('placing a card fails clearly with an unknown reference, both options, or itself', async () => {
  await withTempDir(async (cwd) => {
    await addCard({ title: 'a', cwd });
    await assert.rejects(addCard({ title: 'b', cwd, before: 'zzz' }), /zzz/);
    await assert.rejects(addCard({ title: 'b', cwd, before: 'a', after: 'a' }), /--before o --after/);
    await assert.rejects(reorderCard({ id: 'a', before: 'a', cwd }), /sí misma/);
    await assert.rejects(reorderCard({ id: 'a', cwd }), /--before o --after/);
  });
});

test('parseCardAddArgs reads --before and --after', () => {
  assert.deepEqual(parseCardAddArgs(['x', 'y', '--before', 'b']), { title: 'x y', id: '', before: 'b', after: '' });
  assert.deepEqual(parseCardAddArgs(['x', '--after', 'a', '--id', 'i']), { title: 'x', id: 'i', before: '', after: 'a' });
});

// Issue #100: there was no way to delete tasks or start the list over; emptying
// cards.json alone made kb card sync recreate every card from TASKS.md.
test('removeCard deletes the card and its TASKS.md line, and sync does not bring it back', async () => {
  await withTempDir(async (cwd) => {
    await addCard({ title: 'a', cwd });
    await addCard({ title: 'b', cwd });

    await removeCard({ id: 'a', cwd });

    assert.deepEqual(await ids(cwd), ['b']);
    assert.doesNotMatch(await readFile(path.join(cwd, 'TASKS.md'), 'utf8'), /`a`/);
    await assert.rejects(removeCard({ id: 'a', cwd }), /No existe ninguna card con id "a"/);
  });
});

test('resetCards empties the cards and TASKS.md for good', async () => {
  await withTempDir(async (cwd) => {
    await addCard({ title: 'a', cwd });
    await moveCard({ id: 'a', status: 'done', cwd });

    await resetCards({ cwd });

    assert.deepEqual(await ids(cwd), []);
    assert.match(await readFile(path.join(cwd, 'TASKS.md'), 'utf8'), /## Pendiente/);
  });
});

test('parseCardAddArgs keeps title words that are object property names', () => {
  assert.equal(parseCardAddArgs(['Fix', 'constructor', 'toString', 'bug']).title, 'Fix constructor toString bug');
});
