import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VENUE_ID_PATTERN, VENUE_PALETTE_COUNT, buildVenueIndex, resolveVenue, venueArtworkVariant } from '../../lib/venue-artwork.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/venue-artwork.json'), 'utf8'));
const index = buildVenueIndex(manifest);

test('catálogo: ids estables únicos e imágenes existentes cuando se declaran', () => {
  const ids = new Set();
  for (const entry of manifest.venues) {
    assert.match(entry.id, VENUE_ID_PATTERN, entry.id);
    assert.ok(!ids.has(entry.id), `id repetido ${entry.id}`);
    ids.add(entry.id);
    assert.equal(resolveVenue(index, { name: entry.name, comuna: entry.comuna })?.id, entry.id);
    if (entry.image) {
      assert.match(entry.image.src, new RegExp(`^/ilustraciones-locales/${entry.id}-[0-9a-f]{10}\\.webp$`));
      assert.ok(fs.existsSync(path.join(ROOT, 'public', entry.image.src)), entry.image.src);
    }
  }
});

test('resuelve por nombre normalizado y comuna; comuna distinta no coincide', () => {
  assert.equal(resolveVenue(index, { name: 'TIO TOMATE', comuna: 'Lo Barnechea' })?.id, 'tio-tomate');
  assert.equal(resolveVenue(index, { name: 'Tío Tomate', comuna: 'lo barnechea' })?.id, 'tio-tomate');
  assert.equal(resolveVenue(index, { name: 'Tio Tomate', comuna: 'Providencia' }), null);
  assert.equal(resolveVenue(index, { name: 'Local Nuevo', comuna: 'Ñuñoa' }), null);
  assert.equal(resolveVenue(index, { name: '', comuna: '' }), null);
});

test('nombre compartido sin comuna que desambigüe no se resuelve', () => {
  const idx = buildVenueIndex({ venues: [
    { id: 'teatro-a', name: 'Teatro Municipal', comuna: null },
    { id: 'teatro-b', name: 'Teatro Municipal', comuna: null },
    { id: 'teatro-c', name: 'Teatro Centro', comuna: 'Maipú' },
    { id: 'teatro-d', name: 'Teatro Centro', comuna: 'Puente Alto' },
  ] });
  assert.equal(resolveVenue(idx, { name: 'Teatro Municipal', comuna: 'Maipú' }), null);
  assert.equal(resolveVenue(idx, { name: 'Teatro Centro', comuna: 'Maipú' })?.id, 'teatro-c');
});

test('variante visual determinista y dentro de rango', () => {
  const a = venueArtworkVariant('Local Nuevo Ñuñoa');
  assert.deepEqual(a, venueArtworkVariant('local nuevo nunoa'));
  assert.ok(a.palette >= 0 && a.palette < VENUE_PALETTE_COUNT);
  assert.equal(venueArtworkVariant('x', 5).palette, 5 % VENUE_PALETTE_COUNT);
  assert.equal(venueArtworkVariant('x', -1).palette, venueArtworkVariant('x').palette);
});
