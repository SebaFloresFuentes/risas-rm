import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RECOVERY_AUTHORIZATION as AUTH } from '../lib/verify-source-run-guard.mjs';

const text = readFileSync(new URL('../../.github/workflows/staging-discover-events.yml', import.meta.url), 'utf8');
const guardCli = readFileSync(new URL('../verify-source-run-guard.mjs', import.meta.url), 'utf8');
const batchCli = readFileSync(new URL('../verify-independent-batch-staging.mjs', import.meta.url), 'utf8');
const job = (name) => {
  const start = text.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `existe ${name}`);
  const next = text.slice(start + 3).search(/\n  [a-z][\w-]*:\n/);
  return text.slice(start, next < 0 ? undefined : start + 3 + next);
};
const jobIf = (name) => job(name).match(/\n    if: (.+)\n/)[1];
// Evaluador mínimo (==, !=, !, &&, ||, literales y contextos github/inputs).
const evalIf = (expr, ctx) => {
  const body = expr.replace(/!=/g, '!==').replace(/([^!=])==([^=])/g, '$1===$2');
  assert.ok(!/[^\w\s.'()!=&|]/.test(body.replace(/'[^']*'/g, "''")), `expresión no soportada: ${body}`);
  return new Function('github', 'inputs', `return (${body});`)(ctx.github, ctx.inputs);
};
const OWNER = { event_name: 'workflow_dispatch', ref: 'refs/heads/codex/fase2-p0', actor_id: '49701603', actor: 'owner', triggering_actor: 'owner', run_attempt: '1' };
const NORMAL = { write_enabled: true, shadow_mode: true, c2_synthetic_run: false, trigger: 'manual', verify_only_run_id: '', verify_only_confirmation: '' };
const RECOVERY = { ...NORMAL, verify_only_run_id: String(AUTH.runId), verify_only_confirmation: AUTH.confirmation };

test('entradas de la recuperación: existen, son cadenas y están vacías por defecto', () => {
  for (const name of ['verify_only_run_id', 'verify_only_confirmation']) {
    assert.match(text, new RegExp(`\\n {6}${name}:\\n {8}description: "[^"]+"\\n {8}required: false\\n {8}type: string\\n {8}default: ""`));
  }
});

test('con la recuperación no corren coordinate ni discover (sin descubrimiento ni ingesta); sin ella, todo igual', () => {
  assert.match(jobIf('coordinate'), /inputs\.verify_only_run_id == ''/);
  assert.match(job('discover'), /needs: coordinate/);
  assert.equal(evalIf(jobIf('coordinate'), { github: OWNER, inputs: NORMAL }), true);
  assert.equal(evalIf(jobIf('coordinate'), { github: OWNER, inputs: RECOVERY }), false);
  // discover depende de coordinate (éxito implícito): omitido coordinate, discover y shadow-verify se omiten.
  assert.match(job('discover'), /needs\.coordinate\.outputs\.proceed == 'true'/);
  assert.match(job('shadow-verify'), /needs: discover/);
  // Propuesta C: always() solo con discover exitoso o fallido ÚNICAMENTE por cobertura parcial con ingesta correcta (salidas explícitas).
  assert.match(jobIf('shadow-verify'), /^always\(\) && /);
  assert.match(jobIf('shadow-verify'), /\(needs\.discover\.result == 'success' \|\| \(needs\.discover\.result == 'failure' && needs\.discover\.outputs\.ingest_ok == 'true' && needs\.discover\.outputs\.coverage_state == 'partial'\)\)/);
  assert.doesNotMatch(job('shadow-verify'), /!cancelled\(\)|failure\(\)\s*&&/);
});

test('verify-guard y verify-only solo corren en la recuperación del propietario, primer intento', () => {
  for (const name of ['verify-guard', 'verify-only']) {
    const cond = jobIf(name);
    assert.equal(evalIf(cond, { github: OWNER, inputs: RECOVERY }), true, `${name}: recuperación del propietario`);
    assert.equal(evalIf(cond, { github: OWNER, inputs: NORMAL }), false, `${name}: despacho normal`);
    const rejected = {
      'otro actor': [{ ...OWNER, actor_id: '1234' }, RECOVERY],
      'relanzado por otro': [{ ...OWNER, triggering_actor: 'otro' }, RECOVERY],
      'reintento': [{ ...OWNER, run_attempt: '2' }, RECOVERY],
      'rama distinta': [{ ...OWNER, ref: 'refs/heads/main' }, RECOVERY],
      'evento distinto': [{ ...OWNER, event_name: 'push' }, RECOVERY],
      'sin escritura': [OWNER, { ...RECOVERY, write_enabled: false }],
      'sin modo sombra': [OWNER, { ...RECOVERY, shadow_mode: false }],
      'C.2 sintética': [OWNER, { ...RECOVERY, c2_synthetic_run: true }],
      'programador externo': [OWNER, { ...RECOVERY, trigger: 'external_schedule' }],
    };
    for (const [why, [github, inputs]] of Object.entries(rejected)) assert.equal(evalIf(cond, { github, inputs }), false, `${name}: ${why}`);
  }
  assert.match(job('verify-only'), /needs: verify-guard/);
});

