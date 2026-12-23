import test from 'node:test';
import assert from 'node:assert/strict';
import { loadHighlights } from '../../lib/featured-events.mjs';

const now = new Date('2026-12-23T15:00:00Z'); // 12:00 en Santiago
const ev = (id, date, time = '21:00') => ({ id, date, time });
const source = (featured, all) => {
  const calls = [];
  return { calls, fetch: async (featuredOnly) => { calls.push(featuredOnly); return featuredOnly ? featured : all; } };
};
const ids = (rows) => rows.map((r) => r.id);

test('sin destacados: las dos próximas funciones vigentes, en el orden recibido', async () => {
  const s = source([], [ev('ayer', '2026-12-22'), ev('a', '2026-12-29'), ev('b', '2026-12-30'), ev('c', '2027-01-13')]);
  assert.deepEqual(ids(await loadHighlights(s.fetch, now)), ['a', 'b']);
  assert.deepEqual(s.calls, [true, false]);
});

test('con un destacado vigente se muestra solo ese, sin completar ni consultar de más', async () => {
  const s = source([ev('d', '2027-01-13')], [ev('a', '2026-12-29')]);
  assert.deepEqual(ids(await loadHighlights(s.fetch, now)), ['d']);
  assert.deepEqual(s.calls, [true]);
});

test('más de dos destacados: solo dos', async () => {
  const s = source([ev('d1', '2026-12-29'), ev('d2', '2026-12-30'), ev('d3', '2027-01-13')], []);
  assert.deepEqual(ids(await loadHighlights(s.fetch, now)), ['d1', 'd2']);
});

test('destacados ya finalizados no cuentan: se usa el respaldo', async () => {
  const s = source([ev('viejo', '2026-12-22')], [ev('viejo', '2026-12-22'), ev('a', '2026-12-29')]);
  assert.deepEqual(ids(await loadHighlights(s.fetch, now)), ['a']);
});

test('sin funciones vigentes: lista vacía; un error de consulta se propaga', async () => {
  assert.deepEqual(await loadHighlights(source([], []).fetch, now), []);
  await assert.rejects(loadHighlights(async () => { throw new Error('fallo'); }, now), /fallo/);
});
