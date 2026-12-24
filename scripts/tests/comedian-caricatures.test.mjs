import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  CARICATURE_ID_PATTERN,
  buildCaricatureIndex,
  normalizeComedianName,
  resolveCaricature,
} from '../../lib/comedian-caricatures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/comedian-caricatures.json'), 'utf8'));
const index = buildCaricatureIndex(manifest);
const image = { src: '/caricaturas/x.webp', width: 10, height: 10 };

test('manifiesto: ids estables únicos, alias sin colisiones y archivos existentes', async () => {
  const ids = new Set();
  for (const entry of manifest.comedians) {
    assert.match(entry.id, CARICATURE_ID_PATTERN, entry.id);
    assert.ok(!ids.has(entry.id), `id repetido ${entry.id}`);
    ids.add(entry.id);
    assert.ok(entry.image, `${entry.id} sin imagen generada`);
    assert.match(entry.image.src, new RegExp(`^/caricaturas/${entry.id}-[0-9a-f]{10}\\.webp$`));
    const file = path.join(ROOT, 'public', entry.image.src);
    const meta = await sharp(file).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.width, entry.image.width, entry.id);
    assert.equal(meta.height, entry.image.height, entry.id);
    assert.ok(Math.max(meta.width, meta.height) <= 960);
    assert.ok(fs.statSync(file).size < 250 * 1024, `${entry.id} demasiado pesada`);
  }
  assert.equal(index.ambiguous.size, 0);
  const referenced = new Set(manifest.comedians.map((c) => path.basename(c.image.src)));
  for (const f of fs.readdirSync(path.join(ROOT, 'public/caricaturas'))) {
    assert.ok(referenced.has(f), `archivo huérfano public/caricaturas/${f}`);
  }
});

test('normalización ignora tildes, mayúsculas y espacios', () => {
  assert.equal(normalizeComedianName('  Jorge  ALIS '), normalizeComedianName('Jorge Alís'));
  assert.equal(normalizeComedianName(null), '');
});

test('resuelve por nombre exacto del comediante, no por show ni coincidencia parcial', () => {
  assert.equal(resolveCaricature(index, { comedian: 'Pedro Ruminot' })?.id, 'pedro-ruminot');
  assert.equal(resolveCaricature(index, { comedian: 'jorge alis' })?.id, 'jorge-alis');
  assert.equal(resolveCaricature(index, { comedian: 'Pedro Ruminot + Alison Mandel' }), null);
  assert.equal(resolveCaricature(index, { comedian: 'Lucho Mellera' }), null);
  assert.equal(resolveCaricature(index, { comedian: 'Juan Pablo Flores' }), null);
  assert.equal(resolveCaricature(index, { comedian: 'Don Comedia' }), null);
  assert.equal(resolveCaricature(index, { comedian: '' }), null);
});

test('un comedianId explícito prevalece y no cae al nombre si es desconocido', () => {
  assert.equal(resolveCaricature(index, { comedianId: 'edo-caroe', comedian: 'Pedro Ruminot' })?.id, 'edo-caroe');
  assert.equal(resolveCaricature(index, { comedianId: 'no-existe', comedian: 'Pedro Ruminot' }), null);
});

test('alias compartido entre comediantes queda ambiguo y no se resuelve', () => {
  const idx = buildCaricatureIndex({ comedians: [
    { id: 'a', name: 'Uno', aliases: ['Compartido'], image },
    { id: 'b', name: 'Dos', aliases: ['compartido'], image },
  ] });
  assert.equal(resolveCaricature(idx, { comedian: 'Compartido' }), null);
  assert.equal(resolveCaricature(idx, { comedian: 'Uno' })?.id, 'a');
});

test('entradas sin imagen o con id inválido se ignoran (respaldo visual)', () => {
  const idx = buildCaricatureIndex({ comedians: [
    { id: 'sin-imagen', name: 'Sin Imagen', aliases: [], image: null },
    { id: 'Id Malo', name: 'Malo', aliases: [], image },
  ] });
  assert.equal(resolveCaricature(idx, { comedian: 'Sin Imagen' }), null);
  assert.equal(resolveCaricature(idx, { comedian: 'Malo' }), null);
});

test('catálogo completo: cada comediante recibe su propia caricatura o ninguna, nunca la de otro', async () => {
  const catalogue = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/comedians.json'), 'utf8'));
  const names = (catalogue.comedians ?? catalogue).map((c) => c.name);
  // Cada archivo lleva el id de su comediante y ninguno se comparte.
  for (const entry of manifest.comedians) assert.ok(entry.image.src.startsWith(`/caricaturas/${entry.id}-`), entry.name);
  assert.equal(new Set(manifest.comedians.map((e) => e.image.src)).size, manifest.comedians.length);
  const owners = new Map(manifest.comedians.map((e) => [normalizeComedianName(e.name), e.id]));
  for (const name of names) {
    assert.equal(resolveCaricature(index, { comedian: name })?.id ?? null, owners.get(normalizeComedianName(name)) ?? null, name);
  }
  // Parejas de nombres del catálogo: un show compartido no toma la imagen de uno solo.
  for (const a of names) for (const b of owners.keys()) {
    if (normalizeComedianName(a) === b) continue;
    for (const comedian of [`${a} + ${b}`, `${b} y ${a}`]) assert.equal(resolveCaricature(index, { comedian }), null, comedian);
  }
});
