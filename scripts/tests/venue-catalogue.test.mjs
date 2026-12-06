import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addressKey, applyVenueCatalogue, catalogueWithProposal, communesMentioned, matchCatalogueVenue, validateVenueCatalogue } from '../lib/venue-catalogue.mjs';
import { VENUES } from '../lib/evidence-assessment.mjs';

const geography = JSON.parse(readFileSync(new URL('../../data/rm-communes.json', import.meta.url), 'utf8'));
const proposal = JSON.parse(readFileSync(new URL('../../data/venue-catalogue-proposal.json', import.meta.url), 'utf8'));
const catalogue = [
  { id: 'club', name: 'Club San Miguel', aliases: ['Club San Miguel', 'Club de San Miguel'], address: 'Llano Subercaseaux 3597', commune: 'San Miguel', region: 'rm' },
  { id: 'comedy', name: 'Comedy Restobar', aliases: ['Comedy Restobar'], address: 'Seminario 614', commune: 'Providencia', region: 'rm' },
  { id: 'happy', name: 'Happy People', aliases: ['Happy People'], address: 'Rancagua 395', commune: 'Providencia', region: 'rm' },
];

test('clave de dirección con variantes reales de las fuentes', () => {
  for (const a of ['Llano Subercaseaux 3597, San Miguel', 'LLANO SUBERCASEAUX 3597, San Miguel, Región Metropolitana', 'Llano Subercaseaux #3597, San Miguel.', 'El Llano Subercaseaux 3597, San Miguel.']) {
    assert.equal(addressKey(a), 'llano subercaseaux|3597', a);
  }
  assert.equal(addressKey('Av. Manuel Montt 808, Providencia'), 'manuel montt|808');
  assert.equal(addressKey('San Ignacio de Loyola, San Miguel'), null, 'sin número no hay clave');
  assert.equal(addressKey(null), null);
});

test('comunas mencionadas: Santiago es ciudad salvo «Santiago Centro»', () => {
  assert.deepEqual(communesMentioned('Seminario 614, Providencia, Santiago.', geography), ['Providencia']);
  assert.deepEqual(communesMentioned('Rancagua #395, Santiago', geography), []);
  assert.deepEqual(communesMentioned('Beaucheff 1204, Santiago Centro, Chile', geography), ['Santiago']);
  assert.deepEqual(communesMentioned('Independencia, Puente Alto, Región Metropolitana, CL', geography).sort(), ['Independencia', 'Puente Alto']);
});

test('el recinto aporta comuna con procedencia; Santiago ciudad no contradice', () => {
  const r = applyVenueCatalogue({ venue: 'Happy People', address: 'Rancagua #395, Santiago', commune: null, mentionedCommunes: [] }, catalogue);
  assert.deepEqual([r.venue, r.commune, r.region, r.provenance], ['Happy People', 'Providencia', 'rm', 'venue_catalogue:happy:alias']);
});

test('una comuna explícita distinta es conflicto y deja la comuna sin confirmar', () => {
  const r = applyVenueCatalogue({ venue: 'Comedy Restobar', address: 'Seminario 614, Ñuñoa', commune: 'Ñuñoa', mentionedCommunes: ['Ñuñoa'] }, catalogue);
  assert.equal(r.commune, null);
  assert.deepEqual(r.conflicts, ['venue_commune_conflict']);
  const two = applyVenueCatalogue({ venue: 'Comedy Restobar', address: 'x', commune: null, mentionedCommunes: ['Providencia', 'Independencia'] }, catalogue);
  assert.equal(two.commune, null);
});

test('dirección idéntica identifica el recinto solo si no se publica otro nombre', () => {
  assert.equal(matchCatalogueVenue({ venue: null, address: 'Llano Subercaseaux #3597, San Miguel.' }, catalogue).entry.id, 'club');
  assert.equal(matchCatalogueVenue({ venue: 'Bar Nuevo', address: 'Llano Subercaseaux 3597' }, catalogue).entry, null);
  assert.deepEqual(matchCatalogueVenue({ venue: 'Comedy Restobar', address: 'Llano Subercaseaux 3597' }, catalogue).conflicts, ['venue_address_mismatch']);
  assert.deepEqual(matchCatalogueVenue({ venue: 'Comedy Restobar', address: 'Seminario 900' }, catalogue).conflicts, ['venue_address_mismatch'], 'otra sede con el mismo nombre');
  assert.equal(matchCatalogueVenue({ venue: 'Distrito San Ignacio', address: 'San Ignacio de Loyola, San Miguel' }, catalogue).entry, null);
});

test('el catálogo verificado no cambia y la propuesta es válida pero no aprobada', () => {
  assert.deepEqual(VENUES.map(v => v.id), ['club-san-miguel', 'palermo-teatro-bar']);
  assert.equal(proposal.status, 'proposed');
  const merged = catalogueWithProposal(VENUES.filter(v => v.verified), proposal);
  assert.deepEqual(validateVenueCatalogue(merged, geography), []);
  assert.ok(merged.filter(v => v.proposed).every(v => v.verified === false));
  assert.equal(merged.find(v => v.id === 'ruta-78'), undefined, 'sin comuna verificada no se aplica');
  assert.deepEqual(validateVenueCatalogue([...catalogue, { id: 'x', aliases: ['Happy People'], commune: 'Gotham', address: 'Sin Numero' }], geography).length, 3);
});
