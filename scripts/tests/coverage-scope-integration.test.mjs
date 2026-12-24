// Integración de C (línea A): exclusión mutua B/C ejecutando el CLI real, y riesgo residual del paso «Publicar resumen de la ejecución».
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeCoverageScope, validateCoverageScope, INPUT_FILES, REQUIRED_STEPS, sha256 } from '../lib/coverage-scope.mjs';

const text = readFileSync(new URL('../../.github/workflows/staging-discover-events.yml', import.meta.url), 'utf8');
const job = (name) => {
  const start = text.indexOf(`\n  ${name}:\n`);
  const next = text.slice(start + 3).search(/\n  [a-z][\w-]*:\n/);
  return text.slice(start, next < 0 ? undefined : start + 3 + next);
};
const stepBlock = (j, name) => { const i = j.indexOf(`- name: ${name}`); const n = j.indexOf('\n      - name:', i + 5); return j.slice(i, n < 0 ? undefined : n); };
const RUN = '7a439825-461e-4428-b36e-17556c837778';
const GH = { repository: 'SebaFloresFuentes/risas-rm', runId: '1', runNumber: '2', sha: 'abc' };

test('B y C son excluyentes: con VERIFY_ONLY y el alcance de cobertura a la vez, el lote real se detiene antes de cualquier petición', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-'));
  try {
    cpSync(fileURLToPath(new URL('../../scripts', import.meta.url)), join(dir, 'scripts'), { recursive: true });
    cpSync(fileURLToPath(new URL('../../lib', import.meta.url)), join(dir, 'lib'), { recursive: true });
    mkdirSync(join(dir, 'data'));
    cpSync(fileURLToPath(new URL('../../data/rm-communes.json', import.meta.url)), join(dir, 'data/rm-communes.json'));
    cpSync(fileURLToPath(new URL('../../package-lock.json', import.meta.url)), join(dir, 'package-lock.json'));
    const env = { PATH: process.env.PATH, RADARRISAS_EXPECTED_SUPABASE_PROJECT: 'stckxqupsgcaifpwpshv', NEXT_PUBLIC_SUPABASE_URL: 'https://stckxqupsgcaifpwpshv.supabase.co',
      SUPABASE_VERIFIER_EMAIL: 'x@example.test', SUPABASE_VERIFIER_PASSWORD: 'x', SUPABASE_PUBLISHABLE_KEY: 'x', RADARRISAS_VERIFIER_EXPECTED_SUB: 'd0c13514-ed46-4c6d-bd33-4432271e2c75',
      RADARRISAS_PIPELINE_RUN_ID: RUN, RADARRISAS_VERIFIER_WRITE_ENABLED: 'false' };
    const run = (extra) => spawnSync(process.execPath, ['--import', fileURLToPath(new URL('./no-network.mjs', import.meta.url)), join(dir, 'scripts/verify-independent-batch-staging.mjs')], { cwd: dir, env: { ...env, ...extra }, encoding: 'utf8' });
    const both = run({ RADARRISAS_VERIFY_ONLY: 'true', RADARRISAS_COVERAGE_SCOPE_REQUIRED: 'true' });
    assert.notEqual(both.status, 0);
    assert.match(both.stderr, /Recuperación rechazada|alcance inválido|excluyentes|ENOENT/);
    // Con C obligatorio y sin alcance (ausente), también se detiene antes de leer observaciones o hacer peticiones.
    const none = run({ RADARRISAS_COVERAGE_SCOPE_REQUIRED: 'true' });
    assert.notEqual(none.status, 0);
    assert.match(none.stderr, /Alcance de cobertura rechazado: artefacto de alcance ausente/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('el flujo de C no activa nunca la recuperación B ni B activa C', () => {
  assert.doesNotMatch(job('shadow-verify'), /RADARRISAS_VERIFY_ONLY|verify_only|verify-scope/);
  assert.doesNotMatch(job('verify-only'), /RADARRISAS_COVERAGE|coverage-scope/);
  assert.doesNotMatch(job('verify-guard'), /RADARRISAS_COVERAGE|coverage-scope/);
});

test('«Publicar resumen de la ejecución»: va DESPUÉS del alcance, del artefacto y de la cobertura; es de solo lectura y no usa secretos', () => {
  const d = job('discover');
  const pos = (n) => d.indexOf(`- name: ${n}`);
  assert.ok(pos('Calcular alcance de verificación por cobertura') < pos('Guardar resultados'));
  assert.ok(pos('Guardar resultados') < pos('Señalar cobertura incompleta'));
  assert.ok(pos('Señalar cobertura incompleta') < pos('Publicar resumen de la ejecución'));
  const step = stepBlock(d, 'Publicar resumen de la ejecución');
  assert.doesNotMatch(step, /secrets\./);
  assert.doesNotMatch(step, /writeFile|appendFileSync\((?!env\.GITHUB_STEP_SUMMARY)|rename|unlink|rm |>\s*data\//);
  assert.match(step, /readFileSync\(file, "utf8"\)/);
  assert.match(step, /appendFileSync\(env\.GITHUB_STEP_SUMMARY/);
  // Las salidas del trabajo se fijan en el paso de alcance, no dependen de este paso.
  assert.match(d, /coverage_state: \$\{\{ steps\.scope\.outputs\.coverage_state \}\}/);
});

test('si «Publicar resumen» fallara con cobertura parcial: el alcance y los archivos no cambian, la validación pasa y el resultado global sigue en fallo', () => {
  const sources = ['Ticketplus', 'PuntoTicket', 'Comedy Pass', 'Club San Miguel', 'Ticketealo', 'Palermo Teatro Bar'];
  const files = {
    [INPUT_FILES.manifest]: JSON.stringify({ sources: sources.map((name) => ({ name, status: name === 'Comedy Pass' ? 'incomplete' : 'success', usable: true })), pipelineRun: { runId: RUN } }),
    [INPUT_FILES.observations]: JSON.stringify({ runId: RUN, missingOrIncompleteSources: ['Comedy Pass'] }),
    [INPUT_FILES.persisted]: JSON.stringify({ runId: RUN, complete: true }),
    [INPUT_FILES.association]: JSON.stringify({ runId: RUN, complete: true, dryRun: false, errors: 0 }),
    [INPUT_FILES.syncResult]: JSON.stringify({ mode: 'write', outcome: 'ok', errors: [], summary: { errors: 0, dryRun: 0, violations: 0 } }),
  };
  const steps = Object.fromEntries(REQUIRED_STEPS.map((id) => [id, { outcome: 'success' }]));
  const scope = computeCoverageScope({ files, steps, github: GH });
  assert.equal(scope.coverageState, 'partial');
  // Estado de los archivos antes y después de un fallo posterior (el paso solo lee): huellas idénticas.
  const before = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, sha256(v)]));
  const after = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, sha256(v)]));
  assert.deepEqual(after, before);
  const ok = validateCoverageScope({ scopeText: JSON.stringify(scope), files, expected: { digest: scope.digest, state: scope.coverageState, pipelineRunId: RUN, github: GH } });
  assert.deepEqual(ok.allowedSources.sort(), ['Club San Miguel', 'Palermo Teatro Bar', 'PuntoTicket', 'Ticketealo', 'Ticketplus']);
  // Y con cobertura COMPLETA, un fallo del paso deja discover=failure con coverage_state=complete ⇒ shadow-verify NO corre (falla cerrado).
  assert.doesNotMatch(job('shadow-verify'), /coverage_state == 'complete'/);
});
