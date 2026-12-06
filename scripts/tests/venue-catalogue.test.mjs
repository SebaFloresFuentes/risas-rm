import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addressKey, applyVenueCatalogue, catalogueWithProposal, communesMentioned, matchCatalogueVenue, validateCatalogueFile, validateVenueCatalogue, verifyCatalogueEntry } from '../lib/venue-catalogue.mjs';
import { VENUES } from '../lib/evidence-assessment.mjs';

const geography = JSON.parse(readFileSync(new URL('../../data/rm-communes.json', import.meta.url), 'utf8'));
const proposal = JSON.parse(readFileSync(new URL('../../data/venue-catalogue-proposal.json', import.meta.url), 'utf8'));
const catalogueFile = JSON.parse(readFileSync(new URL('../../data/venue-catalogue.json', import.meta.url), 'utf8'));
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

test('el catálogo cumple la política de verificación; los pendientes no se cargan', () => {
  assert.deepEqual(validateCatalogueFile(catalogueFile, geography), []);
  assert.deepEqual(VENUES.map(v => v.id).sort(), ['casa-comedia', 'club-san-miguel', 'comedy-restobar', 'gales-6030-restobar', 'happy-people', 'palermo-teatro-bar', 'ruta-78', 'santander-arena']);
  for (const id of ['distrito-04', 'la-barra-perrucha-quilicura', 'la-barra-perrucha-providencia', 'la-cantera-restobeer']) {
    assert.equal(VENUES.find(v => v.id === id), undefined, id);
    assert.ok(catalogueFile.pending.find(p => p.id === id)?.reason, id);
  }
  assert.ok(VENUES.every(v => v.verified === true && Object.isFrozen(v)));
  assert.equal(proposal.status, 'superseded');
  assert.deepEqual(catalogueWithProposal(VENUES, proposal).map(v => v.id), VENUES.map(v => v.id));
  assert.deepEqual(validateVenueCatalogue([...catalogue, { id: 'x', aliases: ['Happy People'], commune: 'Gotham', address: 'Sin Numero' }], geography).length, 3);
});

test('política: boleterías solas, comuna contradictoria o sin fuente oficial no verifican', () => {
  const base = { id: 'v', name: 'V', aliases: ['V'], address: 'Calle Uno 10', commune: 'Providencia', region: 'rm', verifiedAt: '2026-12-06' };
  const official = { kind: 'official_site', url: 'https://v.cl/', states: { address: 'Calle Uno 10', commune: 'Providencia' } };
  assert.deepEqual(verifyCatalogueEntry({ ...base, basis: 'official_address', sources: [official] }), []);
  assert.ok(verifyCatalogueEntry({ ...base, basis: 'official_address', sources: [{ ...official, kind: 'ticketing' }] }).length >= 2);
  assert.ok(verifyCatalogueEntry({ ...base, basis: 'official_address', sources: [official, { kind: 'reference', url: 'https://p.cl/', states: { commune: 'Ñuñoa' } }] }).some(e => e.includes('contradice')));
  assert.ok(verifyCatalogueEntry({ ...base, basis: 'official_address', sources: [{ ...official, states: { address: 'Calle Uno 12', commune: 'Providencia' } }] }).length);
  const ref = host => ({ kind: 'reference', url: `https://${host}/`, states: { address: 'Calle Uno 10', commune: 'Providencia' } });
  assert.deepEqual(verifyCatalogueEntry({ ...base, basis: 'independent_references', sources: [ref('a.cl'), ref('b.cl')] }), []);
  assert.ok(verifyCatalogueEntry({ ...base, basis: 'independent_references', sources: [ref('a.cl'), ref('www.a.cl')] }).length, 'mismo dominio no es independiente');
  assert.ok(verifyCatalogueEntry({ ...base, basis: 'official_location_plus_reference', sources: [ref('a.cl')] }).length);
  assert.ok(verifyCatalogueEntry({ ...base, basis: 'official_address', addressVariants: [{ address: 'Calle Uno 11' }], sources: [official] }).some(e => e.includes('motivo')));
  assert.ok(verifyCatalogueEntry({ ...base, basis: 'inherited_editorial', sources: [official] }).some(e => e.includes('origen')));
});

test('recintos reales: variantes documentadas, calle homónima de una comuna y sedes pendientes', () => {
  const geo = address => communesMentioned(address, geography);
  const apply = (venue, address) => applyVenueCatalogue({ venue, address, commune: null, mentionedCommunes: geo(address) }, VENUES);
  const ruta = apply('Ruta 78', 'Independencia, Puente Alto, Región Metropolitana, CL');
  assert.deepEqual([ruta.commune, ruta.conflicts], ['Puente Alto', []], 'Independencia es la calle');
  assert.deepEqual(apply('Ruta 78', 'Av. Independencia 500, Independencia').conflicts, ['venue_address_mismatch']);
  assert.deepEqual(apply('Ruta 78', 'Independencia').conflicts, ['venue_commune_conflict'], 'sin Puente Alto, Independencia sigue siendo comuna');
  assert.equal(apply('Happy People', 'Rancagua 396, Providencia').commune, 'Providencia', 'variante documentada');
  assert.equal(apply('Happy People', 'Rancagua #395, Santiago').commune, 'Providencia');
  assert.equal(apply('Santander Arena', 'Beaucheff 1204, Santiago Centro, Chile').commune, 'Santiago');
  assert.equal(apply('Casa Comedia', 'Constitución 97, Providencia, Chile').provenance, 'venue_catalogue:casa-comedia:alias');
  assert.equal(apply('Gales 6030 Restobar', 'Principe De Gales 6030, La Reina.').commune, 'La Reina');
  const distrito = apply('Distrito 04', 'San Ignacio de Loyola 3199, San Miguel.');
  assert.deepEqual([distrito.provenance, distrito.commune], [null, null], 'pendiente: el catálogo no decide');
  assert.equal(apply('La Barra Perrucha Quilicura', 'Av Santa Luisa 163,Quilicura').provenance, null);
});
