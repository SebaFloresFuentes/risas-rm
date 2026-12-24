import test from 'node:test';
import assert from 'node:assert/strict';
import { structuredEvidence } from '../lib/structured-evidence.mjs';
import { compareStructuredDetail } from '../lib/independent-source-verifier.mjs';

const runId = '11111111-1111-4111-8111-111111111111';
const url = 'https://ticketplus.cl/events/luis-slimming-comadre-lola-quilicura-29-de-diciembre-21-00-hrs';
const event = { source: 'Ticketplus', name: 'Luis Slimming', url, sourceUrl: url, date: '2026-12-29', time: '21:00', dateStatus: 'confirmed', sourceProductId: '152fabc7-b85c-4bc1-8a9d-deda55f13b8b' };

test('D5: el ID de producto solo identifica la fuente con la transición activada y formato válido', () => {
  assert.equal(structuredEvidence(event, runId, '2026-12-08T00:00:00Z', null, {}).source_record_id, null);
  const on = structuredEvidence(event, runId, '2026-12-08T00:00:00Z', null, { RADARRISAS_SOURCE_ID_TRANSITION: 'true' });
  assert.equal(on.source_record_id, '152fabc7-b85c-4bc1-8a9d-deda55f13b8b');
  assert.equal(structuredEvidence({ ...event, sourceProductId: 'x y' }, runId, '2026-12-08T00:00:00Z', null, { RADARRISAS_SOURCE_ID_TRANSITION: 'true' }).source_record_id, null);
  assert.equal(structuredEvidence({ ...event, source: 'PuntoTicket', url: 'https://puntoticket.com/evento/x', sourceUrl: 'https://puntoticket.com/evento/x' }, runId, '2026-12-08T00:00:00Z', null, { RADARRISAS_SOURCE_ID_TRANSITION: 'true' })?.source_record_id ?? null, null, 'PuntoTicket no usa ID de producto');
});

const ld = (nodes) => `<script type="application/ld+json">${JSON.stringify(nodes)}</script>`;
const ev = (extra = {}) => ({ '@type': 'ComedyEvent', name: 'Luis Slimming', url, startDate: '2026-12-29T21:00:00-03:00', description: 'Stand up comedia', location: { name: 'Comadre Lola', address: { addressLocality: 'Quilicura', addressRegion: 'RM' } }, ...extra });
const product = (id) => ({ '@type': 'Product', productID: id, url });
const obs = (id) => ({ source: 'Ticketplus', source_url: url, source_record_id: id, normalized_date: '2026-12-29', normalized_time: '21:00', evidence: { fields: { title: { value: 'Luis Slimming' } } } });

test('D5: el verificador reconfirma el ID de producto en la ficha descargada', () => {
  const id = '152fabc7-b85c-4bc1-8a9d-deda55f13b8b';
  const ok = compareStructuredDetail(obs(id), ld(ev()) + ld(product(id)));
  assert.ok(!ok.conflicts.includes('source_identifier_not_confirmed'));
  assert.equal(ok.attributes.source_record_id, id);
  assert.deepEqual(compareStructuredDetail(obs(id), ld(ev()) + ld(product('otro-id-999'))).conflicts, ['source_identifier_not_confirmed']);
  assert.deepEqual(compareStructuredDetail(obs(id), ld(ev())).conflicts, ['source_identifier_not_confirmed'], 'sin Product no hay ID');
  const twoShows = ld([ev(), ev({ startDate: '2026-12-30T21:00:00-03:00', url: `${url}-2` })]) + ld(product(id));
  assert.deepEqual(compareStructuredDetail(obs(id), twoShows).conflicts, ['source_identifier_not_confirmed'], 'ficha con varias funciones: el ID no identifica la función');
});
