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
  // Bloqueado por defecto; solo el modo sombra del propietario lo levanta.
  const block = workflow.match(/^ {6}RADARRISAS_C2_REMOTE_WRITES_BLOCKED: (.+)$/m)?.[1];
  assert.equal(block, "${{ (inputs.shadow_mode && inputs.write_enabled && !inputs.c2_synthetic_run && inputs.trigger != 'external_schedule' && github.actor_id == '49701603' && github.triggering_actor == github.actor) && 'false' || 'true' }}");
  assert.equal((workflow.match(/RADARRISAS_C2_REMOTE_WRITES_BLOCKED:/g) ?? []).length, 1);
  for (const name of ['Registrar observaciones persistentes (bloqueado)', 'Asociar observaciones persistidas (bloqueado)']) {
    const start = workflow.indexOf(`- name: ${name}`);
    assert.ok(start >= 0);
    const next = workflow.indexOf('\n      - name:', start + 1);
    assert.match(workflow.slice(start, next), /if: env\.RADARRISAS_C2_REMOTE_WRITES_BLOCKED == 'false'/);
  }
  const verifier = workflow.slice(workflow.indexOf('\n  verify-associated:'));
  assert.match(verifier, /needs: discover/);
  assert.match(verifier, /if: github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/codex\/fase2-p0' && inputs\.c2_synthetic_run/);
  assert.match(verifier, /RADARRISAS_C2_SYNTHETIC_ONLY: 'true'/);
  assert.match(verifier, /risas-rm-verifier-\$\{\{ github\.run_number \}\}-\$\{\{ github\.run_attempt \}\}/);
  assert.doesNotMatch(verifier, /RADARRISAS_RECOVER_LOST_CHECKPOINT/);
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

const stepOf = (workflow, name) => {
  const start = workflow.indexOf(`- name: ${name}`);
  assert.ok(start >= 0, name);
  const next = workflow.indexOf('\n      - name:', start + 1);
  return workflow.slice(start, next < 0 ? undefined : next);
};

test('ruta sintética C.2: apagada por defecto, exclusiva de staging y aislada de la ruta real', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/staging-discover-events.yml', import.meta.url), 'utf8');
  const input = workflow.slice(workflow.indexOf('c2_synthetic_run:'), workflow.indexOf('permissions:'));
  assert.match(input, /type: boolean/);
  assert.match(input, /default: false/);
  assert.match(workflow, /RADARRISAS_C2_SYNTHETIC_ONLY: \$\{\{ inputs\.c2_synthetic_run && 'true' \|\| 'false' \}\}/);
  assert.match(workflow, /RADARRISAS_EXPECTED_SUPABASE_PROJECT: stckxqupsgcaifpwpshv/);
  assert.match(stepOf(workflow, 'Ejecutar pruebas de extractores'), /RADARRISAS_C2_SYNTHETIC_ONLY: 'false'/);
  assert.match(stepOf(workflow, 'Ingestar candidatos mediante RPC protegida'), /if: .*!inputs\.c2_synthetic_run/);
  for (const name of ['Ingestar fixture sintética C.2', 'Registrar observación sintética C.2', 'Asociar observación sintética C.2']) {
    const step = stepOf(workflow, name);
    assert.match(step, /if: .*inputs\.c2_synthetic_run/);
    assert.doesNotMatch(step, /!inputs\.c2_synthetic_run|inputs\.write_enabled/);
    assert.match(step, /RADARRISAS_WRITE_ENABLED: 'true'/);
  }
  assert.match(stepOf(workflow, 'Ingestar fixture sintética C.2'), /RADARRISAS_CANDIDATES_ONLY: 'true'/);
  // Only staging-scoped secrets may be referenced by this workflow.
  const secrets = [...workflow.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]);
  assert.ok(secrets.length > 0);
  assert.deepEqual(secrets.filter((name) => !name.startsWith('STAGING_')), []);
  // The registration-only push trigger is covered by workflow-separation.test.mjs.
  assert.doesNotMatch(workflow, /\bschedule:|jfvvawackvodlvhrcndl|SERVICE_ROLE/);
});

test('los workflows productivos nunca activan el modo sintético C.2', () => {
  for (const name of ['discover-events.yml', 'verify-commercial.yml']) {
    const workflow = readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(workflow, /RADARRISAS_C2_SYNTHETIC_ONLY|c2_synthetic_run|stckxqupsgcaifpwpshv/, name);
  }
});

