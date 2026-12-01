import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";

const root = new URL("../", import.meta.url);
const container = `radarrisas-db-test-${randomUUID().slice(0, 8)}`;
const image = "postgres:17-alpine";
const password = "radarrisas-local-test";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    ...options,
  });

  if (result.status !== 0 && !options.allowFailure) {
    throw new Error(
      `${command} ${args.join(" ")} failed\n${result.stdout ?? ""}${result.stderr ?? ""}`
    );
  }

  return result;
}

function applySql(sql) {
  run(
    "docker",
    ["exec", "-i", container, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres"],
    { input: sql }
  );
}

try {
  run("docker", [
    "run", "--detach", "--rm", "--name", container,
    "--env", `POSTGRES_PASSWORD=${password}`, image,
  ]);

  let ready = false;
  let consecutiveReadyChecks = 0;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const check = run(
      "docker",
      ["exec", container, "pg_isready", "-U", "postgres"],
      { allowFailure: true }
    );
    if (check.status === 0) {
      consecutiveReadyChecks += 1;
      if (consecutiveReadyChecks >= 3) {
        ready = true;
        break;
      }
    } else {
      consecutiveReadyChecks = 0;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!ready) throw new Error("Local PostgreSQL test container did not become ready");

  for (const path of [
    "supabase/tests/fixtures/production-base.sql",
    "supabase/migrations/202611250001_add_event_commercial_availability.sql",
    "supabase/migrations/202611250002_add_automation_rpcs.sql",
    "supabase/migrations/202611250003_harden_automation_privileges.sql",
    "supabase/migrations/202611250004_add_automation_auth_hook.sql",
    "supabase/migrations/202611250005_fix_legacy_archive_rpc.sql",
    "supabase/migrations/202611260001_classify_candidate_history.sql",
    "supabase/migrations/202611260002_candidate_history_alternatives.sql",
    "supabase/migrations/202611260003_ingest_incomplete_candidates.sql",
    "supabase/migrations/202611260004_harden_incomplete_history.sql",
    "supabase/migrations/202611270001_cross_source_candidate_history.sql",
    "supabase/migrations/202611270002_guard_candidate_publication.sql",
    "supabase/migrations/202611270003_shared_ticket_url_is_not_identity.sql",
    "supabase/migrations/202611270004_prepare_source_record_identity.sql",
    "supabase/migrations/202611270005_guard_legacy_candidate_urls.sql",
    "supabase/migrations/202611270006_classify_source_record.sql",
    "supabase/migrations/202611270007_ingest_source_candidate.sql",
    "supabase/migrations/202611270008_classify_shared_urls.sql",
    "supabase/migrations/202611270009_ingest_shared_url_review.sql",
    "supabase/migrations/202611270010_queue_weak_identity_review.sql",
    "supabase/migrations/202611270011_replace_legacy_url_index.sql",
    "supabase/migrations/202611270012_preserve_source_performance.sql",
    "supabase/migrations/202611270013_classify_original_performance.sql",
    "supabase/migrations/202611270014_ingest_original_performance.sql",
    "supabase/migrations/202611270015_manual_weak_identity_candidate.sql",
    "supabase/migrations/202611270016_preserve_inferred_history_uncertainty.sql",
    "supabase/migrations/202611270017_review_incomplete_source_identity.sql",
    "supabase/migrations/202611270018_queue_incomplete_source_identity.sql",
    "supabase/migrations/202611300001_structured_event_evidence.sql",
    "supabase/migrations/202611300002_evidence_date_consistency.sql",
    "supabase/migrations/202611300003_evidence_source_association.sql",
    "supabase/migrations/202611300004_automatic_publishing_controls.sql",
    "supabase/migrations/202611300005_independent_source_verification.sql",
    "supabase/tests/database/automation.sql",
    "supabase/tests/database/candidate-history.sql",
    "supabase/tests/database/incomplete-candidate.sql",
    "supabase/tests/database/publication-guard.sql",
    "supabase/tests/database/source-identity-preparation.sql",
    "supabase/tests/database/source-history.sql",
    "supabase/tests/database/source-ingest.sql",
    "supabase/tests/database/weak-identity-review.sql",
    "supabase/tests/database/structured-evidence.sql",
    "supabase/tests/database/evidence-association.sql",
    "supabase/tests/database/automatic-publishing-controls.sql",
    "supabase/tests/database/independent-source-verification.sql",
  ]) {
    applySql(await readFile(new URL(path, root), "utf8"));
  }

  const denied = run(
    "docker",
    [
      "exec", container, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres",
      "-c", "set role anon; select public.radarrisas_archive_expired_events_v1();",
    ],
    { allowFailure: true }
  );

  if (denied.status === 0 || !/permission denied/i.test(denied.stderr)) {
    throw new Error("Anonymous invocation was not rejected as expected");
  }

  const historyDenied = run("docker", ["exec", container, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-c", "set role anon; select public.radarrisas_classify_candidate_history_v1('{}'::jsonb);"], { allowFailure: true });
  if (historyDenied.status === 0 || !/permission denied/i.test(historyDenied.stderr)) {
    throw new Error("Anonymous history lookup was not rejected");
  }
  for (const role of ["anon", "authenticated", "radarrisas_automation"]) {
    const name = role === "radarrisas_automation" ? "radarrisas_ingest_incomplete_candidate_internal_v1" : "radarrisas_ingest_incomplete_candidate_v1";
    const deniedIncomplete = run("docker", ["exec", container, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-c", `set role ${role}; select public.${name}('{}'::jsonb);`], { allowFailure: true });
    if (deniedIncomplete.status === 0 || !/permission denied/i.test(deniedIncomplete.stderr)) throw new Error(`Unexpected access: ${role} ${name}`);
    const deniedPublishInternal = run("docker", ["exec", container, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-c", `set role ${role}; select public.radarrisas_publish_candidate_internal_v1('77777777-0000-4000-8000-000000000001');`], { allowFailure: true });
    if (deniedPublishInternal.status === 0 || !/permission denied/i.test(deniedPublishInternal.stderr)) throw new Error(`Publicación interna accesible a ${role}`);
    if (role !== 'radarrisas_automation') {
      const deniedSource = run('docker', ['exec', container, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-c', `set role ${role}; select public.radarrisas_ingest_source_candidate_v1('{}'::jsonb,true);`], { allowFailure: true });
      if (deniedSource.status === 0 || !/permission denied/i.test(deniedSource.stderr)) throw new Error(`Ingesta de origen accesible a ${role}`);
    }
    if (role !== 'authenticated') {
      const deniedManual = run('docker', ['exec', container, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-c', `set role ${role}; select public.radarrisas_create_candidate_from_identity_review_v1('77777777-0000-4000-8000-000000000001');`], { allowFailure: true });
      if (deniedManual.status === 0 || !/permission denied/i.test(deniedManual.stderr)) throw new Error(`Conversión manual accesible a ${role}`);
    }
  }
  for (const role of ['anon', 'radarrisas_automation']) {
    const deniedQueue = run('docker', ['exec', container, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-c', `set role ${role}; select * from public.candidate_identity_review;`], { allowFailure: true });
    if (deniedQueue.status === 0 || !/permission denied/i.test(deniedQueue.stderr)) throw new Error(`Lectura directa de revisión accesible a ${role}`);
  }

  const evidenceObservedAt = new Date().toISOString();
  const evidencePayload = { run_id: '77777777-0000-4000-8000-000000000002', observed_at: evidenceObservedAt, extractor_version: 'v1', source: 'Ticketplus', origin_key: `origin:v1:${'a'.repeat(64)}`, source_url: 'https://example.com/concurrent-evidence', date_status: 'unknown', evidence: { fields: {}, conflicts: [] } };
  const evidenceRace = () => new Promise(resolve => {
    const child = spawn('docker', ['exec', '-i', container, 'psql', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres']);
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; }); child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', error => resolve({ code: -1, stderr: error.message }));
    child.on('close', code => resolve({ code, stdout, stderr }));
    child.stdin.end(`set request.jwt.claims = '{"role":"radarrisas_automation"}'; set role radarrisas_automation; select public.radarrisas_record_event_evidence_v1('${JSON.stringify(evidencePayload)}'::jsonb);`);
  });
  const evidenceResults = await Promise.all([evidenceRace(), evidenceRace()]);
  if (evidenceResults.some(result => result.code !== 0) || evidenceResults.filter(result => /"status": "inserted"/.test(result.stdout)).length !== 1 || evidenceResults.filter(result => /"status": "existing_observation"/.test(result.stdout)).length !== 1) throw new Error('La concurrencia de observaciones no fue idempotente');

  applySql(`insert into public.admin_users(user_id) values ('77777777-7777-4777-8777-777777777777');
    insert into public.event_candidates(id,comedian,show,event_date,event_time,venue,comuna,ticket_url,source_url) values
    ('77777777-0000-4000-8000-000000000011','Carrera Guardia','Show','2028-12-11','20:00','Sala','San Miguel','https://example.com/race1','https://example.com/race1'),
    ('77777777-0000-4000-8000-000000000012','Carrera Guardia','Show','2028-12-11','20:00','Sala','San Miguel','https://example.com/race2','https://example.com/race2');`);
  const concurrentApproval = (id) => new Promise((resolve) => {
    const child = spawn('docker', ['exec', '-i', container, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres']);
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', error => resolve({ code: -1, stderr: error.message }));
    child.on('close', code => resolve({ code, stderr }));
    child.stdin.end(`set request.jwt.claims = '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}'; set role authenticated; select public.publish_event_candidate_reviewed_v1('${id}', true);`);
  });
  const race = await Promise.all(['77777777-0000-4000-8000-000000000011', '77777777-0000-4000-8000-000000000012'].map(concurrentApproval));
  if (race.filter(result => result.code === 0).length !== 1 || !race.some(result => /ya existe/.test(result.stderr))) throw new Error('La aprobación simultánea no bloqueó el duplicado confirmado');

  const concurrentSource = (sourceId, url) => new Promise(resolve => {
    const child = spawn('docker', ['exec', '-i', container, 'psql', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres']);
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', error => resolve({ code: -1, stderr: error.message }));
    child.on('close', code => resolve({ code, stdout, stderr }));
    const payload = { source_namespace: 'ticketealo', source_id: sourceId, source_id_verified: true, original_title: 'QA concurrente', region_status: 'rm', source_url: url, ticket_url: url, event_date: '2028-12-12', event_time: '21:00' };
    child.stdin.end(`set request.jwt.claims = '{"role":"radarrisas_automation"}'; set role radarrisas_automation; select public.radarrisas_ingest_source_candidate_v1('${JSON.stringify(payload)}'::jsonb,true);`);
  });
  const same = await Promise.all([1, 2].map(() => concurrentSource('concurrent-same', 'https://example.com/source-race-same')));
  if (same.some(x => x.code !== 0) || !same.some(x => x.stdout.includes('inserted')) || !same.some(x => x.stdout.includes('existing_candidate'))) throw new Error('Ingesta concurrente de la misma identidad no fue idempotente');
  const shared = await Promise.all(['concurrent-a', 'concurrent-b'].map(id => concurrentSource(id, 'https://example.com/source-race-shared')));
  if (shared.some(x => x.code !== 0 || !x.stdout.includes('inserted'))) throw new Error('Dos identidades verificadas con URL compartida no llegaron a revisión');

  console.log("Supabase integration: all local database assertions passed.");
  console.log("Concurrent approvals: exactly one publication succeeded.");
  console.log("Concurrent source ingestion: idempotency and shared URLs passed.");
  console.log("Anonymous and unauthorized RPC invocation: rejected.");
} finally {
  run("docker", ["rm", "--force", container], { allowFailure: true });
}
