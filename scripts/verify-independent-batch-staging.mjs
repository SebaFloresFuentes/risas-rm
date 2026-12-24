// Verificador independiente por lotes para STAGING (modo sombra).
//
//   RADARRISAS_PIPELINE_RUN_ID=<uuid> node scripts/verify-independent-batch-staging.mjs
//
// Entrada: los artefactos de UNA ejecución de descubrimiento en data/
// (observaciones, observaciones persistidas y asociación con candidatas).
// Salida: data/independent-batch/<runId>/ con la evidencia individual de cada
// función (<observationId>.json) y summary.json con cobertura y motivos.
//
// - Simulación por defecto. Con RADARRISAS_VERIFIER_WRITE_ENABLED=true registra
//   verificaciones en staging (nunca publica: no llama a ningún RPC de
//   publicación). Requiere la identidad exclusiva del verificador.
// - Un solo lote a la vez (lock del núcleo que sobrevive a SIGKILL).
// - Cada par se reclama en la base antes de la solicitud; una intención sin
//   resultado solo se reconcilia en modo lectura y nunca se reenvía.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { acquireProcessFileLock } from './lib/process-file-lock.mjs';
import { c2SyntheticMode } from './lib/c2-synthetic.mjs';
import { readScope } from './lib/verify-source-run-guard.mjs';
import { INPUT_FILES, SCOPE_FILE, validateCoverageScope } from './lib/coverage-scope.mjs';
import { REQUEST_BUDGET_HARD, readRequestLedger } from './lib/independent-source-fetch.mjs';
import { UUID, batchMetrics, batchOptions, buildPairs, reconcilePending, runBatch, selectBatch } from './lib/independent-batch.mjs';

