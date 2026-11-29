import test from 'node:test';
import assert from 'node:assert/strict';
import { assessDiscovery } from '../lib/discovery-health.mjs';

test('fuente fallida o salida antigua nunca se reutiliza', () => {
  const report = { events: [{ name: 'test' }] };
  assert.equal(assessDiscovery({ exitCode: 1, fresh: true, report }).usable, false);
  assert.equal(assessDiscovery({ exitCode: 0, fresh: false, report }).usable, false);
  assert.equal(assessDiscovery({ exitCode: 0, fresh: true, timedOut: true, report }).usable, false);
});
test('distingue cobertura parcial y ausencia no verificada de una extracción correcta', () => {
  assert.equal(assessDiscovery({ exitCode: 0, fresh: true, report: { events: [], coverage: { errors: 1 } } }).status, 'incomplete');
  assert.equal(assessDiscovery({ exitCode: 0, fresh: true, report: { events: [] } }).status, 'empty_unverified');
  assert.equal(assessDiscovery({ exitCode: 0, fresh: true, report: { events: [{}] } }).status, 'success');
});
