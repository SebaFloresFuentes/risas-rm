import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

test('descubrimiento construye evidencia de la misma ejecución sin habilitar escrituras de evidencia', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/staging-discover-events.yml', import.meta.url), 'utf8');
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

test('la transferencia del workflow acepta identificadores vinculados y rechaza mezclas', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/staging-discover-events.yml', import.meta.url), 'utf8');
  const command = workflow.split('\n').find(line => line.includes('Identificadores de observación no coinciden'))?.trim();
  assert.ok(command);
  const dir=mkdtempSync(join(tmpdir(),'radarrisas-workflow-contract-'));
  try {
    mkdirSync(join(dir,'data'));
    const put=(file,data)=>writeFileSync(join(dir,'data',file),JSON.stringify(data));
    put('discovery-source-manifest.json',{pipelineRun:{runId:'run-a'}});
    put('event-evidence-observations.json',{runId:'run-a',observations:[{}]});
    put('persisted-evidence-current.json',{runId:'run-a',complete:true,observations:[{id:'obs-a'}]});
    put('evidence-association-current.json',{runId:'run-a',complete:true,dryRun:false,errors:0,results:[{observationId:'obs-a'}]});
    const run=()=>spawnSync('sh',['-c',command],{cwd:dir,encoding:'utf8'});
    assert.equal(run().status,0);
    put('evidence-association-current.json',{runId:'run-a',complete:true,dryRun:false,errors:0,results:[{observationId:'obs-b'}]});
    assert.notEqual(run().status,0);
    put('evidence-association-current.json',{runId:'run-b',complete:true,dryRun:false,errors:0,results:[{observationId:'obs-a'}]});
    assert.notEqual(run().status,0);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test('workflow sintético usa pruebas aisladas sin secretos ni disparadores automáticos', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/c2-isolated-local.yml', import.meta.url), 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/codex\/fase2-p0'/);
  assert.match(workflow, /RADARRISAS_TEST_OPERATIONAL_ENTRY: 'true'/);
  assert.match(workflow, /npm run test:supabase/);
  assert.doesNotMatch(workflow, /\bsecrets\.|\bschedule:|\bpush:|SUPABASE_(?:URL|.*KEY|.*PASSWORD)/);
});

test('etapas de escritura y verificación están conectadas pero bloqueadas en remoto', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/staging-discover-events.yml', import.meta.url), 'utf8');
  assert.match(workflow, /RADARRISAS_C2_REMOTE_WRITES_BLOCKED: 'true'/);
  for (const name of ['Registrar observaciones persistentes (bloqueado)', 'Asociar observaciones persistidas (bloqueado)']) {
    const start = workflow.indexOf(`- name: ${name}`);
    assert.ok(start >= 0);
    const next = workflow.indexOf('\n      - name:', start + 1);
    assert.match(workflow.slice(start, next), /if: env\.RADARRISAS_C2_REMOTE_WRITES_BLOCKED == 'false'/);
  }
  const verifier = workflow.slice(workflow.indexOf('\n  verify-associated:'));
  assert.match(verifier, /needs: discover/);
  assert.match(verifier, /if: github\.ref == 'refs\/heads\/codex\/fase2-p0' && false/);
  assert.match(verifier, /environment: staging-verifier/);
  assert.match(verifier, /discovery-source-manifest\.json/);
  assert.match(verifier, /evidence-association-current\.json/);
  assert.match(verifier, /verify-and-evaluate-associated-staging\.mjs/);
  assert.doesNotMatch(verifier, /STAGING_SUPABASE_AUTOMATION|SERVICE_ROLE/);
});

test('el ingreso de cartelera pública permanece en dry-run incluso si se solicita escritura', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/staging-discover-events.yml', import.meta.url), 'utf8');
  const start = workflow.indexOf('- name: Ingestar candidatos mediante RPC protegida');
  const end = workflow.indexOf('\n      - name:', start + 1);
  assert.ok(start >= 0 && end > start);
  const step = workflow.slice(start, end);
  assert.match(step, /RADARRISAS_WRITE_ENABLED: 'false'/);
  assert.doesNotMatch(step, /inputs\.write_enabled|vars\.RADARRISAS_WRITE_ENABLED/);
});
