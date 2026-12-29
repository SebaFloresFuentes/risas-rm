import test from 'node:test';
import assert from 'node:assert/strict';
import { redirectVerdict, comparePerformances, matchPublished, previousLinkVariants, venueCatalogue } from '../lib/performance-identity.mjs';
import { applySync } from '../lib/apply-sync.mjs';

const base = 'https://comedypass.online/tienda/';
const stored = (slug) => ({ ticket_url: base + slug, venue: 'Comedy Restobar', venue_address: 'Seminario 614, Providencia, Santiago', comuna: 'Providencia' });
// Renombres reales observados el 29-12-2026.
const reales = [
  ['luis-slimming-26-de-enero-2200-hrs-comedy-restobar', 'luis-slimming-26-de-enero-2200-hrs-comedy-restobar-seminario'],
  ['dalia-gutmann-no-me-calmo-nada-30-enero-2000-hrs-comedy-restobar', 'dalia-gutmann-no-me-calmo-nada-30-enero-2000-hrs-comedy-restobar-seminario'],
  ['alison-mandel-29-de-enero-1930-hrs-comedy-restobar', 'alison-mandel-29-de-enero-1930-hrs-comedy-restobar-seminario'],
  ['lucho-miranda-27-de-enero-2200-hrs-comedy-restobar', 'lucho-miranda-27-de-enero-2200-hrs-comedy-restobar-seminario'],
  ['pedro-ruminot-28-enero-1930-hrs-comedy-restobar', 'pedro-ruminot-28-enero-1930-hrs-comedy-restobar-seminario'],
  ['la-wilo-trastorna-10-febrero-2200-hrs-comedy-restobar', 'la-wilo-trastorna-10-febrero-2200-hrs-comedy-restobar-seminario'],
  ['don-carter-29-de-enero-2200-hrs-comedy-restobar', 'don-carter-29-de-enero-2200-hrs-comedy-restobar-seminario'],
  ['pedro-ruminot-28-enero-2230-hrs-comedy-restobar', 'pedro-ruminot-28-enero-2230-hrs-comedy-restobar-seminario'],
  ['alex-ortiz-23-de-enero-2000-hrs-comedy-restobar', 'alex-ortiz-23-de-enero-2000-hrs-comedy-restobar-seminario'],
  ['mauricio-palma-30-de-enero-2230-hrs-comedy-restobar', 'mauricio-palma-30-de-enero-2230-hrs-comedy-restobar-seminario'],
  ['ignacio-socias-26-de-enero-1930-hrs-comedy-restobar', 'ignacio-socias-26-de-enero-1930-hrs-comedy-restobar-seminario'],
  ['alex-ortiz-23-de-enero-2230-hrs-comedy-restobar-segunda-funcion', 'alex-ortiz-23-de-enero-2230-hrs-comedy-restobar-seminario-segunda-funcion'],
  ['ponte-tu-paloma-elgueta-comedy-restobar-14-de-enero-2200-hrs', 'ponte-tu-paloma-elgueta-14-de-enero-2200-hrs-comedy-restobar-seminario'],
  ['luis-aravena-comedy-restobar-5-de-enero-2200-hrs', 'luis-aravena-5-de-enero-2200-hrs-comedy-restobar-seminario']
];

test('los 14 renombres reales se reconocen como la misma función', () => {
  for (const [a, b] of reales) assert.equal(redirectVerdict(stored(a), `${base}${b}/`).verdict, 'same', a);
});

test('cambios de evento, fecha, hora, año, función o dominio no se reconocen', () => {
  const [a, b] = reales[12];
  for (const url of [
    base + b.replace('paloma-elgueta', 'otra-persona'), base + b.replace('14-de-enero', '15-de-enero'), base + b.replace('2200', '2000'),
    base + b + '-2028', base + b + '-segunda-funcion', base + b + '-y-otro-comediante', 'https://comedypass.online/', 'https://otra.cl/tienda/' + b,
  ]) assert.notEqual(redirectVerdict(stored(a), url).verdict, 'same', url);
  assert.notEqual(redirectVerdict({ ...stored(a), venue_address: null }, base + b).verdict, 'same');
});

const fn = (comedian, venue, ticket_url, event_time = '20:00', event_date = '2027-01-13') => ({ id: comedian, comedian, venue, ticket_url, event_time, event_date });
const fuente = fn('Fuente Carrasco', 'Club de San Miguel', 'https://puntoticket.com/evento/fuentecarrasco-club-sanmiguel-enero');

test('horarios contradictorios y salas compartidas van a revisión, nunca se unen', () => {
  const grinch = fn('Chilean Grinch', 'Club de San Miguel', 'https://ticketealo.cl/e/grinch');
  assert.deepEqual(comparePerformances(fuente, grinch), { verdict: 'review', reasons: ['shared_slot'] });
  const slimming = fn('Luis Slimming', 'Club de San Miguel', 'https://ticketplus.cl/events/x', '22:00', '2027-01-27');
  const muestra = fn('Muestra de taller Malgenio', 'Club de San Miguel', 'https://ticketealo.cl/e/muestra', '22:00', '2027-01-27');
  assert.equal(comparePerformances(slimming, muestra).verdict, 'review');
  assert.deepEqual(comparePerformances(fuente, { ...fuente, event_time: '22:00' }).reasons, ['time_conflict']);
});

