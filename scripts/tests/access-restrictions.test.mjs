import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accessChallenge, fetchPage } from '../lib/http-client.mjs';
import { atrapaloLeads } from '../lib/atrapalo.mjs';

const fixture = name => readFileSync(new URL(`./fixtures/atrapalo/${name}`, import.meta.url), 'utf8');

test('detecta desafíos anti-bots y accesos denegados sin confundirlos con fallos de extracción', () => {
  assert.equal(accessChallenge({ body: fixture('client-challenge.html') }), 'provider_challenge');
  assert.equal(accessChallenge({ status: 403, body: fixture('cloudflare-challenge.html') }), 'provider_challenge');
  assert.equal(accessChallenge({ headers: { 'cf-mitigated': 'challenge' } }), 'provider_challenge');
  assert.equal(accessChallenge({ status: 403, body: '<html>Forbidden</html>' }), 'provider_denied');
  assert.equal(accessChallenge({ body: fixture('entradas-landing.html') }), null);
  assert.equal(accessChallenge({ status: 404, body: '' }), null);
});

test('fetchPage no reintenta ni elude un desafío', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  const seen = [];
  globalThis.fetch = async (url, init) => { calls++; seen.push(init.headers['User-Agent']); return new Response(fixture('cloudflare-challenge.html'), { status: 403 }); };
  try {
    await assert.rejects(fetchPage('https://www.passline.com/', { retries: 3, backoffMs: 1 }), e => e.code === 'access_restricted' && e.reason === 'provider_challenge');
    assert.equal(calls, 1);
    assert.deepEqual(seen, ['RadarRisas-Discovery/1.0'], 'agente identificado, sin suplantar navegadores');
    calls = 0;
    globalThis.fetch = async () => { calls++; return new Response(fixture('client-challenge.html'), { status: 200 }); };
    await assert.rejects(fetchPage('https://www.atrapalo.cl/entradas/stand-up-comedy/', { retries: 3, backoffMs: 1 }), e => e.code === 'access_restricted');
    assert.equal(calls, 1, 'un 200 con desafío tampoco se reintenta');
  } finally {
    globalThis.fetch = original;
  }
});

test('Atrápalo: solo pistas de la portada, con ID de ficha y sin datos inventados', () => {
  const leads = atrapaloLeads(fixture('entradas-landing.html'));
  assert.deepEqual(leads.map(l => l.sourceEventId), ['4948803', '4948867', '4943915', '4876488', '4957606', '287048']);
  assert.ok(leads.every(l => l.kind === 'coverage_lead' && !('date' in l) && !('venue' in l) && !('priceFrom' in l)));
  assert.deepEqual(leads.filter(l => l.comedyHint).map(l => l.sourceEventId), ['4948803', '4948867', '4943915', '4876488']);
  assert.equal(leads[0].url, 'https://www.atrapalo.cl/entradas/guaton-salinas-en-happy-people-todos-los-jueves-a-las-22-hrs_e4948803/');
});

test('Passline queda desactivada con su motivo; ninguna fuente nueva es oficial ni autorizada', async () => {
  const sources = JSON.parse(readFileSync(new URL('../../data/multi-sources.json', import.meta.url), 'utf8'));
  const passline = sources.find(s => s.id === 'passline');
  assert.equal(passline.enabled, false);
  assert.match(passline.disabledReason, /desafío de Cloudflare/);
  const { SOURCE_COMPETENCIES } = await import('../lib/evidence-assessment.mjs');
  for (const name of ['Passline', 'Atrápalo', 'Atrapalo']) assert.equal(SOURCE_COMPETENCIES[name], undefined, name);
});
