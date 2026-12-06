import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReviewPrompt } from '../src/reviewPrompt.js';
import { buildSolomonPrompt } from '../src/solomonPrompt.js';

const prompts = [buildReviewPrompt('d'), buildSolomonPrompt({ diff: 'd', previousReason: 'r' })];

// Issue #101: codex rejected Next 16.5.0 / React 19.3.1 as nonexistent because
// they are newer than its training data.
test('review and solomon prompts forbid rejecting a version or package just for not knowing it', () => {
  for (const prompt of prompts) {
    assert.match(prompt, /versión, paquete o API/);
    assert.match(prompt, /datos de entrenamiento/);
  }
});

test('review and solomon prompts ask for a reason and a list of problems with where, what and fix', () => {
  for (const prompt of prompts) {
    assert.match(prompt, /"issues": \[\{"where": "archivo:línea", "problem": "qué falla", "fix": "cómo arreglarlo"\}\]/);
    assert.match(prompt, /"reason" es obligatorio/);
  }
});

// Issue #97: codex answered "rejected" with a reason that found no problem at all.
test('review and solomon prompts only allow a rejection that names a concrete problem', () => {
  for (const prompt of prompts) {
    assert.match(prompt, /Rechaza solo si puedes señalar un problema concreto/);
    assert.match(prompt, /si tu motivo no encuentra ningún problema, el veredicto es "approved"/);
  }
});

test('buildReviewPrompt embeds the diff and asks for a strict JSON verdict', () => {
  const prompt = buildReviewPrompt('diff --git a/x b/x\n+hello\n');
  assert.match(prompt, /diff --git a\/x b\/x/);
  assert.match(prompt, /verdict/);
  assert.match(prompt, /security_finding/);
});