test('modo sombra: lote de verificación sin publicación, solo del propietario y con su propio artefacto', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/staging-discover-events.yml', import.meta.url), 'utf8');
  const start = workflow.indexOf('\n  shadow-verify:');
  assert.ok(start > 0);
  const job = workflow.slice(start);
  assert.equal(workflow.indexOf('\n  ', start + 3) === -1 || !/\n  [a-z-]+:\n/.test(job.slice(3)), true, 'shadow-verify es el último job');
  assert.match(job, /needs: discover/);
  assert.match(job, /if: always\(\) && github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/codex\/fase2-p0' && \(needs\.discover\.result == 'success' \|\| \(needs\.discover\.result == 'failure' && needs\.discover\.outputs\.ingest_ok == 'true' && needs\.discover\.outputs\.coverage_state == 'partial'\)\) && inputs\.shadow_mode && inputs\.write_enabled && !inputs\.c2_synthetic_run && inputs\.trigger != 'external_schedule' && github\.actor_id == '49701603' && github\.triggering_actor == github\.actor( && !inputs\.solo_cerrojo)?$/m);
  assert.match(job, /environment: staging-verifier/);
  assert.match(job, /verify-independent-batch-staging\.mjs/);
  assert.match(job, /risas-rm-shadow-verifier-\$\{\{ github\.run_number \}\}-\$\{\{ github\.run_attempt \}\}/);
  assert.doesNotMatch(job, /publish|STAGING_SUPABASE_AUTOMATION|SERVICE_ROLE|RADARRISAS_C2_SYNTHETIC_ONLY: 'true'/);
  // La entrada existe y está apagada por defecto.
  assert.match(workflow, /shadow_mode:\n {8}description: "Modo sombra[^"]*"\n {8}required: false\n {8}type: boolean\n {8}default: false/);
});

test('modo sombra: la ingesta real de candidatas pendientes solo corre con shadow_mode, escritura del propietario y sin C.2', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/staging-discover-events.yml', import.meta.url), 'utf8');
  const start = workflow.indexOf('      - name: Ingestar candidatas reales pendientes (modo sombra)');
  assert.ok(start > 0);
  const step = workflow.slice(start, workflow.indexOf('\n      - name:', start + 10));
  assert.match(step, /if: steps\.supabase\.outputs\.available == 'true' && env\.RADARRISAS_C2_REMOTE_WRITES_BLOCKED == 'false' && inputs\.shadow_mode && inputs\.write_enabled && !inputs\.c2_synthetic_run\n/);
  assert.match(step, /RADARRISAS_CANDIDATES_ONLY: 'true'/);
  assert.match(step, /run: npm run automation:apply-sync\n$/);
  assert.doesNotMatch(step, /radarrisas_publish|SERVICE_ROLE|VERIFIER/i);
  // Antes de construir y asociar observaciones de la ejecución.
  assert.ok(start < workflow.indexOf('      - name: Construir observaciones con procedencia de la ejecución'));
});

test('D5: la transición de identidad está apagada por defecto y solo la activa el propietario en modo sombra', () => {
  const wf = readFileSync(new URL('../../.github/workflows/staging-discover-events.yml', import.meta.url), 'utf8');
  assert.match(wf, /source_id_transition:\n\s+description: "[^"]+"\n\s+required: false\n\s+type: boolean\n\s+default: false/);
  const line = wf.split('\n').find((l) => l.includes('RADARRISAS_SOURCE_ID_TRANSITION:'));
  for (const part of ['inputs.source_id_transition', 'inputs.shadow_mode', 'inputs.write_enabled', '!inputs.c2_synthetic_run', "inputs.trigger != 'external_schedule'", "github.actor_id == '49701603'", 'github.triggering_actor == github.actor', "&& 'true' || 'false'"]) assert.ok(line.includes(part), part);
  assert.equal(wf.match(/RADARRISAS_SOURCE_ID_TRANSITION/g).length, 1, 'un único punto de activación');
  for (const other of ['discover-events.yml', 'verify-commercial.yml']) {
    assert.doesNotMatch(readFileSync(new URL(`../../.github/workflows/${other}`, import.meta.url), 'utf8'), /SOURCE_ID_TRANSITION/, `${other} (producción) no la usa`);
  }
});
