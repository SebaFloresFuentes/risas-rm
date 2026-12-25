import test from 'node:test';
import assert from 'node:assert/strict';
import { applySync } from '../lib/apply-sync.mjs';

const plan = { candidateActions: [
  { action: 'blocked', candidate: { source_url: 'https://comedypass.online/x' } },
  { action: 'candidate_pending', idempotencyKey: 'k', candidate: { source_url: 'https://comedypass.online/a' } },
] };
const run = async (env, { writeEnabled = true, fail = false } = {}) => {
  const calls = [];
  const callRpc = async (name, body) => {
    calls.push([name, body]);
    if (fail && name === 'radarrisas_record_sightings_v1') throw new Error('sin migración');
    return { status: 'inserted', id: 'x', recorded: 1 };
  };
  const { report, exitCode } = await applySync({ plan, writeEnabled, env, deps: { callRpc, candidateRpcPayload: (a) => a.candidate, observationRpcPayload: (o) => o } });
  return { calls: calls.filter(([name]) => name === 'radarrisas_record_sightings_v1'), report, exitCode };
};

test('sin la variable o sin escrituras no se anota ninguna observación', async () => {
  assert.equal((await run({})).calls.length, 0);
  assert.equal((await run({ RADARRISAS_RECORD_SIGHTINGS: 'true' }, { writeEnabled: false })).calls.length, 0);
});

test('con la variable anota en una llamada los candidatos no bloqueados', async () => {
  const { calls } = await run({ RADARRISAS_RECORD_SIGHTINGS: 'true' });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1].p_items, [{ source_url: 'https://comedypass.online/a' }]);
});

test('un fallo al anotar no invalida la ingesta', async () => {
  const { report, exitCode } = await run({ RADARRISAS_RECORD_SIGHTINGS: 'true' }, { fail: true });
  assert.equal(exitCode, 0);
  assert.equal(report.results.find((r) => r.kind === 'sightings').status, 'failed');
});
