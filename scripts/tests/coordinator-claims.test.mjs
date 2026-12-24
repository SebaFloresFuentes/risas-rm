import test from 'node:test';
import assert from 'node:assert/strict';
import { coordinateAssociated, resumeAssociated } from '../lib/associated-coordinator.mjs';

// In-memory stand-in for the persistent claim table: claims survive across
// "runners" (separate coordinator calls) exactly like database rows.
function database() {
  const claims = new Set(); const decisions = new Map(); const verifications = new Map();
  return {
    claims, decisions, verifications,
    claim: async ({ runId, observationId }) => { const k = `${runId}/${observationId}`; if (claims.has(k)) return { status: 'already_claimed' }; claims.add(k); return { status: 'claimed' }; },
    recoverPublication: async ({ candidateId }) => decisions.has(candidateId) ? { status: 'confirmed', result: 'published', decision_id: 'd', verification_id: 'v' } : { status: 'unknown' },
    recoverVerification: async ({ observationId }) => verifications.has(observationId) ? { status: 'confirmed', verification_id: 'v' } : { status: 'unknown' },
  };
}
const pairs = [{ candidateId: 'a', observationId: 'one' }, { candidateId: 'b', observationId: 'two' }];

test('primera ejecución reclama cada pareja antes de verificar y publicar', async () => {
  const db = database(); const order = [];
  const results = await coordinateAssociated({
    pairs, enabled: true, runId: 'run', save: async () => {},
    claim: async (p) => { order.push(`claim:${p.observationId}`); return db.claim(p); },
    recoverPublication: db.recoverPublication, recoverVerification: db.recoverVerification,
    verify: async (p) => { order.push(`verify:${p.observationId}`); db.verifications.set(p.observationId, true); return { observationId: p.observationId, verificationId: `v-${p.observationId}`, result: 'verified', dryRun: false }; },
    publish: async (p) => { db.decisions.set(p.candidateId, true); return { status: 'published' }; },
  });
  assert.deepEqual(results.map((r) => r.status), ['published', 'published']);
  assert.deepEqual(order, ['claim:one', 'verify:one', 'claim:two', 'verify:two']);
});

test('nueva ejecución sin checkpoint tras interrupción no reenvía nada', async () => {
  const db = database();
  // Runner 1 dies after publishing pair "one" and after claiming pair "two"
  // (whose request may still be in flight): nothing is saved locally.
  await db.claim({ runId: 'run', observationId: 'one' }); db.verifications.set('one', true); db.decisions.set('a', true);
  await db.claim({ runId: 'run', observationId: 'two' });
  let sent = 0;
  const results = await coordinateAssociated({
    pairs, enabled: true, runId: 'run', save: async () => {}, claim: db.claim,
    recoverPublication: db.recoverPublication, recoverVerification: db.recoverVerification,
    verify: async () => { sent++; }, publish: async () => { sent++; },
  });
  assert.equal(sent, 0);
  assert.equal(results[0].status, 'published');
  assert.equal(results[0].reconciled, true);
  assert.equal(results[1].status, 'publication_outcome_unknown');
  assert.ok(results.every((r) => r.claim === 'already_claimed'));
});

test('reclamación con resultado desconocido o vínculo inválido nunca envía solicitudes', async () => {
  let sent = 0;
  const results = await coordinateAssociated({
    pairs, enabled: true, runId: 'run', save: async () => {},
    claim: async (p) => { if (p.observationId === 'one') throw new Error('timeout'); return { status: 'binding_conflict' }; },
    recoverPublication: async () => ({ status: 'unknown' }), recoverVerification: async () => ({ status: 'unknown' }),
    verify: async () => { sent++; }, publish: async () => { sent++; },
  });
  assert.equal(sent, 0);
  assert.deepEqual(results.map((r) => r.status), ['claim_outcome_unknown', 'claim_rejected']);
});

test('la reclamación exige consultas de recuperación y la ejecución', async () => {
  await assert.rejects(coordinateAssociated({ pairs, enabled: true, save: async () => {}, claim: async () => ({ status: 'claimed' }), verify: async () => {}, publish: async () => {} }), /reclamación requiere/);
});

test('reanudación local reclama también las parejas pendientes', async () => {
  const db = database(); let sent = 0;
  await db.claim({ runId: 'run', observationId: 'two' }); // claimed just before the crash, not checkpointed
  const results = await resumeAssociated({
    runId: 'run', pairs, results: [{ ...pairs[0], status: 'review', verification: 'unavailable' }],
    lookupPublication: async () => ({ status: 'unknown' }), lookupVerification: async () => ({ status: 'unknown' }),
    save: async () => {}, verify: async () => { sent++; }, publish: async () => { sent++; },
    claim: db.claim, recoverPublication: db.recoverPublication, recoverVerification: db.recoverVerification,
  });
  assert.equal(sent, 0);
  assert.deepEqual(results.map((r) => r.status), ['review', 'publication_outcome_unknown']);
});

test('sin modo de escritura no se reclama ni se escribe', async () => {
  let claims = 0;
  const results = await coordinateAssociated({ pairs: [pairs[0]], enabled: false, save: async () => {}, claim: async () => { claims++; return { status: 'claimed' }; }, runId: 'run', recoverPublication: async () => ({}), recoverVerification: async () => ({}), verify: async (p) => ({ observationId: p.observationId, result: 'verified', dryRun: true }), publish: async () => { throw new Error('no'); } });
  assert.equal(claims, 0);
  assert.equal(results[0].status, 'dry_run');
});