test('la misma función en otra ticketera avisa; otra fecha es otra función', () => {
  const otra = { ...fuente, ticket_url: 'https://ticketealo.cl/e/fuente' };
  assert.deepEqual(comparePerformances(fuente, otra).reasons, ['same_performance_other_link']);
  assert.equal(matchPublished([fuente], otra).existing, null);
  assert.equal(comparePerformances(fuente, { ...otra, event_date: '2028-01-13' }).verdict, 'distinct');
});

test('solo una coincidencia única y segura actualiza la existente', () => {
  const [a, b] = reales[0];
  const event = { ...stored(a), id: 'e1', comedian: 'Luis Slimming', event_date: '2027-01-26', event_time: '22:00:00' };
  const seen = { ...event, id: undefined, ticket_url: base + b, event_time: '22:00' };
  assert.equal(matchPublished([event], seen).existing.id, 'e1');
  assert.equal(matchPublished([event, { ...event, id: 'e2' }], seen).existing, null);
});

const R = 'https://comedypass.online/tienda/';
const ev = (id, comedian, time, slug, extra = {}) => ({ id, comedian, event_date: '2027-01-07', event_time: time, venue: 'Comedy Restobar', venue_address: 'Seminario 614, Providencia', comuna: 'Providencia', ticket_url: R + slug, ...extra });
const two = [ev('a', 'Pedro Ruminot', '19:30', 'pedro-7-enero-1930-hrs-comedy-restobar'), ev('b', 'Pedro Ruminot', '22:30', 'pedro-7-enero-2230-hrs-comedy-restobar-segunda-funcion')];

test('dos funciones el mismo día: el renombre de una se reconoce', () => {
  const out = matchPublished(two, ev('n', 'Pedro Ruminot', '19:30', 'pedro-7-enero-1930-hrs-comedy-restobar-seminario'));
  assert.equal(out.existing?.id, 'a');
});

test('mismo enlace con otra hora: horario contradictorio, sin fusión', () => {
  const out = matchPublished([two[0]], { ...two[0], id: 'n', event_time: '20:00', comedian: null });
  assert.equal(out.existing, null);
  assert.deepEqual(out.matches[0].reasons, ['time_conflict']);
});

test('otro espectáculo en el mismo horario y recinto no se fusiona', () => {
  const out = matchPublished([two[0]], ev('n', 'Otra Persona', '19:30', 'otra-7-enero-1930-hrs-comedy-restobar'));
  assert.equal(out.existing, null);
});

test('enlace anterior posible aunque la ficha no informe dirección', () => {
  const candidate = ev('n', 'Paloma', '19:30', 'paloma-7-enero-1930-hrs-comedy-restobar-seminario', { venue_address: null });
  assert.equal(previousLinkVariants(candidate, venueCatalogue(two))[0], `${R}paloma-7-enero-1930-hrs-comedy-restobar`);
});

test('la ingesta no repite un pendiente conocido por su enlace anterior', async () => {
  const calls = [];
  const callRpc = async (name, body) => {
    calls.push(name);
    if (name === 'radarrisas_classify_candidate_history_v2') return { status: body.p_candidate.ticket_url.endsWith('-seminario') ? 'possible_match' : 'existing_or_review' };
    return { status: 'inserted', id: 'x' };
  };
  const candidate = ev('n', 'Paloma', '19:30', 'paloma-7-enero-1930-hrs-comedy-restobar-seminario');
  for (const action of ['history_check_required', 'incomplete_history_check_required']) {
    const plan = { candidateActions: [{ action, idempotencyKey: action, candidate, previousLinks: previousLinkVariants(candidate, venueCatalogue(two)) }], historyObservations: [] };
    const { report } = await applySync({ plan, writeEnabled: true, env: {}, deps: { callRpc, candidateRpcPayload: (a) => a.candidate, observationRpcPayload: (o) => o, redirectChecks: () => [], performanceStatuses: [] } });
    assert.equal(report.results[0].status, 'existing_under_previous_link');
  }
  assert.ok(calls.every((name) => name === 'radarrisas_classify_candidate_history_v2'));
});

test('sin día y hora en el enlace no se consulta un enlace anterior', () => {
  const candidate = ev('n', 'Paloma', '19:30', 'paloma-comedy-restobar-seminario');
  assert.deepEqual(previousLinkVariants(candidate, venueCatalogue(two)), []);
});

test('un registro solo archivado no bloquea una función nueva', async () => {
  const candidate = ev('n', 'Paloma', '19:30', 'paloma-7-enero-1930-hrs-comedy-restobar-seminario');
  const callRpc = async (name, body) => (name === 'radarrisas_classify_candidate_history_v2'
    ? { status: body.p_candidate.ticket_url.endsWith('-seminario') ? 'possible_match' : 'archived_or_review' }
    : { status: 'inserted', id: 'x' });
  const plan = { candidateActions: [{ action: 'incomplete_history_check_required', idempotencyKey: 'k', candidate, previousLinks: previousLinkVariants(candidate, venueCatalogue(two)) }], historyObservations: [] };
  const { report } = await applySync({ plan, writeEnabled: true, env: {}, deps: { callRpc, candidateRpcPayload: (a) => a.candidate, observationRpcPayload: (o) => o, redirectChecks: () => [], performanceStatuses: [] } });
  assert.notEqual(report.results[0].status, 'existing_under_previous_link');
});
