import test from 'node:test';
import assert from 'node:assert/strict';
import { artifactDigest, assertFeedRun, newRun, recordReceipt, selectVerificationBatch } from '../lib/pipeline-run.mjs';

test('recibos dependen de la misma ejecución y hash, con aislamiento por fuente', () => {
  const run = newRun(), digest = artifactDigest('actual');
  const first = recordReceipt(run, { runId: run.runId, source: 'Ticketplus', stage: 'discovery', status: 'success', digest });
  assert.throws(() => recordReceipt(first, { runId: newRun().runId, source: 'Ticketplus', stage: 'normalization', status: 'success', inputDigest: digest, digest }));
  assert.throws(() => recordReceipt(first, { runId: run.runId, source: 'Ticketplus', stage: 'normalization', status: 'success', inputDigest: artifactDigest('anterior'), digest }));
  assert.throws(() => recordReceipt(first, { runId: run.runId, source: 'PuntoTicket', stage: 'normalization', status: 'success', inputDigest: digest, digest }));
  assert.equal(recordReceipt(first, { runId: run.runId, source: 'Ticketplus', stage: 'normalization', status: 'success', inputDigest: digest, digest }).receipts.length, 2);
  const failed = recordReceipt(first, { runId: run.runId, source: 'PuntoTicket', stage: 'discovery', status: 'partial', digest });
  assert.throws(() => recordReceipt(failed, { runId: run.runId, source: 'PuntoTicket', stage: 'normalization', status: 'success', inputDigest: digest, digest }));
});

test('rechaza feeds antiguos, ausentes o con identidad diferente',()=>{
  const run=newRun();assert.doesNotThrow(()=>assertFeedRun({pipelineRunId:run.runId},run));
  assert.throws(()=>assertFeedRun({},run));assert.throws(()=>assertFeedRun({pipelineRunId:newRun().runId},run));
});

test('selección determinista y reanudable excluye identidades inseguras y verificaciones vigentes', () => {
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const base = { reviewStatus: 'pending', observationId: id(99), performanceAt: '2027-01-01T00:00:00Z' };
  const records = [{ ...base, id: id(3) }, { ...base, id: id(1) }, { ...base, id: id(2), identityAmbiguous: true }, { ...base, id: id(4), verificationExpiresAt: '2027-01-01T00:00:00Z' }];
  const options = { now: new Date('2026-12-04T00:00:00Z'), limit: 1 };
  const first = selectVerificationBatch(records, options);
  assert.equal(first.items[0].id, id(1));
  assert.equal(selectVerificationBatch(records, { ...options, after: first.nextCursor }).items[0].id, id(3));
  assert.throws(() => selectVerificationBatch([...records, records[0]], options));
});
