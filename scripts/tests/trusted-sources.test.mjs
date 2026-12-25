import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TRUSTED_DOMAINS, trustedDomain, checkRedirects } from '../lib/trusted-sources.mjs';
import { performanceStatuses, redirectChecks } from '../lib/source-checks.mjs';
import { normalizePalermoEvent } from '../lib/palermo.mjs';
import { comparePalermoItem } from '../lib/independent-source-verifier.mjs';
import { isSyntheticFixture } from '../lib/synthetic-fixture.mjs';

test('el catálogo y la migración coinciden', () => {
  const sql = readFileSync(new URL('../../supabase/v1.0.1/202612260002_v101_trusted_sources.sql', import.meta.url), 'utf8');
  const rows = [...sql.matchAll(/\('([a-z0-9.-]+)', (true|false), (true|false)\)/g)].map((m) => [m[1], m[2] === 'true', m[3] === 'true']);
  assert.deepEqual(rows, TRUSTED_DOMAINS.map((d) => [d.domain, Boolean(d.subdomains), Boolean(d.checkRedirects)]));
});

test('subdominios solo donde se autorizaron y sin imitaciones', () => {
  assert.equal(trustedDomain('https://venta.ticketpro.cl/x')?.domain, 'ticketpro.cl');
  for (const bad of ['https://x.comedypass.online/a', 'https://lacomedia.cl.evil.com/a', 'https://evillacomedia.cl/a', 'http://lacomedia.cl/a', 'https://lacomedia.cl@evil.com/a', 'https://lacomedia.cl:8443/a', 'nada']) assert.equal(trustedDomain(bad), null, bad);
});

const answers = (map) => async (url) => {
  const [status, location] = map[url] ?? [404];
  return { status, headers: { get: () => location ?? null } };
};

test('redirecciones: destino confiable, ajeno o sin comprobar', async () => {
  const fetchImpl = answers({ 'https://ticketpro.cl/a': [301, 'https://www.ticketpro.cl/a'], 'https://www.ticketpro.cl/a': [200], 'https://lacomedia.cl/b': [302, 'https://otro.example/x'] });
  assert.deepEqual(await checkRedirects('https://ticketpro.cl/a', { fetchImpl }), { ok: true, finalUrl: 'https://www.ticketpro.cl/a' });
  assert.equal((await checkRedirects('https://lacomedia.cl/b', { fetchImpl })).ok, false);
  assert.equal((await checkRedirects('https://lacomedia.cl/caida', { fetchImpl })).ok, null);
  const links = await redirectChecks(['https://ticketpro.cl/a', 'https://lacomedia.cl/caida', 'https://comedypass.online/c'], { check: (u) => checkRedirects(u, { fetchImpl }) });
  assert.deepEqual(links, [{ ticket_url: 'https://ticketpro.cl/a', ok: true, final_url: 'https://www.ticketpro.cl/a' }]);
});

const item = (eventStatus) => ({ slug: 'vera-10-01', documentId: 'd1', name: 'Vera', date: '2027-01-10', time: '20:00', category: 'standup', ticketsAvailable: true, eventStatus, local: { name: 'Palermo Teatro Bar' } });

test('Palermo distingue agotada, cancelada, vigente y desconocida', () => {
  const read = (s) => normalizePalermoEvent(item(s), '2026-12-25T00:00:00Z');
  assert.equal(read('soldout').availabilityStatus, 'sold_out');
  assert.equal(read('cancelled').availabilityStatus, 'unknown');
  assert.ok(read('cancelled').issues.includes('performance_cancelled'));
  assert.equal(read('published').availabilityStatus, 'unknown');
  assert.equal(read('otra-cosa').performanceStatus, null);
  const statuses = performanceStatuses(['soldout', 'cancelled', 'published', 'x'].map((s, i) => ({ ...read(s), sourceUrl: `https://www.palermoteatrobar.cl/event/${i}` })));
  assert.deepEqual(statuses.map((s) => s.status), ['sold_out', 'cancelled', 'active']);
});

test('el estado se guarda con la misma URL que el candidato', () => {
  const [status] = performanceStatuses([{ source: 'x', sourceUrl: 'https://www.palermoteatrobar.cl/event/a/', date: '2027-01-10', time: '20:00', performanceStatus: 'cancelled' }]);
  assert.equal(status.source_url, 'https://palermoteatrobar.cl/event/a');
});

test('el verificador de Palermo no confirma una cancelada', () => {
  const observation = { source_record_id: 'd1', source_url: 'https://www.palermoteatrobar.cl/event/vera-10-01' };
  assert.deepEqual(comparePalermoItem(observation, item('cancelled')).conflicts, ['performance_cancelled']);
});

test('solo los dominios reservados son sintéticos, y nunca en producción', () => {
  const staging = 'https://stckxqupsgcaifpwpshv.supabase.co';
  assert.ok(isSyntheticFixture('https://example.com/a', staging));
  assert.ok(!isSyntheticFixture('https://example.com/a', 'https://jfvvawackvodlvhrcndl.supabase.co'));
  assert.ok(!isSyntheticFixture('https://ticketplus.cl/a', staging));
  assert.ok(!isSyntheticFixture('https://example.com/a', 'no-es-url'));
});
