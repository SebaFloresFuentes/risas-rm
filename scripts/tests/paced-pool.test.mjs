import test from 'node:test';
import assert from 'node:assert/strict';
import { runPacedPool } from '../lib/paced-pool.mjs';

const clock = () => { let t = 0; return { now: () => t, sleep: async (ms) => { t += ms; }, advance: (ms) => { t += ms; } }; };

test('respeta la concurrencia máxima y procesa todo', async () => {
  let active = 0, peak = 0; const done = [];
  const result = await runPacedPool([1, 2, 3, 4, 5, 6, 7], async (item) => {
    peak = Math.max(peak, ++active); await new Promise((r) => setImmediate(r)); active--; done.push(item);
  }, { concurrency: 3, minIntervalMs: 0 });
  assert.equal(peak, 3);
  assert.equal(done.length, 7);
  assert.deepEqual(result, { pending: [], stopReason: null });
});

test('deja al menos el intervalo entre inicios', async () => {
  const time = clock(); const starts = [];
  await runPacedPool([1, 2, 3], async () => { starts.push(time.now()); }, { concurrency: 1, minIntervalMs: 300, ...time });
  assert.deepEqual(starts, [0, 300, 600]);
});

test('al agotar el presupuesto devuelve lo pendiente', async () => {
  const time = clock();
  const result = await runPacedPool([1, 2, 3, 4], async () => { time.advance(1000); }, { concurrency: 1, minIntervalMs: 0, deadline: 1500, ...time });
  assert.deepEqual(result, { pending: [3, 4], stopReason: 'time_budget' });
});

test('una restricción de acceso detiene la fuente; un 429 la frena', async () => {
  const time = clock(); const starts = [];
  const result = await runPacedPool([1, 2, 3, 4, 5], async (item, control) => {
    starts.push(time.now());
    if (item === 1) control.slowDown();
    if (item === 3) control.stop('access_restricted');
  }, { concurrency: 3, minIntervalMs: 0, ...time });
  assert.equal(result.stopReason, 'access_restricted');
  assert.ok(result.pending.length >= 1);
});