const project = 'stckxqupsgcaifpwpshv', url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const email = process.env.SUPABASE_VERIFIER_EMAIL, password = process.env.SUPABASE_VERIFIER_PASSWORD, key = process.env.SUPABASE_PUBLISHABLE_KEY;
const subject = process.env.RADARRISAS_VERIFIER_EXPECTED_SUB;
if (url !== `https://${project}.supabase.co` || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT !== project) throw new Error('Solo staging');
if (!email || !password || !key || !UUID.test(subject ?? '')) throw new Error('Faltan credenciales exclusivas o identidad esperada del verificador');
if (process.env.SUPABASE_AUTOMATION_EMAIL || process.env.SUPABASE_AUTOMATION_PASSWORD || process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('El entorno contiene credenciales de otra identidad');
if (c2SyntheticMode()) throw new Error('El lote real no se ejecuta en modo sintético C.2');
const runId = process.env.RADARRISAS_PIPELINE_RUN_ID;
if (!UUID.test(runId ?? '')) throw new Error('Ejecución inválida');
const writeEnabled = process.env.RADARRISAS_VERIFIER_WRITE_ENABLED === 'true';
const verifyOnly = process.env.RADARRISAS_VERIFY_ONLY === 'true';
const options = batchOptions(process.env);
// Presupuesto EFECTIVO de peticiones del lote (cada redirección cuenta): máximos duros 100 en total y 40 por fuente.
// Cada par se verifica en un proceso hijo; el padre le pasa el consumo acumulado y el hijo lo aplica en cada petición.
const reqNum = (name, fallback) => (process.env[name] === undefined || process.env[name] === '' ? fallback : Number(process.env[name]));
const requestCaps = { total: reqNum('RADARRISAS_BATCH_MAX_REQUESTS', REQUEST_BUDGET_HARD.total), perSource: reqNum('RADARRISAS_BATCH_MAX_REQUESTS_PER_SOURCE', REQUEST_BUDGET_HARD.perSource) };
if (!Number.isInteger(requestCaps.total) || requestCaps.total < 1 || requestCaps.total > REQUEST_BUDGET_HARD.total || !Number.isInteger(requestCaps.perSource) || requestCaps.perSource < 1 || requestCaps.perSource > REQUEST_BUDGET_HARD.perSource) throw new Error('Presupuesto de peticiones fuera de rango');
const requestLedger = fileURLToPath(new URL(`independent-batch/${runId}/requests.ledger`, new URL('../data/', import.meta.url)));
let requestUsage = { used: 0, bySource: {}, exhausted: null };

const data = new URL('../data/', import.meta.url);
const readJson = async (name) => JSON.parse(await readFile(new URL(name, data), 'utf8'));
// Recuperación: el alcance lo calculó la guardia y solo vale para la corrida autorizada.
const allowedSources = verifyOnly ? readScope(await readJson('verify-scope.json'), runId) : null;
// Cobertura por fuente (propuesta C): en el flujo de staging el alcance es obligatorio y se valida contra la salida del trabajo `discover`
// y los archivos descargados; ausente, alterado o de otra corrida => se detiene antes de cualquier petición. Es independiente de la recuperación B.
let coverageScope = null;
if (process.env.RADARRISAS_COVERAGE_SCOPE_REQUIRED === 'true') {
  if (verifyOnly) throw new Error('El alcance por cobertura y la recuperación B son excluyentes');
  const text = async (name) => { try { return await readFile(new URL(name, data), 'utf8'); } catch (error) { if (error.code === 'ENOENT') return undefined; throw error; } };
  const files = {};
  for (const name of Object.values(INPUT_FILES)) files[name] = await text(name);
  coverageScope = validateCoverageScope({ scopeText: await text(SCOPE_FILE), files, expected: { digest: process.env.RADARRISAS_COVERAGE_DIGEST, state: process.env.RADARRISAS_COVERAGE_STATE,
    pipelineRunId: runId, github: { repository: process.env.GITHUB_REPOSITORY, runId: process.env.GITHUB_RUN_ID, runNumber: process.env.GITHUB_RUN_NUMBER, sha: process.env.GITHUB_SHA } } });
}
const pairs = buildPairs({ runId, observations: await readJson('event-evidence-observations.json'),
  persisted: await readJson('persisted-evidence-current.json'), association: await readJson('evidence-association-current.json') });

const versionHash = createHash('sha256');
for (const file of ['./verify-independent-batch-staging.mjs', './lib/independent-batch.mjs', './lib/coverage-scope.mjs', './verify-independent-source-staging.mjs', './lib/independent-source-verifier.mjs', './lib/independent-source-fetch.mjs','./lib/comedypass-store-api.mjs', './lib/club-san-miguel.mjs', './lib/palermo.mjs', './lib/event-normalization.mjs', './lib/evidence-assessment.mjs', '../data/rm-communes.json', '../package-lock.json']) {
  versionHash.update(await readFile(new URL(file, import.meta.url)));
}
const verifierVersion = `sha256-${versionHash.digest('hex')}`;

// Una sesión del verificador, renovada antes de caducar.
let session = null;
async function token() {
  if (session && session.exp > Date.now() / 1000 + 120) return session.token;
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', redirect: 'error', headers: { apikey: key, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }), signal: AbortSignal.timeout(15000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) throw new Error('No se obtuvo una sesión de verificador');
  const claims = JSON.parse(Buffer.from(body.access_token.split('.')[1] ?? '', 'base64url').toString('utf8'));
  if (claims.role !== 'radarrisas_verifier' || claims.sub !== subject || !(Number(claims.exp) > Date.now() / 1000 + 30)) throw new Error('El token no corresponde a un verificador activo');
  session = { token: body.access_token, exp: Number(claims.exp) };
  return session.token;
}
async function rpc(name, body) {
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, { method: 'POST', redirect: 'error', headers: { apikey: key, authorization: `Bearer ${await token()}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`http_${response.status}`);
  return response.json();
}

const outDir = new URL(`independent-batch/${runId}/`, data);
await mkdir(outDir, { recursive: true, mode: 0o700 });
const stateUrl = new URL('state.json', outDir);
const atomic = async (target, value) => {
  const tmp = new URL(`${target.pathname.split('/').pop()}.tmp`, outDir);
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await rename(tmp, target);
};
const release = await acquireProcessFileLock(fileURLToPath(new URL('lock', outDir)));
try {
  let state = { kind: 'radarrisas-independent-batch-state', version: 1, runId, entries: {} };
  try { state = await readJson(`independent-batch/${runId}/state.json`); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (state.version !== 1 || state.runId !== runId || typeof state.entries !== 'object') throw new Error('Estado del lote incompatible');
  const save = (s) => atomic(stateUrl, s);
  const startedAt = new Date().toISOString();

  const reconciled = writeEnabled ? await reconcilePending({ state, save,
    lookup: ({ observationId, verificationRunId }) => rpc('radarrisas_reconcile_verification_v1', { p_observation_id: observationId, p_run_id: verificationRunId }) }) : [];

  const selection = selectBatch({ pairs, checkpoint: state, verifierVersion, options, allowedSources, coverageSources: coverageScope?.allowedSources ?? null });
  const verify = ({ observationId, verificationRunId }) => {
    const child = spawnSync(process.execPath, [new URL('./verify-independent-source-staging.mjs', import.meta.url).pathname, observationId], {
      encoding: 'utf8', timeout: 60000, maxBuffer: 256000,
      env: { ...process.env, RADARRISAS_VERIFIER_WRITE_ENABLED: writeEnabled ? 'true' : 'false', RADARRISAS_VERIFIER_ATTEST_TICKET_LINK: 'false', RADARRISAS_VERIFIER_ATTEST_YEAR: 'false', RADARRISAS_VERIFICATION_RUN_ID: verificationRunId, RADARRISAS_REQ_CAPS: JSON.stringify({ ...requestCaps, minIntervalMs: options.sourceIntervalMs }), RADARRISAS_REQ_LEDGER: requestLedger },
    });
    // El consumo se lee SIEMPRE del libro (aunque el hijo termine por tiempo o error): nunca se recupera presupuesto.
    const ledger = readRequestLedger(requestLedger);
    requestUsage = { used: ledger.used, bySource: ledger.bySource, exhausted: requestUsage.exhausted };
    if (child.status !== 0) throw new Error('Error de verificación');
    const parsed = JSON.parse(child.stdout);
    if (parsed.requests?.exhausted) requestUsage.exhausted = requestUsage.exhausted ?? parsed.requests.exhausted;
    return parsed;
  };
  const outcomes = await runBatch({ selected: selection.selected, state, writeEnabled, verifierVersion, verify, save, options,
    claim: (pair) => rpc('radarrisas_claim_verification_v1', { p_pipeline_run_id: runId, p_candidate_id: pair.candidateId, p_observation_id: pair.observationId }),
    writeEvidence: (evidence) => atomic(new URL(`${evidence.observationId}.json`, outDir), evidence) });
  { const ledger = readRequestLedger(requestLedger); requestUsage = { used: ledger.used, bySource: ledger.bySource, exhausted: requestUsage.exhausted }; }
  const summary = { ...batchMetrics({ runId, considered: selection.considered, selection, outcomes, writeEnabled, verifierVersion, startedAt, finishedAt: new Date().toISOString() }),
    reconciled: reconciled.length, options, requests: { caps: requestCaps, ...requestUsage }, scope: verifyOnly ? { verifyOnly: true, allowedSources } : { verifyOnly: false },
    coverageScope: coverageScope ? { state: coverageScope.state, partial: coverageScope.partial, verifiedSources: coverageScope.allowedSources, excludedSources: coverageScope.excludedSources, digest: coverageScope.digest } : null };
  await atomic(new URL('summary.json', outDir), summary);
  console.log(JSON.stringify({ runId, writeEnabled, coverage: summary.coverage, skipped: summary.skipped, statuses: summary.statuses }));
  if (outcomes.some((o) => ['outcome_unknown', 'claim_outcome_unknown', 'verification_error'].includes(o.status))) process.exitCode = 1;
} finally { await release(); }
