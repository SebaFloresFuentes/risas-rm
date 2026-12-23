import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { INFERRED_NOTE, hasInferredYear, preserveInferredYear } from '../../lib/inferred-year.mjs';

test('la marca de año inferido sobrevive a cualquier edición de las notas', () => {
  const previous = 'Título original: X; año inferido, verificar antes de publicar';
  assert.equal(preserveInferredYear(previous, ''), INFERRED_NOTE);
  assert.equal(preserveInferredYear(previous, 'revisado'), `revisado; ${INFERRED_NOTE}`);
  assert.equal(preserveInferredYear(previous, previous), previous);
  assert.equal(preserveInferredYear('sin marca', ''), null);
  assert.equal(preserveInferredYear(null, 'nota'), 'nota');
  assert.ok(hasInferredYear('Fecha inferida') && !hasInferredYear('año confirmado'));
});

test('el panel guarda conservando la marca y avisa antes de aprobar', async () => {
  const read = (p) => readFile(new URL(`../../${p}`, import.meta.url), 'utf8');
  const actions = await read('app/admin/actions.ts');
  assert.match(actions, /editorial_notes: preserveInferredYear\(current\.editorial_notes, field\("editorial_notes"\)\)/);
  assert.match(await read('app/admin/page.tsx'), /hasInferredYear\(candidate\.editorial_notes\)[\s\S]{0,160}Año inferido/);
});
