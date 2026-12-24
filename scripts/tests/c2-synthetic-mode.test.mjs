import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseClubShows } from '../lib/club-san-miguel.mjs';
import { structuredEvidence } from '../lib/structured-evidence.mjs';
import { verifySourceObservation } from '../lib/independent-source-verifier.mjs';
import { C2_FIXTURE, assertOnlyC2, c2SyntheticMode, isExactC2Candidate, isExactC2Event, isExactC2Observation, isExactC2PersistedObservation } from '../lib/c2-synthetic.mjs';

const fixtures = new URL('../../fixtures/c2-synthetic-source/', import.meta.url);
const read = (name) => readFile(new URL(name, fixtures), 'utf8');
const STAGING = { RADARRISAS_C2_SYNTHETIC_ONLY: 'true', RADARRISAS_EXPECTED_SUPABASE_PROJECT: 'stckxqupsgcaifpwpshv', NEXT_PUBLIC_SUPABASE_URL: 'https://stckxqupsgcaifpwpshv.supabase.co' };
const geography = JSON.parse(await readFile(new URL('../../data/rm-communes.json', import.meta.url), 'utf8'));

async function syntheticEvent() {
  const [event] = parseClubShows(JSON.parse(await read('valid.json')));
  return { ...event, sourceUrl: C2_FIXTURE.sourceUrl, listingUrl: C2_FIXTURE.sourceUrl };
}
async function syntheticObservation() {
  const event = await syntheticEvent();
  return structuredEvidence({ ...event, sourceEvidence: { originalDate: event.evidence.fechaHoraISO, originalTime: event.evidence.hora, categoryContext: event.category } }, '77777777-0000-4000-8000-000000000001', '2026-12-05T20:00:00Z', geography);
}
// Serves fixture files instead of the network; transport limits are covered by
// independent-source-fetch tests.
const serve = (files) => async (url) => ({ body: await read(files[new URL(url).pathname.slice(1)] ?? new URL(url).pathname.slice(1)), fetchedUrl: url });

test('el modo sintético exige bandera explícita y proyecto de staging', () => {
  assert.equal(c2SyntheticMode({}), false);
  assert.equal(c2SyntheticMode(STAGING), true);
  assert.throws(() => c2SyntheticMode({ ...STAGING, RADARRISAS_EXPECTED_SUPABASE_PROJECT: 'jfvvawackvodlvhrcndl' }), /proyecto de staging/);
  assert.throws(() => c2SyntheticMode({ ...STAGING, NEXT_PUBLIC_SUPABASE_URL: 'https://jfvvawackvodlvhrcndl.supabase.co' }), /otro proyecto/);
});

test('identidad exacta: un prefijo qa-sandbox- o una URL distinta no bastan', async () => {
  const event = await syntheticEvent();
  assert.equal(isExactC2Event(event), true);
  assert.equal(isExactC2Event({ ...event, sourceId: 'qa-sandbox-92578a91-26bd-4b22-a508-b492d52d339b' }), false);
  assert.equal(isExactC2Event({ ...event, url: 'https://radarrisas-c2-synthetic.vercel.app/other.html' }), false);
  const candidate = { source_namespace: C2_FIXTURE.sourceNamespace, source_id: C2_FIXTURE.sourceRecordId, source_url: C2_FIXTURE.sourceUrl, ticket_url: C2_FIXTURE.ticketUrl };
  assert.equal(isExactC2Candidate(candidate), true);
  assert.equal(isExactC2Candidate({ ...candidate, source_namespace: 'ticketplus' }), false);
  const observation = await syntheticObservation();
  assert.equal(isExactC2Observation(observation), true);
  assert.equal(isExactC2Observation({ ...observation, source_record_id: 'qa-sandbox-x' }), false);
  assert.throws(() => assertOnlyC2([candidate, { ...candidate, source_id: 'real-show' }], isExactC2Candidate, 'plan'), /1 elemento/);
  assert.doesNotThrow(() => assertOnlyC2([candidate], isExactC2Candidate, 'plan'));
});

test('verificador sintético: válido, contradictorio, ausente y sin atestación de año', async () => {
  const observation = await syntheticObservation();
  // The verifier receives the persisted shape, which carries no ticket URL.
  const persisted = { ...observation };
  delete persisted.ticket_url;
  assert.equal(isExactC2PersistedObservation(persisted), true);
  assert.equal(isExactC2PersistedObservation({ ...persisted, source_url: 'https://radarrisas-c2-synthetic.vercel.app/other.json' }), false);
  const valid = await verifySourceObservation(persisted, { env: STAGING, syntheticFetch: serve({}) });
  assert.equal(valid.result, 'verified');
  assert.equal(valid.ticketUrl, C2_FIXTURE.ticketUrl);
  assert.equal(valid.yearEvidence, undefined);
  assert.equal(valid.fetchedUrl, C2_FIXTURE.sourceUrl);
  const conflict = await verifySourceObservation(observation, { env: STAGING, syntheticFetch: serve({ 'valid.json': 'conflict.json' }) });
  assert.equal(conflict.result, 'mismatch');
  const missing = await verifySourceObservation(observation, { env: STAGING, syntheticFetch: serve({ 'valid.json': 'missing.json' }) });
  assert.equal(missing.result, 'unavailable');
});

test('verificador sintético rechaza fuera de modo, identidad distinta y página de compra con formulario', async () => {
  const observation = await syntheticObservation();
  await assert.rejects(verifySourceObservation(observation, { env: {}, syntheticFetch: serve({}) }), /no autorizada/);
  await assert.rejects(verifySourceObservation({ ...observation, source_record_id: 'qa-sandbox-92578a91-26bd-4b22-a508-b492d52d339b' }, { env: STAGING, syntheticFetch: serve({}) }), /no autorizada/);
  const withForm = async (url) => url === C2_FIXTURE.ticketUrl ? { body: '<p>COMPRA FICTICIA</p><form action="/pay"></form>', fetchedUrl: url } : serve({})(url);
  const result = await verifySourceObservation(observation, { env: STAGING, syntheticFetch: withForm });
  assert.equal(result.result, 'unavailable');
  assert.equal(result.ticketUrl, undefined);
  const failing = await verifySourceObservation(observation, { env: STAGING, syntheticFetch: async () => { throw new Error('dns'); } });
  assert.equal(failing.result, 'unavailable');
});
