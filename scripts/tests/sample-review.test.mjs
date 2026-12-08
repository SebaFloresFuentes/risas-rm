import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewEntries, renderHtml } from '../build-sample-review.mjs';

const snapshot = { rows: [
  { candidate: { id: 'a', comedian: '</script><img src=x onerror=alert(1)>', show: 'Show', event_date: '2026-12-12', event_time: '22:00:00', venue: 'Club San Miguel', comuna: 'San Miguel', ticket_provider: 'Club San Miguel', source_url: 'javascript:alert(1)', ticket_url: 'https://example.cl/e/1' },
    observation: { observed_at: '2026-12-08T00:30:00Z', date_status: 'confirmed', evidence: { fields: { title: { value: 'Show', status: 'confirmed', provenance: 'x' } }, conflicts: [] } },
    verification: { result: 'verified', conflicts: [], checked_at: '2026-12-08T00:54:00Z' }, context: { identity: 'source_record' } },
  { candidate: { id: 'q', ticket_provider: 'STAGING QA' } },
] };
const sample = { kind: 'radarrisas-shadow-sample', snapshotSha256: 'f'.repeat(64), evaluatedAt: '2026-12-08T00:55:59Z', candidates: [
  { candidateId: 'a', source: 'Club San Miguel', decision: null }, { candidateId: 'q', source: 'STAGING QA', decision: null }] };

test('revisor: sin predicciones, enlaces solo https, QA no decidible y datos inertes', () => {
  const entries = reviewEntries(snapshot, sample);
  assert.deepEqual(entries.map((e) => e.notReal), [false, true]);
  assert.deepEqual(entries[0].links, ['https://example.cl/e/1']);
  assert.equal('identity' in entries[0], false);
  const html = renderHtml(entries, sample, null);
  assert.doesNotMatch(html, /wouldPublish|eligible|classification|would_publish/);
  assert.equal((html.match(/<\/script>/g) ?? []).length, 2, 'los datos no pueden cerrar el script');
  assert.match(html, /default-src 'none'/);
  assert.doesNotMatch(html, /innerHTML/);
});
