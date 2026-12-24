// Ejecutor de la guardia de recuperación. Dos fases, sin secretos ni escrituras:
//   remote: valida el despacho y la corrida original con la API de GitHub.
//   files:  valida los archivos del artefacto y escribe data/verify-scope.json.
import { appendFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { RECOVERY_AUTHORIZATION as AUTH, buildScope, validateArtifactFiles, validateDispatch, validateRecoveryRun } from './lib/verify-source-run-guard.mjs';

const env = process.env;
const phase = process.argv[2];

async function api(path) {
  const response = await fetch(`https://api.github.com/repos/${AUTH.repository}${path}`, {
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${env.GITHUB_TOKEN}`, 'x-github-api-version': '2022-11-28' },
    redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Recuperación rechazada: la API respondió ${response.status}`);
  return response.json();
}

if (phase === 'remote') {
  validateDispatch({
    github: { eventName: env.GITHUB_EVENT_NAME, ref: env.GITHUB_REF, repository: env.GITHUB_REPOSITORY, actorId: env.GITHUB_ACTOR_ID, actor: env.GITHUB_ACTOR, triggeringActor: env.GITHUB_TRIGGERING_ACTOR, runAttempt: env.GITHUB_RUN_ATTEMPT, runId: env.GITHUB_RUN_ID },
    inputs: { verify_only_run_id: env.INPUT_VERIFY_ONLY_RUN_ID, verify_only_confirmation: env.INPUT_VERIFY_ONLY_CONFIRMATION, shadow_mode: env.INPUT_SHADOW_MODE === 'true', write_enabled: env.INPUT_WRITE_ENABLED === 'true', c2_synthetic_run: env.INPUT_C2_SYNTHETIC_RUN === 'true', trigger: env.INPUT_TRIGGER },
  });
  const [run, jobs, artifacts] = await Promise.all([
    api(`/actions/runs/${AUTH.runId}`),
    api(`/actions/runs/${AUTH.runId}/jobs?per_page=100`).then((b) => b.jobs),
    api(`/actions/runs/${AUTH.runId}/artifacts?per_page=100`).then((b) => b.artifacts),
  ]);
  const result = validateRecoveryRun({ run, jobs, artifacts });
  appendFileSync(env.GITHUB_OUTPUT, `run_id=${AUTH.runId}\nartifact_name=${result.artifactName}\n`);
  console.log(JSON.stringify({ ok: true, runId: AUTH.runId, artifact: result.artifactName }));
} else if (phase === 'files') {
  const dir = new URL('../data/', import.meta.url);
  const files = {};
  for (const name of Object.keys(AUTH.files)) files[name] = await readFile(new URL(name, dir));
  const scope = buildScope(validateArtifactFiles(files));
  await mkdir(dir, { recursive: true });
  await writeFile(new URL('verify-scope.json', dir), `${JSON.stringify(scope, null, 2)}\n`, { mode: 0o600 });
  console.log(JSON.stringify({ ok: true, allowedSources: scope.allowedSources, excludedSources: scope.excludedSources }));
} else {
  throw new Error('Fase desconocida');
}
