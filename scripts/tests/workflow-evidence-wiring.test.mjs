import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('descubrimiento construye evidencia de la misma ejecución sin habilitar escrituras de evidencia', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/discover-events.yml', import.meta.url), 'utf8');
  const build = workflow.indexOf('node scripts/build-source-evidence.mjs');
  const record = workflow.indexOf('node scripts/record-source-evidence-staging.mjs');
  const artifact = workflow.indexOf('data/event-evidence-observations.json');
  assert.ok(build > workflow.indexOf('node scripts/build-review-feed.mjs'));
  assert.ok(record > build && artifact > record);
  assert.match(workflow.slice(workflow.lastIndexOf('- name:', build), build), /RADARRISAS_REQUIRE_PIPELINE_RUN: 'true'/);
  const recordStep = workflow.slice(workflow.lastIndexOf('- name:', record), record);
  assert.match(recordStep, /RADARRISAS_WRITE_ENABLED: 'false'/);
  assert.match(recordStep, /STAGING_SUPABASE_URL/);
  assert.doesNotMatch(recordStep, /SERVICE_ROLE|SUPABASE_AUTOMATION_PASSWORD/);
});

test('workflow sintético usa pruebas aisladas sin secretos ni disparadores automáticos', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/c2-isolated-local.yml', import.meta.url), 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/codex\/fase2-p0'/);
  assert.match(workflow, /RADARRISAS_TEST_OPERATIONAL_ENTRY: 'true'/);
  assert.match(workflow, /npm run test:supabase/);
  assert.doesNotMatch(workflow, /\bsecrets\.|\bschedule:|\bpush:|SUPABASE_(?:URL|.*KEY|.*PASSWORD)/);
});
