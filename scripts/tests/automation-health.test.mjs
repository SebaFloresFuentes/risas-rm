import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyRun, classifyWindow } from '../lib/automation-health.mjs';

test('monitor distingue resultado y cobertura, sin inferir datos de artefactos ausentes', () => {
  const success = { status: 'completed', conclusion: 'success' };
  assert.equal(classifyRun(success), 'success_coverage_unknown');
  assert.equal(classifyRun(success, { sources: [{ status: 'success' }] }), 'success_verified');
  assert.equal(classifyRun(success, { sources: [{ status: 'success' }, { status: 'incomplete' }] }), 'partial_or_incomplete_coverage');
  assert.equal(classifyRun(success, { sources: [{ status: 'error' }] }), 'complete_failure');
  assert.equal(classifyRun(success, { kind: 'commercial', verification: { failures: 2, uniquePagesFetched: 3 } }), 'partial_or_incomplete_coverage');
  assert.equal(classifyRun(success, { kind: 'commercial', verification: { failures: 3, uniquePagesFetched: 3 } }), 'complete_failure');
  assert.equal(classifyRun(success, { sources: [{ name: 'sin estado' }] }), 'success_coverage_unknown');
  assert.equal(classifyRun({ status: 'completed', conclusion: 'failure' }), 'failed');
});
test('ventanas vacías y retrasos son indicios, no atribución definitiva', () => {
  const expected = '2026-11-29T12:17:00Z';
  assert.equal(classifyWindow(expected, [], 3600000), 'no_observed_run');
  assert.equal(classifyWindow(expected, [{ createdAt: '2026-11-29T12:25:00Z' }], 3600000), 'observed_within_window');
  assert.equal(classifyWindow(expected, [{ createdAt: '2026-11-29T14:25:00Z' }], 3600000), 'possibly_delayed');
});