test('verify-guard: solo lectura, sin entorno ni secretos', () => {
  const guard = job('verify-guard');
  assert.doesNotMatch(guard, /environment:/);
  assert.doesNotMatch(guard, /secrets\./);
  assert.match(guard, /permissions:\n {6}actions: read\n {6}contents: read/);
  assert.match(guard, /node scripts\/verify-source-run-guard\.mjs remote/);
});

test('verify-only: entorno staging-verifier, credenciales exclusivas del verificador y sin publicación ni automatización', () => {
  const only = job('verify-only');
  assert.match(only, /environment: staging-verifier/);
  assert.match(only, /permissions:\n {6}actions: read\n {6}contents: read/);
  const secrets = [...only.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]).sort();
  assert.deepEqual(secrets, ['STAGING_VERIFIER_EMAIL', 'STAGING_VERIFIER_PASSWORD', 'STAGING_VERIFIER_SUPABASE_PUBLISHABLE_KEY', 'STAGING_VERIFIER_SUPABASE_URL']);
  assert.doesNotMatch(only, /publish_|STAGING_SUPABASE_AUTOMATION|SERVICE_ROLE|AUTOMATION_PASSWORD|RADARRISAS_WRITE_ENABLED|RADARRISAS_EXTERNAL_WRITE_ENABLED|RADARRISAS_C2_SYNTHETIC_ONLY: 'true'/);
  assert.match(only, /RADARRISAS_VERIFY_ONLY: 'true'/);
  assert.match(only, /verify-independent-batch-staging\.mjs/);
  assert.match(only, /RADARRISAS_EXPECTED_SUPABASE_PROJECT: stckxqupsgcaifpwpshv/);
  assert.doesNotMatch(only, /jfvvawackvodlvhrcndl/);
  // Los límites del lote no se sobrescriben: se usan los valores por defecto autorizados.
  assert.doesNotMatch(only, /RADARRISAS_BATCH_/);
});

test('verify-only: el artefacto sale de la corrida validada por la guardia, no de una entrada libre', () => {
  const only = job('verify-only');
  const download = only.slice(only.indexOf('Recuperar el artefacto'), only.indexOf('Validar archivos'));
  assert.match(download, /name: \$\{\{ needs\.verify-guard\.outputs\.artifact_name \}\}/);
  assert.match(download, /run-id: \$\{\{ needs\.verify-guard\.outputs\.run_id \}\}/);
  assert.doesNotMatch(only.slice(only.indexOf('\n    steps:')), /inputs\.verify_only_run_id|github\.event\.inputs/, 'los pasos no leen la corrida de una entrada');
  assert.ok(only.indexOf('verify-source-run-guard.mjs files') < only.indexOf('verify-independent-batch-staging.mjs'), 'los archivos se validan antes del lote');
  assert.match(only, /risas-rm-recovery-verifier-\$\{\{ github\.run_number \}\}-\$\{\{ github\.run_attempt \}\}/);
});

test('la autorización no se parametriza: ni el script ni el lote leen otra corrida del entorno', () => {
  assert.doesNotMatch(guardCli, /RUN_ID_OVERRIDE|AUTH\.runId\s*=|process\.argv\[3\]/);
  assert.match(guardCli, /AUTH\.runId/);
  assert.match(batchCli, /verifyOnly \? readScope\(await readJson\('verify-scope\.json'\), runId\) : null/);
});

test('ningún trabajo de recuperación añade disparadores ni cron', () => {
  const on = text.slice(text.indexOf('\non:\n'), text.indexOf('\npermissions:'));
  assert.deepEqual([...on.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]), ['push', 'workflow_dispatch']);
  assert.doesNotMatch(on, /cron:/);
});

test('verify-guard: el checkout parcial (scripts y lib) basta para cargar la guardia', () => {
  const guard = job('verify-guard');
  assert.match(guard, /sparse-checkout: \|\n {12}scripts\n {12}lib\n/);
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const tmp = mkdtempSync(join(tmpdir(), 'guard-'));
  try {
    cpSync(join(root, 'scripts'), join(tmp, 'scripts'), { recursive: true });
    cpSync(join(root, 'lib'), join(tmp, 'lib'), { recursive: true });
    const run = spawnSync(process.execPath, ['scripts/verify-source-run-guard.mjs', 'fase-inexistente'], { cwd: tmp, encoding: 'utf8' });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /Fase desconocida/, 'las importaciones se resuelven y falla cerrado por la fase');
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
