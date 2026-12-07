import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanShowTitle, identifyShow, SHOW_TITLE_KIND, stripTitleContext } from '../lib/show-title.mjs';

// Títulos públicos reales de la ejecución de staging 47689599137 (dry-run).
const ctx = { venueTerms: ['Club San Miguel', 'Palermo Teatro Bar'], communeTerms: ['Santiago', 'Providencia'] };
const conf = (names, provenance = 'catalogue_alias', show = null) => ({ status: 'confirmed', names, provenance, show });
const run = (name, ident, extra = {}) => identifyShow({ name, ...extra }, ident, ctx);

test('quita fecha, hora y recinto del título', () => {
  assert.equal(stripTitleContext('ANGELO SOUL DOCENTE INDECENTE EN EL CLUB', ctx), 'ANGELO SOUL DOCENTE INDECENTE');
  assert.equal(stripTitleContext('IVAN ARENAS 26 DE DICIEMBRE 20:00 HRS. COMEDY RESTOBAR', ctx), 'IVAN ARENAS');
  assert.equal(stripTitleContext('Fuente Carrasco en Club San Miguel', ctx), 'Fuente Carrasco');
});

test('reglas positivas con procedencia', () => {
  assert.deepEqual(run('ANGELO SOUL DOCENTE INDECENTE EN EL CLUB', conf(['Angelo Soul'])), { show: 'Docente Indecente', provenance: 'title_after_confirmed_performer', kind: 'descriptive' });
  assert.deepEqual(run('Edo Caroe: Habla, Cobarde! Solo interacciones', conf(['Edo Caroe'])), { show: 'Habla, Cobarde! Solo interacciones', provenance: 'title_after_confirmed_performer', kind: 'descriptive' });
  assert.deepEqual(run('Martes de pololeo con Alison Mandel y Pedro Ruminot', conf(['Alison Mandel', 'Pedro Ruminot'], 'source_structured_artists')), { show: 'Martes de pololeo', provenance: 'title_before_con', kind: 'descriptive' });
  assert.deepEqual(run('Docente Indecente', conf(['Angelo Soul'], 'source_structured_artists')), { show: 'Docente Indecente', provenance: 'title_without_performer_names', kind: 'descriptive' });
  assert.deepEqual(run('DALIA GUTMANN «NO ME CALMO NADA» 30 ENERO', { status: 'inferred', names: ['Dalia Gutmann'], show: 'NO ME CALMO NADA' }), { show: 'No Me Calmo Nada', provenance: 'title_quoted', kind: 'official' });
  assert.deepEqual(run('Entradas Si Hacemos Uno - Lucho Miranda y Pedro Ruminot en Club San Miguel', conf(['Lucho Miranda', 'Pedro Ruminot'], 'catalogue_alias', 'Si Hacemos Uno')), { show: 'Si Hacemos Uno', provenance: 'title_segment_rule', kind: 'official' });
  assert.deepEqual(run('X', conf(['A B']), { show: 'Show oficial de la fuente' }), { show: 'Show oficial de la fuente', provenance: 'source_show_field', kind: 'official' });
});

test('sin regla segura no hay título: nunca se inventa', () => {
  for (const [title, ident] of [
    ['Rodrigo González, Pato Pimienta y Julio Jung en Casa Comedia', conf(['Rodrigo González', 'Pato Pimienta', 'Julio Jung'])],
    ['PEDRO RUMINOT PEDRO RUMINOT 7 ENERO 19:30 HRS. COMEDY RESTOBAR', conf(['Pedro Ruminot'])],
    ['Felipe Izquierdo en Casa Comedia', conf(['Felipe Izquierdo'], 'source_structured_artists')],
    ['Gaby del Rio', conf(['Gaby del Rio'], 'source_structured_artists')],
    ['Pamela Leiva Especial SPN', conf(['Pame Leiva'], 'source_structured_artists')],
    ['Don Comedia en Quilicura', conf(['Luis Slimming'])],
    ['IVAN ARENAS 26 DE DICIEMBRE 20:00 HRS. COMEDY RESTOBAR', conf(['Iván Arenas'])],
    ['COMEDIA DE BAR EN EL CLUB SAN MIGUEL 19 DE DICIEMBRE', { status: 'unknown', names: [], show: null }],
  ]) assert.deepEqual(run(title, ident), { show: null, provenance: null, kind: null }, title);
  for (const bad of ['Stand Up', 'SEGUNDA FUNCIÓN', 'Palermo Teatro Bar', 'Santiago', 'ab', null]) assert.equal(cleanShowTitle(bad, ctx), null, String(bad));
});

test('D2: título oficial frente a denominación descriptiva', () => {
  assert.equal(SHOW_TITLE_KIND.title_quoted, 'official');
  assert.equal(SHOW_TITLE_KIND.title_after_confirmed_performer, 'descriptive');
  // Siglas y números romanos se conservan al pasar de mayúsculas a título.
  assert.deepEqual(run('TALLAS XL', conf(['Adiel', 'Nacho Venegas'], 'source_structured_artists')), { show: 'Tallas XL', provenance: 'title_without_performer_names', kind: 'descriptive' });
  assert.equal(cleanShowTitle('PARTE II', ctx), 'Parte II');
  assert.equal(cleanShowTitle('MIL VECES', ctx), 'Mil Veces');
  // Sin intérpretes confirmados nunca hay denominación descriptiva.
  for (const status of ['inferred', 'unknown', 'conflict']) {
    assert.deepEqual(run('DEMIAN THE RAT ESPECIAL NAVIDAD', { status, names: ['Demian the Rat'], provenance: 'catalogue_alias' }), { show: null, provenance: null, kind: null }, status);
  }
  // Un título oficial no depende de la confirmación de intérpretes.
  assert.equal(run('DALIA GUTMANN «NO ME CALMO NADA»', { status: 'inferred', names: ['Dalia Gutmann'], show: null }).kind, 'official');
});
