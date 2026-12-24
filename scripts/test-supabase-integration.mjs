import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { evaluateInformational } from './lib/informational-eligibility.mjs';
import { parseClubShows } from './lib/club-san-miguel.mjs';
import { structuredEvidence } from './lib/structured-evidence.mjs';
import { compareClubListing } from './lib/independent-source-verifier.mjs';
import { normalizeEventUrl } from './lib/event-normalization.mjs';
import { selectVerificationBatch } from './lib/pipeline-run.mjs';
import { coordinateAssociated, reconcileAssociated } from './lib/associated-coordinator.mjs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fetchJson } from './lib/http-client.mjs';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const root = new URL("../", import.meta.url);
const container = `radarrisas-db-test-${randomUUID().slice(0, 8)}`;
const localLabel = randomUUID();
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
    "run", "--detach", "--rm", "--name", container, "--label", `radarrisas.c2.isolated=${localLabel}`,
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
    "supabase/migrations/202612010001_automatic_publication_engine.sql",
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
    "supabase/tests/database/automatic-publication-engine.sql",
  ]) {
    applySql(await readFile(new URL(path, root), "utf8"));
  }

  if (process.env.RADARRISAS_TEST_SHARED_EVALUATOR_DRAFT === 'true') {
    applySql(await readFile(new URL('supabase/migrations/202612010002_shared_informational_evaluator.sql', root), 'utf8'));
    if(process.env.RADARRISAS_TEST_ORIGINAL_DATE_FIX==='true')applySql(await readFile(new URL('supabase/migrations/202612010003_require_confirmed_original_date.sql',root),'utf8'));
    if(process.env.RADARRISAS_TEST_EXPLICIT_YEAR_FIX==='true')applySql(await readFile(new URL('supabase/migrations/202612010004_support_verified_explicit_year.sql',root),'utf8'));
    if(process.env.RADARRISAS_TEST_RECOVERY_CYCLE==='true'){
      applySql(await readFile(new URL('supabase/migrations/202612010005_emergency_publish_lockdown.sql',root),'utf8'));
      applySql(await readFile(new URL('supabase/migrations/202612010006_restore_validated_publish_engine.sql',root),'utf8'));
    }
    if(process.env.RADARRISAS_TEST_ADMIN_CENTER==='true'){
      applySql(await readFile(new URL('supabase/migrations/202612010007_admin_control_center.sql',root),'utf8'));
      applySql(await readFile(new URL('supabase/tests/database/admin-control-center.sql',root),'utf8'));
      if(process.env.RADARRISAS_TEST_ADMIN_CONFLICT_DRAFT==='true'){
        applySql(await readFile(new URL('supabase/migrations/202612010008_admin_revision_conflict.sql',root),'utf8'));
        applySql(await readFile(new URL('supabase/tests/database/admin-control-center.sql',root),'utf8'));
        applySql(await readFile(new URL('supabase/tests/database/admin-conflict-draft.sql',root),'utf8'));
      }
      applySql("insert into auth.users(id,email) values('88888888-0000-4000-8000-000000000011','control-race@example.invalid'); insert into public.admin_users(user_id) values('88888888-0000-4000-8000-000000000011');");
      const rev=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c','select revision from public.automatic_publishing_config where singleton']).stdout.trim();
      if(!/^\d+$/.test(rev))throw new Error('Revisión administrativa inválida');
      const update=()=>new Promise(resolve=>{
        const child=spawn('docker',['exec','-i',container,'psql','-qAt','-v','ON_ERROR_STOP=1','-U','postgres']);let stderr='';
        child.stderr.on('data',chunk=>stderr+=chunk);child.on('error',error=>resolve({code:-1,stderr:error.message}));child.on('close',code=>resolve({code,stderr}));
        child.stdin.end(`set request.jwt.claims = '{"sub":"88888888-0000-4000-8000-000000000011","role":"authenticated"}'; set role authenticated; select public.radarrisas_admin_update_config_v1(${rev},'MANUAL',false,'a2-v1','{}');`);
      });
      const race=await Promise.all([update(),update()]);
      if(race.filter(r=>r.code===0).length!==1 || !race.some(r=>r.code!==0 && r.stderr.includes('configuración cambió')))throw new Error('Concurrencia administrativa no detectada');
    }
    if (process.env.RADARRISAS_TEST_DYNAMIC_ASSOCIATION === 'true') {
      applySql(await readFile(new URL('supabase/migrations/202612010009_resolve_source_observation.sql', root), 'utf8'));
      applySql(await readFile(new URL('supabase/tests/database/dynamic-source-association.sql', root), 'utf8'));
      if (process.env.RADARRISAS_TEST_BOUND_VERIFICATION === 'true') {
        applySql(await readFile(new URL('supabase/migrations/202612010010_publish_bound_verification.sql', root), 'utf8'));
        if(process.env.RADARRISAS_TEST_RECONCILIATION==='true'){
          applySql(await readFile(new URL('supabase/migrations/202612010011_reconcile_publication.sql',root),'utf8'));
          applySql(await readFile(new URL('supabase/migrations/202612010012_reconcile_verification.sql',root),'utf8'));
          applySql(await readFile(new URL('supabase/migrations/202612010014_verifier_claims_and_recovery.sql',root),'utf8'));
          for(const role of ['anon','authenticated','service_role','radarrisas_automation'])for(const fn of ['radarrisas_claim_verification_v1','radarrisas_recover_publication_binding_v1','radarrisas_recover_verification_binding_v1']){
            const allowed=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select has_function_privilege('${role}','public.${fn}(uuid,uuid,uuid)','execute')`]);
            if(allowed.stdout.trim()!=='f')throw new Error(`Acceso indebido a ${fn}: ${role}`);
          }
          for(const role of ['anon','authenticated','radarrisas_automation','radarrisas_verifier']){
            const table=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select has_table_privilege('${role}','private.radarrisas_verifier_claims','select,insert,update,delete')`]);
            if(table.stdout.trim()!=='f')throw new Error(`Acceso indebido a reclamaciones: ${role}`);
          }
          const unauthorized=run('docker',['exec',container,'psql','-v','ON_ERROR_STOP=1','-qAt','-U','postgres','-c',`set request.jwt.claims='{"role":"radarrisas_automation","sub":"77777777-0000-4000-8000-000000000099"}'; select public.radarrisas_claim_verification_v1(gen_random_uuid(),gen_random_uuid(),gen_random_uuid());`],{allowFailure:true});
          if(unauthorized.status===0 || !unauthorized.stderr.includes('Acceso no autorizado'))throw new Error('Reclamación aceptada sin verificador');
        }
        for (const role of ['anon','authenticated','radarrisas_automation']) {
          const allowed=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select has_function_privilege('${role}','public.radarrisas_publish_bound_verification_v1(uuid,uuid,uuid,uuid)','execute')`]);
          if (allowed.stdout.trim()!=='f') throw new Error(`Acceso indebido a publicación vinculada: ${role}`);
        }
      }
    }
    for (const role of ['anon','authenticated','radarrisas_automation','radarrisas_verifier']) {
      const check=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select has_function_privilege('${role}','private.radarrisas_evaluation_context_v1(uuid,timestamp with time zone)','EXECUTE'),has_function_privilege('${role}','private.radarrisas_informational_v1(jsonb,text,timestamp with time zone)','EXECUTE')`]);
      if(check.stdout.trim()!=='f|f')throw new Error(`Acceso inesperado a funciones internas: ${role}`);
    }
    const check=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select position('radarrisas_evaluation_context_v1' in pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure))>0,position('radarrisas_informational_v1' in pg_get_functiondef('public.radarrisas_diagnose_informational_v1(uuid,text,timestamp with time zone)'::regprocedure))>0"]);
    if(check.stdout.trim()!=='t|t')throw new Error('RPC o diagnóstico no reutilizan la evaluación compartida');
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
  if (process.env.RADARRISAS_TEST_SHARED_EVALUATOR_DRAFT === 'true') {
    applySql("update public.event_candidates set comuna='Providencia',editorial_notes='QA corrección editorial' where source_namespace='ticketealo' and source_record_id='concurrent-same';");
    const repeat=await concurrentSource('concurrent-same','https://example.com/source-race-same');
    if(repeat.code!==0 || !repeat.stdout.includes('existing_candidate'))throw new Error('Reingesta no idempotente tras corrección');
    const saved=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select count(*) from public.event_candidates where source_namespace='ticketealo' and source_record_id='concurrent-same' and comuna='Providencia' and editorial_notes='QA corrección editorial' and review_status='pending'"]);
    if(saved.stdout.trim()!=='1')throw new Error('Reingesta alteró corrección editorial o duplicó candidato');
  }

  // Isolated Docker-only fixtures: automatic vs manual approval, then a
  // disable transaction holding the same advisory lock before an attempt.
  applySql(`insert into auth.users(id,email) values('77777777-0000-4000-8000-000000000088','race-verifier@example.com');
    insert into private.radarrisas_verifier_principals(user_id,label) values('77777777-0000-4000-8000-000000000088','race');
    update public.automatic_publishing_config set mode='HYBRID',enabled=true,authorized_sources='{"Ticketplus":true}'::jsonb;`);
  const setupAutomaticRace = (candidateId, suffix, artist, dateStatus='confirmed', categoryStatus='confirmed', commune='Providencia', days=20, upcoming=true, originalTime='20:00', originalDateStatus='confirmed', attestYear=true) => applySql(`
    insert into public.event_candidates(id,comedian,show,event_date,event_time,venue,comuna,ticket_provider,source_url,ticket_url,source_namespace,source_record_id,source_event_date,source_event_time)
    values('${candidateId}','${artist}','QA Race Show ${suffix}',(now() at time zone 'America/Santiago')::date+(${days}),'20:00','Palermo Teatro Bar','${commune}','Ticketplus','https://ticketplus.cl/events/${suffix}','https://ticketplus.cl/events/${suffix}','ticketplus','${suffix}',(now() at time zone 'America/Santiago')::date+(${days}),'20:00');
    set request.jwt.claims='{"role":"radarrisas_automation"}'; set role radarrisas_automation;
    select set_config('test.race_obs',(public.radarrisas_record_event_evidence_v1(jsonb_build_object('run_id',gen_random_uuid(),'observed_at',now(),'extractor_version','test-v1','source','Ticketplus','source_record_id','${suffix}','origin_key','origin:v1:'||repeat('a',64),'source_url','https://ticketplus.cl/events/${suffix}','ticket_url','https://ticketplus.cl/events/${suffix}','normalized_date',((now() at time zone 'America/Santiago')::date+(${days}))::text,'normalized_time','20:00','date_status','${dateStatus}','year_inference_method',case when '${dateStatus}'='inferred' then 'synthetic' else null end,'evidence',jsonb_build_object('fields',jsonb_build_object('title',jsonb_build_object('value','QA Race Show ${suffix}','status','confirmed','provenance','fixture'),'comedy',jsonb_build_object('value','Stand Up','status','${categoryStatus}','provenance','fixture'),'venue',jsonb_build_object('value','Palermo Teatro Bar','status','confirmed','provenance','fixture'),'original_time',jsonb_build_object('value','${originalTime}','status','confirmed','provenance','fixture-official-calendar')) || case when '${dateStatus}'='inferred' and ${upcoming} then jsonb_build_object('original_date',jsonb_build_object('value',jsonb_build_object('day',extract(day from (now() at time zone 'America/Santiago')::date+(${days})),'month',extract(month from (now() at time zone 'America/Santiago')::date+(${days})),'year',null)::text,'status','${originalDateStatus}','provenance','fixture-official-calendar'),'active_upcoming_listing',jsonb_build_object('value','specific_upcoming_performance','status','confirmed','evidence','Función próxima anunciada en cartelera oficial','provenance','fixture-official-calendar')) else '{}'::jsonb end,'conflicts','[]'::jsonb)))->>'id'),false);
    select public.radarrisas_link_source_observation_v1(current_setting('test.race_obs')::uuid,'${candidateId}');
    reset role; set request.jwt.claims='{"sub":"77777777-0000-4000-8000-000000000088","role":"radarrisas_verifier"}'; set role radarrisas_verifier;
    select set_config('test.race_verification',(public.radarrisas_record_source_verification_v1(jsonb_build_object('observation_id',current_setting('test.race_obs'),'run_id',gen_random_uuid(),'checked_at',now(),'requested_url','https://ticketplus.cl/events/${suffix}','fetched_url','https://ticketplus.cl/events/${suffix}','verifier_version','test-v1','result','verified','attributes',jsonb_build_object('title','QA Race Show ${suffix}','venue','Palermo Teatro Bar','category','Stand Up','commune','Providencia','region','rm','event_date',((now() at time zone 'America/Santiago')::date+(${days}))::text,'event_time','20:00','source_record_id','${suffix}'),'conflicts','[]'::jsonb))->>'id'),false);
    select public.radarrisas_record_verified_ticket_link_v1(current_setting('test.race_verification')::uuid,'https://ticketplus.cl/events/${suffix}');
    select case when '${dateStatus}'='inferred' and '${originalDateStatus}'='confirmed' and ${attestYear} then public.radarrisas_record_verified_year_evidence_v1(current_setting('test.race_verification')::uuid,'explicit_year_from_source') else '{}'::jsonb end; reset role;`);
  const executeAsync = sql => new Promise(resolve => {
    const child=spawn('docker',['exec','-i',container,'psql','-qAt','-v','ON_ERROR_STOP=1','-U','postgres']);let stdout='',stderr='';
    child.stdout.on('data',chunk=>{stdout+=chunk;});child.stderr.on('data',chunk=>{stderr+=chunk;});child.on('error',e=>resolve({code:-1,stderr:e.message}));child.on('close',code=>resolve({code,stdout,stderr}));child.stdin.end(sql);
  });
  const autoClaims=`set request.jwt.claims='{"sub":"77777777-0000-4000-8000-000000000088","role":"radarrisas_verifier"}'; set role radarrisas_verifier;`;
  const adminClaims=`set request.jwt.claims='{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}'; set role authenticated;`;
  if(process.env.RADARRISAS_TEST_DYNAMIC_ASSOCIATION==='true' && process.env.RADARRISAS_TEST_BOUND_LOCKS==='true'){
    const candidate='77777777-0000-4000-8000-000000000049',actor='77777777-0000-4000-8000-000000000098';
    setupAutomaticRace(candidate,'qa-link-lock','QA Link Lock');
    applySql(`insert into auth.users(id,email) values('${actor}','link-lock@example.invalid'); insert into private.radarrisas_automation_principals(user_id,label) values('${actor}','local lock');`);
    const parts=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select o.id,o.run_id from public.event_evidence_observations o join public.event_evidence_links l on l.observation_id=o.id where l.candidate_id='${candidate}'`]).stdout.trim().split('|');
    const holder=executeAsync(`begin; set request.jwt.claims='{"sub":"${actor}","role":"radarrisas_automation"}'; set role radarrisas_automation; select public.radarrisas_resolve_source_observation_v1('${parts[1]}','${parts[0]}'); select pg_sleep(2); commit;`);
    let held=false;
    for(let attempt=0;attempt<30;attempt++){
      const state=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select count(*) from pg_locks where relation='public.event_candidates'::regclass and mode='ShareLock' and granted"]);
      if(Number(state.stdout.trim())>0){held=true;break;}await new Promise(resolve=>setTimeout(resolve,50));
    }
    if(!held)throw new Error('No se observó bloqueo de asociación');
    const started=Date.now();
    const writer=executeAsync("insert into public.event_candidates(comedian,show,event_date,event_time,venue,comuna) values('QA Lock Writer','QA Lock Show',current_date+90,'19:00','QA Venue','Providencia');");
    const ver=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select id from public.event_source_verifications where observation_id='${parts[0]}'`]).stdout.trim();
    const publishStarted=Date.now();
    const publishWait=executeAsync(`${autoClaims} select public.radarrisas_publish_bound_verification_v1('${candidate}','${parts[0]}','${ver}',gen_random_uuid());`).then(result=>({...result,elapsed:Date.now()-publishStarted}));
    await new Promise(resolve=>setTimeout(resolve,200));
    const waiting=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select count(*) from pg_locks where relation='public.event_candidates'::regclass and mode='RowExclusiveLock' and not granted"]);
    const w=await writer,elapsed=Date.now()-started,p=await publishWait,h=await holder;
    if(Number(waiting.stdout.trim())<1 || w.code!==0 || h.code!==0 || elapsed<500 || p.code!==0 || p.elapsed<500)throw new Error('Bloqueo de inserción o publicación en asociación no observado');
    console.log(`Dynamic association locks: candidate insert waited ${elapsed} ms and bound publication ${p.elapsed} ms while association transaction remained open`);
    const second='77777777-0000-4000-8000-000000000036';
    setupAutomaticRace(second,'qa-link-reverse','QA Link Reverse');
    const reverse=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select o.id,o.run_id,v.id from public.event_evidence_observations o join public.event_evidence_links l on l.observation_id=o.id join public.event_source_verifications v on v.observation_id=o.id where l.candidate_id='${second}'`]).stdout.trim().split('|');
    const publishing=executeAsync(`begin; ${autoClaims} select public.radarrisas_publish_bound_verification_v1('${second}','${reverse[0]}','${reverse[2]}',gen_random_uuid()); select pg_sleep(2); commit;`);
    let pubHeld=false;
    for(let attempt=0;attempt<30;attempt++){
      const state=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select count(*) from pg_locks where relation='public.event_source_verifications'::regclass and mode='ShareLock' and granted"]);
      if(Number(state.stdout.trim())>0){pubHeld=true;break;}await new Promise(resolve=>setTimeout(resolve,50));
    }
    if(!pubHeld)throw new Error('No se observó transacción de publicación');
    const associationStarted=Date.now();
    const association=await executeAsync(`set request.jwt.claims='{"sub":"${actor}","role":"radarrisas_automation"}'; set role radarrisas_automation; select public.radarrisas_resolve_source_observation_v1('${reverse[1]}','${reverse[0]}');`);
    const associationElapsed=Date.now()-associationStarted, pub=await publishing;
    if(association.code!==0 || pub.code!==0 || associationElapsed<500)throw new Error('Orden inverso de asociación y publicación falló');
    console.log(`Bound publication held ~2s: dynamic association waited ${associationElapsed} ms without deadlock`);
  }
  if(process.env.RADARRISAS_TEST_PIPELINE_E2E==='true'){
    const sqlJson = value => `'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`;
    const q = sql => run('docker',['exec','-i',container,'psql','-qAt','-v','ON_ERROR_STOP=1','-U','postgres'],{input:sql}).stdout.trim().split('\n').at(-1);
    const actor='77777777-0000-4000-8000-000000000099';
    applySql(`insert into auth.users(id,email) values('${actor}','c2-pipeline@example.invalid'); insert into private.radarrisas_automation_principals(user_id,label) values('${actor}','synthetic e2e'); update public.automatic_publishing_config set mode='HYBRID',enabled=true,authorized_sources='{"Club San Miguel":true}'::jsonb;`);
    const ingestClaims=`set request.jwt.claims='{"sub":"${actor}","role":"radarrisas_automation"}'; set role radarrisas_automation;`;
    const sourceDate=new Date(Date.now()+45*86400000).toISOString().slice(0,10);
    // Isolated HTTP fixture: never changes the production verifier's SSRF policy.
    const source=JSON.stringify([{_id:'c2-e2e-source-01',activo:true,titulo:'QA Integración Local',fechaHoraISO:`${sourceDate}T20:00:00`,hora:'20:00',categoria:'Stand Up',urlDestino:'https://ticketealo.cl/evento/c2-e2e-source-01'}]);
    const fixtureServer=createServer((_req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end(source);});
    fixtureServer.listen(0,'127.0.0.1');await once(fixtureServer,'listening');fixtureServer.unref();
    const fixtureUrl=`http://127.0.0.1:${fixtureServer.address().port}/shows`;
    const discovered=parseClubShows((await fetchJson(fixtureUrl,{retries:0,timeoutMs:1000})).json);
    if(discovered.length!==1 || discovered[0].date!==sourceDate)throw new Error('Descubrimiento sintético inválido');
    const e=discovered[0],runId=randomUUID();
    const payload={source_namespace:'club san miguel',source_id:e.sourceId,source_id_verified:true,original_title:e.name,region_status:'rm',comedian:e.name,show:e.name,event_date:e.date,event_time:e.time,venue:e.venue,comuna:'San Miguel',ticket_provider:e.source,source_url:normalizeEventUrl(e.listingUrl),ticket_url:e.url};
    const initial=JSON.parse(q(`${ingestClaims} select public.radarrisas_ingest_source_candidate_v1(${sqlJson(payload)},false);`));
    if(initial.status!=='inserted' || !initial.id)throw new Error(`Ingesta integral falló: ${JSON.stringify(initial)}`);
    const geography=JSON.parse(await readFile(new URL('../data/rm-communes.json',import.meta.url),'utf8'));
    const observation=structuredEvidence({...e,extractorVersion:'local-e2e',sourceEvidence:{originalDate:e.evidence.fechaHoraISO,originalTime:e.evidence.hora,categoryContext:e.category}},runId,new Date().toISOString(),geography);
    const persisted=JSON.parse(q(`${ingestClaims} select public.radarrisas_record_event_evidence_v1(${sqlJson(observation)});`));
    if(persisted.status!=='inserted')throw new Error('Observación integral no insertada');
    const link=JSON.parse(q(`${ingestClaims} select public.radarrisas_resolve_source_observation_v1('${runId}','${persisted.id}');`));
    if(link.status!=='inserted' || link.candidate_id!==initial.id)throw new Error('Asociación integral inválida');
    const batch=selectVerificationBatch([{id:initial.id,observationId:persisted.id,reviewStatus:'pending',performanceAt:`${sourceDate}T23:00:00Z`}]);
    if(batch.items.length!==1 || batch.items[0].observationId!==persisted.id)throw new Error('Selección integral inválida');
    let verified;
    const verify=async pair=>{
      const storedObservation=JSON.parse(q(`${autoClaims} select public.radarrisas_get_verification_observation_v1('${pair.observationId}');`));
      const second=await fetchJson(fixtureUrl,{retries:0,timeoutMs:1000});
      const compared=compareClubListing(storedObservation,second.json);
      if(compared.result!=='verified')return {observationId:pair.observationId,result:compared.result,dryRun:false};
      const verification={observation_id:pair.observationId,run_id:pair.verificationRunId,checked_at:new Date().toISOString(),requested_url:observation.source_url,fetched_url:observation.source_url,verifier_version:'local-e2e',result:compared.result,attributes:compared.attributes,conflicts:compared.conflicts};
      verified=JSON.parse(q(`${autoClaims} select public.radarrisas_record_source_verification_v1(${sqlJson(verification)});`));
      q(`${autoClaims} select public.radarrisas_record_verified_ticket_link_v1('${verified.id}','${e.url}');`);
      return {observationId:pair.observationId,verificationId:verified.id,result:compared.result,dryRun:false};
    };
    const gates=[];
    const coordinator=await coordinateAssociated({pairs:[{candidateId:initial.id,observationId:persisted.id}],enabled:true,verify,save:async()=>{},publish:async(pair,proof)=>{
    for(const [label,mode,enabled,sources] of [['disabled','HYBRID',false,{ 'Club San Miguel':true }],['manual','MANUAL',true,{ 'Club San Miguel':true }],['unauthorized','HYBRID',true,{}]]){
      applySql(`update public.automatic_publishing_config set mode='${mode}',enabled=${enabled},authorized_sources=${sqlJson(sources)};`);
      const rejected=JSON.parse(q(`${autoClaims} select public.radarrisas_publish_bound_verification_v1('${initial.id}','${persisted.id}','${verified.id}','${randomUUID()}');`));
      if(rejected.status!=='blocked')throw new Error(`Control integral ${label} no bloqueó`);
      gates.push({label,status:rejected.status,reasons:rejected.reasons});
    }
    if(q("select count(*) from public.events where comedian='QA Integración Local';")!=='0')throw new Error('Control bloqueado creó un evento');
    applySql(`update public.automatic_publishing_config set mode='HYBRID',enabled=true,authorized_sources='{"Club San Miguel":true}'::jsonb;`);
    return JSON.parse(q(`${autoClaims} select public.radarrisas_publish_bound_verification_v1('${pair.candidateId}','${pair.observationId}','${proof.verificationId}','${runId}');`));
    }});
    fixtureServer.closeAllConnections();await new Promise(resolve=>fixtureServer.close(resolve));
    const decision=coordinator[0];
    if(decision.status!=='published')throw new Error(`Motor no publicó fixture integral: ${JSON.stringify(decision)}`);
    const again=JSON.parse(q(`${ingestClaims} select public.radarrisas_ingest_source_candidate_v1(${sqlJson(payload)},false);`));
    const replay=JSON.parse(q(`${autoClaims} select public.radarrisas_publish_bound_verification_v1('${initial.id}','${persisted.id}','${verified.id}','${runId}');`));
    const totals=q(`select (select count(*) from public.events where comedian='QA Integración Local'),(select count(*) from public.automatic_publishing_decisions where candidate_id='${initial.id}' and run_id='${runId}' and result='published');`);
    if(again.id!==initial.id || again.status!=='existing_candidate' || replay.idempotent!==true || totals!=='1|1')throw new Error('La reejecución integral no fue idempotente');
    console.log(JSON.stringify({scenario:'local_synthetic_pipeline',runId,candidateId:initial.id,observationId:persisted.id,verificationId:verified.id,gates,published:1,audit:1,replay:'idempotent',source:'controlled_fixture',database:'isolated_postgresql'}));
    if(process.env.RADARRISAS_TEST_OPERATIONAL_ENTRY==='true'){
      const fixtureDir=mkdtempSync(join(tmpdir(),'radarrisas-c2-isolated-'));
      const environment={PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:tmpdir(),RADARRISAS_C2_TEST_CONTAINER:container,RADARRISAS_C2_TEST_LABEL:localLabel,RADARRISAS_C2_TEST_DIR:fixtureDir,RADARRISAS_C2_TEST_RUN_ID:randomUUID(),RADARRISAS_C2_TEST_NOW:new Date().toISOString()};
      const target='scripts/verify-and-evaluate-associated-staging.mjs';
      try {
        const before=q("select (select count(*) from public.event_candidates where source_record_id='c2-operational-fixture'),(select count(*) from public.events where comedian='QA Operativo Local');");
        if(before!=='0|0')throw new Error('La función sintética ya existe');
        for(const forbidden of [{NEXT_PUBLIC_SUPABASE_URL:'https://stckxqupsgcaifpwpshv.supabase.co'},{NEXT_PUBLIC_SUPABASE_URL:'https://jfvvawackvodlvhrcndl.supabase.co'},{SUPABASE_SERVICE_ROLE_KEY:'dummy'},{DOCKER_HOST:'tcp://example.invalid:2375'}]){
          const denied=run(process.execPath,[target,'--isolated-local'],{env:{...environment,...forbidden},timeout:10000,allowFailure:true});
          if(denied.status===0 || !denied.stderr.includes('Configuración local rechazada'))throw new Error('El adaptador no rechazó destino o credencial prohibida');
        }
        const first=run(process.execPath,[target,'--isolated-local'],{env:environment,timeout:60000});
        const parsed=JSON.parse(first.stdout.trim().split('\n').at(-1));
        if(parsed.ingestion!=='inserted' || parsed.publication!=='published' || parsed.replay)throw new Error('Punto de entrada no publicó');
        const stateFile=join(fixtureDir,'state.json'),originalState=readFileSync(stateFile,'utf8'),tampered=JSON.parse(originalState);
        tampered.results[0].verificationId=randomUUID();writeFileSync(stateFile,JSON.stringify(tampered));
        const forged=run(process.execPath,[target,'--isolated-local'],{env:environment,timeout:60000,allowFailure:true});
        if(forged.status===0 || !forged.stderr.includes('Checkpoint contradice la auditoría persistida'))throw new Error('Checkpoint manipulado aceptado');
        writeFileSync(stateFile,originalState);
        const second=run(process.execPath,[target,'--isolated-local'],{env:environment,timeout:60000});
        const repeat=JSON.parse(second.stdout.trim().split('\n').at(-1));
        const counts=q(`select (select count(*) from public.events where comedian='QA Operativo Local'),(select count(*) from public.automatic_publishing_decisions where candidate_id='${parsed.candidateId}' and run_id='${environment.RADARRISAS_C2_TEST_RUN_ID}');`);
        if(repeat.ingestion!=='existing_candidate' || repeat.observation!=='existing_observation' || !repeat.replay || counts!=='1|1')throw new Error('Punto de entrada no fue idempotente');
        console.log(JSON.stringify({scenario:'isolated_operational_entry',runId:environment.RADARRISAS_C2_TEST_RUN_ID,published:1,audit:1,replay:'idempotent'}));
        if(process.env.RADARRISAS_TEST_LIVE_SYNTHETIC==='true'){
          const liveDir=mkdtempSync(join(tmpdir(),'radarrisas-c2-isolated-'));
          const fixtureId='qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241';
          const signatures=['public.radarrisas_record_source_verification_v1(jsonb)','private.radarrisas_b3_guard_event_insert()','private.radarrisas_b3_guard_candidate_approval()','private.radarrisas_evaluation_context_v1(uuid,timestamp with time zone)','public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'];
          const fingerprint=()=>q(`select string_agg(s||'='||md5(pg_get_functiondef(s::regprocedure))||'/'||coalesce(p.proacl::text,''),';' order by s) from unnest(array[${signatures.map(x=>`'${x}'`).join(',')}]) s join pg_proc p on p.oid=s::regprocedure;`);
          const psqlFails=(sql,message)=>{const r=run('docker',['exec','-i',container,'psql','-qAt','-v','ON_ERROR_STOP=1','-U','postgres'],{input:sql,allowFailure:true});if(r.status===0 || !r.stderr.includes(message))throw new Error(`No se rechazó (${message}): ${r.stderr}`);};
          const stagingApply=await readFile(new URL('supabase/staging/c2_synthetic_apply.sql',root),'utf8'), stagingRemove=await readFile(new URL('supabase/staging/c2_synthetic_remove.sql',root),'utf8');
          // Later local sections exercise the pre-013 engine and reapply 013 themselves.
          const pre013=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure)"]).stdout;
          applySql(await readFile(new URL('supabase/migrations/202612010013_hold_inferred_publication.sql',root),'utf8'));
          applySql(await readFile(new URL('supabase/tests/database/staging-concurrency-guard.sql',root),'utf8'));
          // R1 preconditions: engine closed, empty allowlist.
          psqlFails(stagingApply,'El motor debe estar en MANUAL, apagado y sin fuentes');
          applySql("update public.automatic_publishing_config set mode='MANUAL',enabled=false,authorized_sources='{}';");
          const original=fingerprint();
          applySql(stagingApply);
          if(fingerprint()===original)throw new Error('El andamiaje no modificó las funciones previstas');
          if(q("select count(*) from private.radarrisas_c2_original_defs;")!=='5')throw new Error('Definiciones originales no guardadas');
          psqlFails(stagingApply,'Andamiaje C.2 ya aplicado');
          if(q("select position('mvp_date_not_confirmed' in pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure))>0;")!=='t')throw new Error('Se perdió la protección 013');
          try {
            // R4: bounded enablement for the exact fixture only.
            applySql("update public.automatic_publishing_config set mode='HYBRID',enabled=true,authorized_sources='{\"Club San Miguel\":true}'::jsonb;");
            const liveEnv={...environment,RADARRISAS_C2_TEST_DIR:liveDir,RADARRISAS_C2_TEST_RUN_ID:randomUUID(),RADARRISAS_C2_TEST_LIVE_SOURCE:'true'};
            const prior=q(`select (select count(*) from public.event_candidates where source_record_id='${fixtureId}'),(select count(*) from public.events where show='PRUEBA SINTETICA NO PUBLICAR');`);
            if(prior!=='0|0')throw new Error('El fixture HTTPS ya existe');
            const result=JSON.parse(run(process.execPath,[target,'--isolated-local'],{env:liveEnv,timeout:60000}).stdout.trim().split('\n').at(-1));
            if(q(`select count(*) from private.radarrisas_b3_synthetic_allowlist;`)!=='1')throw new Error('R4 no dejó exactamente una fila en la allowlist');
            const replay=JSON.parse(run(process.execPath,[target,'--isolated-local'],{env:liveEnv,timeout:60000}).stdout.trim().split('\n').at(-1));
            // R6: a new runner without any checkpoint reconciles through the claim.
            rmSync(join(liveDir,'state.json'),{force:true});
            const fresh=JSON.parse(run(process.execPath,[target,'--isolated-local'],{env:liveEnv,timeout:60000}).stdout.trim().split('\n').at(-1));
            const totals=q(`select (select count(*) from public.events where show='PRUEBA SINTETICA NO PUBLICAR'),(select count(*) from public.automatic_publishing_decisions where candidate_id='${result.candidateId}' and run_id='${liveEnv.RADARRISAS_C2_TEST_RUN_ID}'),(select count(*) from public.event_source_verifications where observation_id='${result.observationId}'),(select count(*) from private.radarrisas_verifier_claims where pipeline_run_id='${liveEnv.RADARRISAS_C2_TEST_RUN_ID}');`);
            const editorial=q(`select c.comedian||'|'||c.show||'|'||e.comedian||'|'||e.show from public.event_candidates c join public.events e on e.id=c.published_event_id where c.id='${result.candidateId}';`);
            if(editorial!=='PRUEBA SINTETICA NO PUBLICAR|PRUEBA SINTETICA NO PUBLICAR|PRUEBA SINTETICA NO PUBLICAR|PRUEBA SINTETICA NO PUBLICAR')throw new Error(`Campos editoriales no conservados tras reingesta: ${editorial}`);
            if(result.ingestion!=='inserted' || result.publication!=='published' || !replay.replay || fresh.replay || fresh.claim!=='already_claimed' || !fresh.reconciled || fresh.publication!=='published' || totals!=='1|1|1|1')throw new Error(`Flujo HTTPS sintético no idempotente: ${totals} ${JSON.stringify(fresh)}`);
            // Exact identity: any other identifier, URL, namespace, marker or allowlist row is rejected.
            const exact=q(`select string_agg(private.radarrisas_is_exact_c2_fixture_v1(jsonb_populate_record(c,v.patch::jsonb))::text,',' order by v.n) from public.event_candidates c, (values (1,'{}'),(2,'{"source_record_id":"qa-sandbox-92578a91-26bd-4b22-a508-b492d52d339b"}'),(3,'{"source_url":"https://radarrisas-c2-synthetic.vercel.app/conflict.json"}'),(4,'{"ticket_url":"https://radarrisas-c2-synthetic.vercel.app/other.html"}'),(5,'{"source_namespace":"ticketplus"}'),(6,'{"editorial_notes":"Título original: real"}'),(7,'{"id":"77777777-0000-4000-8000-0000000000c2"}')) v(n,patch) where c.id='${result.candidateId}';`);
            if(exact!=='true,false,false,false,false,false,false')throw new Error(`Identidad sintética no exacta: ${exact}`);
            const twin='77777777-0000-4000-8000-0000000000c3';
            applySql(`insert into public.event_candidates select (jsonb_populate_record(c,'{"id":"${twin}","source_record_id":"qa-sandbox-92578a91-26bd-4b22-a508-b492d52d339b","discovery_key":"source:v1:c2-synthetic-twin","review_status":"pending","published_event_id":null,"reviewed_at":null,"reviewed_by":null}'::jsonb)).* from public.event_candidates c where c.id='${result.candidateId}'; insert into private.radarrisas_b3_synthetic_allowlist values ('${twin}','qa-sandbox-92578a91-26bd-4b22-a508-b492d52d339b','https://radarrisas-c2-synthetic.vercel.app/valid.json');`);
            psqlFails(`update public.event_candidates set review_status='approved' where id='${twin}';`,'B3: aprobación fuera del inventario sintético');
            psqlFails(`insert into public.events(comedian,show,event_date,event_time,venue,comuna,ticket_url,slug) select btrim(comedian),btrim(show),event_date,event_time,btrim(venue),btrim(comuna),ticket_url,'published-'||replace(id::text,'-','') from public.event_candidates where id='${twin}';`,'B3: publicación fuera del inventario sintético');
            psqlFails("insert into public.events(comedian,show,event_date,event_time,venue,comuna,slug) values('NO AUTORIZADO','NO AUTORIZADO',current_date+20,'20:00','Sala','Santiago','c2-denied-real');",'B3: publicación fuera del inventario sintético');
            // Existing-event isolation: no reactivation or public edit; commercial updates allowed.
            const visible=q("select id from public.events where comedian='QA Operativo Local' and verified and archived_at is null;");
            if(!visible)throw new Error('Falta evento visible de control');
            psqlFails(`update public.events set show='Cambio no autorizado' where id='${visible}';`,'C2: activación o edición pública fuera de la fixture sintética');
            psqlFails("update public.events set verified=true,archived_at=null where id=(select id from public.events where not verified or archived_at is not null limit 1);",'C2: activación o edición pública fuera de la fixture sintética');
            applySql(`update public.events set price_from=4321 where id='${visible}'; update public.events set venue_address='Dirección sintética' where show='PRUEBA SINTETICA NO PUBLICAR';`);
            console.log('Flujo HTTPS sintético: descubrimiento a auditoría, un evento, una verificación y una decisión; reejecución y runner nuevo sin checkpoint reconciliados sin reenvío; identidad exacta y aislamiento de eventos existentes.');
          } finally {rmSync(liveDir,{recursive:true,force:true});}
          // R7: emergency stop must leave MANUAL, disabled and no sources by itself.
          psqlFails(stagingRemove,'Ejecute antes la parada de emergencia');
          if(process.env.RADARRISAS_TEST_ADMIN_CENTER==='true'){
            applySql(`set request.jwt.claims='{"role":"authenticated","sub":"88888888-0000-4000-8000-000000000011"}'; select public.radarrisas_admin_emergency_stop_v1();`);
          } else applySql("update public.automatic_publishing_config set mode='MANUAL',enabled=false,authorized_sources='{}';");
          if(q("select mode||'|'||enabled||'|'||authorized_sources::text from public.automatic_publishing_config;")!=='MANUAL|false|{}')throw new Error('La parada no dejó MANUAL, apagado y sin fuentes');
          psqlFails(stagingRemove,'Vacíe antes la allowlist sintética');
          const history=()=>q(`select (select count(*) from public.event_candidates where source_record_id='${fixtureId}'),(select count(*) from public.events where show='PRUEBA SINTETICA NO PUBLICAR'),(select count(*) from public.automatic_publishing_decisions d join public.event_candidates c on c.id=d.candidate_id where c.source_record_id='${fixtureId}'),(select count(*) from private.radarrisas_verifier_claims);`);
          applySql("delete from private.radarrisas_b3_synthetic_allowlist; update public.events set verified=false,archived_at=now() where show='PRUEBA SINTETICA NO PUBLICAR';");
          const kept=history();
          applySql(stagingRemove);
          if(fingerprint()!==original)throw new Error('La reversión no restauró definiciones y ACL idénticas');
          if(q("select (select count(*) from pg_trigger where tgname='radarrisas_c2_guard_existing_event_visibility'),(to_regclass('private.radarrisas_c2_original_defs') is null),(to_regprocedure('private.radarrisas_is_exact_c2_fixture_v1(public.event_candidates)') is null);")!=='0|t|t')throw new Error('El andamiaje temporal no se retiró');
          if(history()!==kept || kept.split('|').slice(0,3).join('|')!=='1|1|1')throw new Error(`Historial sintético no conservado: ${kept}`);
          console.log('Andamiaje C.2 de staging: precondiciones, parada verificada, reversión idéntica por hash y ACL, historial conservado.');
          applySql(await readFile(new URL('supabase/tests/database/staging-concurrency-guard-remove.sql',root),'utf8'));
          applySql(pre013);
          applySql("update public.automatic_publishing_config set mode='HYBRID',enabled=true,authorized_sources='{\"Club San Miguel\":true}'::jsonb;");
        }
        const restartDir=mkdtempSync(join(tmpdir(),'radarrisas-c2-isolated-'));
        try {
          const restartEnv={...environment,RADARRISAS_C2_TEST_DIR:restartDir,RADARRISAS_C2_TEST_RUN_ID:randomUUID(),RADARRISAS_C2_TEST_CASE:'restart'};
          const terminated=run(process.execPath,[target,'--isolated-local'],{env:{...restartEnv,RADARRISAS_C2_TEST_INTERRUPT:'after_publication'},timeout:60000,allowFailure:true});
          if(terminated.signal!=='SIGKILL')throw new Error(`No se interrumpió el ejecutor local tras publicar: ${terminated.stderr}`);
          const recovered=run(process.execPath,[target,'--isolated-local'],{env:restartEnv,timeout:60000});
          const result=JSON.parse(recovered.stdout.trim().split('\n').at(-1));
          const restartCounts=q(`select (select count(*) from public.events where comedian='QA Reinicio Unico'),(select count(*) from public.automatic_publishing_decisions where candidate_id='${result.candidateId}' and run_id='${restartEnv.RADARRISAS_C2_TEST_RUN_ID}');`);
          if(!result.replay || result.publication!=='published' || restartCounts!=='1|1')throw new Error('Reinicio del punto de entrada no fue idempotente');
          console.log(JSON.stringify({scenario:'isolated_entry_restart_after_commit',runId:restartEnv.RADARRISAS_C2_TEST_RUN_ID,published:1,audit:1,reconciled:true}));
        } finally {rmSync(restartDir,{recursive:true,force:true});}
        const freshDir=mkdtempSync(join(tmpdir(),'radarrisas-c2-isolated-'));
        try {
          const freshEnv={...environment,RADARRISAS_C2_TEST_DIR:freshDir,RADARRISAS_C2_TEST_RUN_ID:randomUUID(),RADARRISAS_C2_TEST_CASE:'fresh_runner'};
          const killed=run(process.execPath,[target,'--isolated-local'],{env:{...freshEnv,RADARRISAS_C2_TEST_INTERRUPT:'after_publication'},timeout:60000,allowFailure:true});
          if(killed.signal!=='SIGKILL')throw new Error(`No se interrumpió el runner: ${killed.stderr}`);
          rmSync(join(freshDir,'state.json'),{force:true}); // new runner: no local checkpoint
          const result=JSON.parse(run(process.execPath,[target,'--isolated-local'],{env:freshEnv,timeout:60000}).stdout.trim().split('\n').at(-1));
          const counts=q(`select (select count(*) from public.events where comedian='QA Runner Nuevo'),(select count(*) from public.automatic_publishing_decisions where candidate_id='${result.candidateId}' and run_id='${freshEnv.RADARRISAS_C2_TEST_RUN_ID}'),(select count(*) from public.event_source_verifications where observation_id='${result.observationId}');`);
          if(result.replay || result.claim!=='already_claimed' || !result.reconciled || result.publication!=='published' || counts!=='1|1|1')throw new Error(`Runner nuevo reenvió o no reconcilió: ${counts} ${JSON.stringify(result)}`);
          console.log(JSON.stringify({scenario:'new_runner_without_checkpoint_after_sigkill',runId:freshEnv.RADARRISAS_C2_TEST_RUN_ID,published:1,audit:1,verifications:1,claim:'already_claimed',resent:0}));
        } finally {rmSync(freshDir,{recursive:true,force:true});}
      } finally {rmSync(fixtureDir,{recursive:true,force:true});}
    }
    applySql(`update public.automatic_publishing_config set mode='HYBRID',enabled=true,authorized_sources='{"Ticketplus":true}'::jsonb;`);
  }
  if (process.env.RADARRISAS_TEST_BOUND_VERIFICATION==='true') {
    const id='77777777-0000-4000-8000-000000000041';
    setupAutomaticRace(id,'bound-guard-fixture','QA Bound Guard');
    const bound=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select l.observation_id,v.id from public.event_evidence_links l join public.event_source_verifications v on v.observation_id=l.observation_id where l.candidate_id='${id}'`]).stdout.trim().split('|');
    if(bound.length!==2)throw new Error('Faltan identificadores de fixture vinculado');
    const [obs,verification]=bound;
    if(process.env.RADARRISAS_TEST_RECONCILIATION==='true'){
      const operation=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select run_id from public.event_source_verifications where id='${verification}'`]).stdout.trim();
      const pipeline=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select run_id from public.event_evidence_observations where id='${obs}'`]).stdout.trim();
      const recovered=await executeAsync(`${autoClaims} select public.radarrisas_recover_verification_binding_v1('${pipeline}','${id}','${obs}');`);
      const wrong=await executeAsync(`${autoClaims} select public.radarrisas_recover_verification_binding_v1(gen_random_uuid(),'${id}','${obs}');`);
      if(recovered.code!==0 || !recovered.stdout.includes('"status": "confirmed"') || !recovered.stdout.includes(verification) || wrong.code!==0 || !wrong.stdout.includes('"status": "binding_conflict"'))throw new Error(`Recuperación de verificación por vínculo incorrecta: ${recovered.stdout} ${recovered.stderr} / ${wrong.stdout} ${wrong.stderr}`);
      for (const role of ['anon','authenticated','radarrisas_automation']) {
        const allowed=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select has_function_privilege('${role}','public.radarrisas_recover_verification_binding_v1(uuid,uuid,uuid)','execute')`]);
        if(allowed.stdout.trim()!=='f')throw new Error(`Acceso indebido a recuperación: ${role}`);
      }
      const duplicate=await executeAsync(`begin; insert into public.event_source_verifications(observation_id,observation_hash,performance_key,source,requested_url,fetched_url,checked_at,expires_at,verifier_version,run_id,verifier_user_id,result,attributes,conflicts) select observation_id,observation_hash,performance_key,source,requested_url,fetched_url,checked_at,expires_at,verifier_version,gen_random_uuid(),verifier_user_id,result,attributes,conflicts from public.event_source_verifications where id='${verification}'; ${autoClaims} select public.radarrisas_recover_verification_binding_v1('${pipeline}','${id}','${obs}'); rollback;`);
      if(duplicate.code!==0 || !duplicate.stdout.includes('"status": "ambiguous"'))throw new Error('Verificaciones múltiples no quedaron ambiguas');
      const known=await executeAsync(`${autoClaims} select public.radarrisas_reconcile_verification_v1('${obs}','${operation}');`);
      const missing=await executeAsync(`${autoClaims} select public.radarrisas_reconcile_verification_v1('${obs}',gen_random_uuid());`);
      if(known.code!==0 || !known.stdout.includes('"status": "confirmed"') || !known.stdout.includes(verification) || missing.code!==0 || !missing.stdout.includes('"status": "unknown"'))throw new Error('Reconciliación de verificación incorrecta');
      const recoveryId='77777777-0000-4000-8000-000000000039';
      setupAutomaticRace(recoveryId,'verification-recovery','QA Verification Recovery');
      const recoveryPayload=JSON.parse(run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select jsonb_build_object('observation_id',v.observation_id,'run_id',gen_random_uuid(),'checked_at',clock_timestamp(),'requested_url',v.requested_url,'fetched_url',v.fetched_url,'verifier_version',v.verifier_version,'result',v.result,'attributes',v.attributes,'conflicts',v.conflicts) from public.event_source_verifications v join public.event_evidence_links l on l.observation_id=v.observation_id where l.candidate_id='${recoveryId}'`]).stdout.trim());
      const pendingVerification=executeAsync(`begin; ${autoClaims} select public.radarrisas_record_source_verification_v1('${JSON.stringify(recoveryPayload)}'::jsonb); select pg_sleep(2); commit;`);
      await new Promise(resolve=>setTimeout(resolve,350));
      const verificationDuring=await executeAsync(`${autoClaims} select public.radarrisas_reconcile_verification_v1('${recoveryPayload.observation_id}','${recoveryPayload.run_id}');`);
      if(verificationDuring.code!==0 || !verificationDuring.stdout.includes('"status": "unknown"'))throw new Error('Verificación en vuelo fue considerada confirmada');
      const committedVerification=await pendingVerification;
      if(committedVerification.code!==0 || !committedVerification.stdout.includes('"status": "inserted"'))throw new Error('Verificación no confirmó');
      const verificationAfter=await executeAsync(`${autoClaims} select public.radarrisas_reconcile_verification_v1('${recoveryPayload.observation_id}','${recoveryPayload.run_id}');`);
      if(verificationAfter.code!==0 || !verificationAfter.stdout.includes('"status": "confirmed"'))throw new Error('No se reconcilió verificación confirmada');
      if(process.env.RADARRISAS_TEST_PROCESS_RESTART==='true'){
        const dir=mkdtempSync(join(tmpdir(),'radarrisas-c2-postgres-restart-'));
        const checkpoint=join(dir,'checkpoint.json'), moduleUrl=new URL('./lib/associated-coordinator.mjs',import.meta.url).href;
        const pair={candidateId:recoveryId,observationId:recoveryPayload.observation_id};
        try {
          const child=`import {writeFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import {coordinateAssociated} from ${JSON.stringify(moduleUrl)};
            const data=${JSON.stringify(recoveryPayload)};await coordinateAssociated({pairs:[${JSON.stringify(pair)}],enabled:true,save:async x=>writeFileSync(${JSON.stringify(checkpoint)},JSON.stringify(x),{mode:0o600}),verify:async p=>{data.run_id=p.verificationRunId;data.checked_at=new Date().toISOString();const sql=${JSON.stringify(autoClaims)}+" select public.radarrisas_record_source_verification_v1('"+JSON.stringify(data).replaceAll("'","''")+"'::jsonb);";const r=spawnSync('docker',['exec','-i',${JSON.stringify(container)},'psql','-qAt','-v','ON_ERROR_STOP=1','-U','postgres'],{input:sql,encoding:'utf8'});if(r.status!==0)throw Error('write failed');process.kill(process.pid,'SIGKILL');},publish:async()=>{throw Error('unexpected publish')}});`;
          const killed=run(process.execPath,['--input-type=module','-e',child],{allowFailure:true,timeout:10000});
          if(killed.signal!=='SIGKILL')throw new Error('Proceso de prueba no terminó en punto requerido');
          const saved=JSON.parse(readFileSync(checkpoint,'utf8'));
          if(saved[0]?.status!=='verification_in_flight' || !saved[0]?.verificationRunId)throw new Error('Checkpoint de verificación ausente');
          const restarted=`import {readFileSync,writeFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import {resumeAssociated} from ${JSON.stringify(moduleUrl)};
            const file=${JSON.stringify(checkpoint)},data=JSON.parse(readFileSync(file,'utf8'));const out=await resumeAssociated({runId:'local',pairs:[${JSON.stringify(pair)}],results:data,lookupPublication:async()=>({status:'unknown'}),lookupVerification:async x=>{const sql=${JSON.stringify(autoClaims)}+" select public.radarrisas_reconcile_verification_v1('"+x.observationId+"','"+x.verificationRunId+"');";const r=spawnSync('docker',['exec','-i',${JSON.stringify(container)},'psql','-qAt','-v','ON_ERROR_STOP=1','-U','postgres'],{input:sql,encoding:'utf8'});if(r.status!==0)throw Error('read failed');return JSON.parse(r.stdout.trim().split('\\n').at(-1));},verify:async()=>{throw Error('unexpected retry')},publish:async()=>{throw Error('unexpected publish')},save:async x=>writeFileSync(file,JSON.stringify(x),{mode:0o600})});process.stdout.write(JSON.stringify(out));`;
          const resumed=run(process.execPath,['--input-type=module','-e',restarted],{allowFailure:true,timeout:10000});
          if(resumed.status!==0 || JSON.parse(resumed.stdout)[0]?.status!=='verification_confirmed_review')throw new Error('Reinicio no reconcilió verificación en PostgreSQL');
          console.log('Real process SIGKILL/restart: committed verification reconciled against isolated PostgreSQL; no retry or publication');
        } finally {rmSync(dir,{recursive:true,force:true});}
        const verifyFlightDir=mkdtempSync(join(tmpdir(),'radarrisas-c2-verify-inflight-'));
        const verifyFlightFile=join(verifyFlightDir,'checkpoint.json');let verifyOwner;
        try {
          const flightVerifyCode=`import {writeFileSync} from 'node:fs';import {spawn} from 'node:child_process';import {coordinateAssociated} from ${JSON.stringify(moduleUrl)};
            const data=${JSON.stringify(recoveryPayload)};await coordinateAssociated({pairs:[${JSON.stringify(pair)}],enabled:true,save:async x=>writeFileSync(${JSON.stringify(verifyFlightFile)},JSON.stringify(x),{mode:0o600}),verify:async p=>{data.run_id=p.verificationRunId;data.checked_at=new Date().toISOString();const sql="begin; "+${JSON.stringify(autoClaims)}+" select public.radarrisas_record_source_verification_v1('"+JSON.stringify(data).replaceAll("'","''")+"'::jsonb); select pg_sleep(2); commit;";const c=spawn('docker',['exec','-i',${JSON.stringify(container)},'psql','-qAt','-v','ON_ERROR_STOP=1','-U','postgres'],{detached:true,stdio:['pipe','ignore','ignore']});c.stdin.end(sql);c.unref();setInterval(()=>{},1000);await new Promise(()=>{});},publish:async()=>{throw Error('unexpected publish')}});`;
          verifyOwner=spawn(process.execPath,['--input-type=module','-e',flightVerifyCode],{stdio:'ignore'});
          let locked=false;
          for(let attempt=0;attempt<50;attempt++){
            const state=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select count(*) from pg_locks where relation='public.event_source_verifications'::regclass and mode='RowExclusiveLock' and granted"]);
            if(Number(state.stdout.trim())>0){locked=true;break;}await new Promise(resolve=>setTimeout(resolve,50));
          }
          if(!locked)throw new Error('No se inició verificación en vuelo');
          verifyOwner.kill('SIGKILL');await once(verifyOwner,'exit');
          const checkpointState=JSON.parse(readFileSync(verifyFlightFile,'utf8'))[0];
          if(checkpointState?.status!=='verification_in_flight' || !checkpointState.verificationRunId)throw new Error('Falta checkpoint de verificación en vuelo');
          const uncertain=await executeAsync(`${autoClaims} select public.radarrisas_reconcile_verification_v1('${pair.observationId}','${checkpointState.verificationRunId}');`);
          if(uncertain.code!==0 || !uncertain.stdout.includes('"status": "unknown"'))throw new Error('Verificación en vuelo se consideró resuelta');
          let confirmed=false;
          for(let attempt=0;attempt<60;attempt++){
            const answer=await executeAsync(`${autoClaims} select public.radarrisas_reconcile_verification_v1('${pair.observationId}','${checkpointState.verificationRunId}');`);
            if(answer.code===0 && answer.stdout.includes('"status": "confirmed"')){confirmed=true;break;}await new Promise(resolve=>setTimeout(resolve,100));
          }
          const count=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select count(*) from public.event_source_verifications where observation_id='${pair.observationId}' and run_id='${checkpointState.verificationRunId}'`]);
          if(!confirmed || count.stdout.trim()!=='1')throw new Error('Resultado tardío de verificación no fue único');
          const restartFlight=`import {readFileSync,writeFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import {resumeAssociated} from ${JSON.stringify(moduleUrl)};
            const file=${JSON.stringify(verifyFlightFile)},data=JSON.parse(readFileSync(file,'utf8'));const out=await resumeAssociated({runId:'local',pairs:[${JSON.stringify(pair)}],results:data,lookupPublication:async()=>({status:'unknown'}),lookupVerification:async x=>{const sql=${JSON.stringify(autoClaims)}+" select public.radarrisas_reconcile_verification_v1('"+x.observationId+"','"+x.verificationRunId+"');";const r=spawnSync('docker',['exec','-i',${JSON.stringify(container)},'psql','-qAt','-v','ON_ERROR_STOP=1','-U','postgres'],{input:sql,encoding:'utf8'});if(r.status!==0)throw Error('read failed');return JSON.parse(r.stdout.trim().split('\\n').at(-1));},verify:async()=>{throw Error('unexpected retry')},publish:async()=>{throw Error('unexpected publish')},save:async x=>writeFileSync(file,JSON.stringify(x),{mode:0o600})});process.stdout.write(JSON.stringify(out));`;
          const recoveredFlight=run(process.execPath,['--input-type=module','-e',restartFlight],{allowFailure:true,timeout:10000});
          if(recoveredFlight.status!==0 || JSON.parse(recoveredFlight.stdout)[0]?.status!=='verification_confirmed_review')throw new Error('Reinicio no recuperó verificación tardía');
          console.log('Real process SIGKILL during verification: unknown while in flight, later confirmed one verification');
        } finally {if(verifyOwner && verifyOwner.exitCode===null && verifyOwner.signalCode===null)verifyOwner.kill('SIGKILL');rmSync(verifyFlightDir,{recursive:true,force:true});}
        const publishId='77777777-0000-4000-8000-000000000038';
        setupAutomaticRace(publishId,'publication-restart','QA Publication Restart');
        const linked=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select l.observation_id,v.id from public.event_evidence_links l join public.event_source_verifications v on v.observation_id=l.observation_id where l.candidate_id='${publishId}'`]).stdout.trim().split('|');
        const publicationRun=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select run_id from public.event_evidence_observations where id='${linked[0]}'`]).stdout.trim();
        const pubDir=mkdtempSync(join(tmpdir(),'radarrisas-c2-publication-restart-'));
        const pubFile=join(pubDir,'checkpoint.json'),pubPair={candidateId:publishId,observationId:linked[0]};
        try {
          const child=`import {writeFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import {coordinateAssociated} from ${JSON.stringify(moduleUrl)};
            await coordinateAssociated({pairs:[${JSON.stringify(pubPair)}],enabled:true,save:async x=>writeFileSync(${JSON.stringify(pubFile)},JSON.stringify(x),{mode:0o600}),verify:async()=>({observationId:${JSON.stringify(linked[0])},verificationId:${JSON.stringify(linked[1])},result:'verified',dryRun:false}),publish:async()=>{const sql=${JSON.stringify(autoClaims)}+" select public.radarrisas_publish_bound_verification_v1('${publishId}','${linked[0]}','${linked[1]}','${publicationRun}');";const r=spawnSync('docker',['exec','-i',${JSON.stringify(container)},'psql','-qAt','-v','ON_ERROR_STOP=1','-U','postgres'],{input:sql,encoding:'utf8'});if(r.status!==0 || !r.stdout.includes('published'))throw Error('write failed');process.kill(process.pid,'SIGKILL');}});`;
          const killed=run(process.execPath,['--input-type=module','-e',child],{allowFailure:true,timeout:10000});
          if(killed.signal!=='SIGKILL' || JSON.parse(readFileSync(pubFile,'utf8'))[0]?.status!=='publication_in_flight')throw new Error('No se interrumpió publicación tras commit');
          const restarted=`import {readFileSync,writeFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import {resumeAssociated} from ${JSON.stringify(moduleUrl)};
            const file=${JSON.stringify(pubFile)},data=JSON.parse(readFileSync(file,'utf8'));const out=await resumeAssociated({runId:${JSON.stringify(publicationRun)},pairs:[${JSON.stringify(pubPair)}],results:data,lookupVerification:async()=>({status:'unknown'}),lookupPublication:async x=>{const sql=${JSON.stringify(autoClaims)}+" select public.radarrisas_reconcile_publication_v1('"+x.candidateId+"','"+x.observationId+"','"+x.verificationId+"','"+x.runId+"');";const r=spawnSync('docker',['exec','-i',${JSON.stringify(container)},'psql','-qAt','-v','ON_ERROR_STOP=1','-U','postgres'],{input:sql,encoding:'utf8'});if(r.status!==0)throw Error('read failed');return JSON.parse(r.stdout.trim().split('\\n').at(-1));},verify:async()=>{throw Error('unexpected retry')},publish:async()=>{throw Error('unexpected publish')},save:async x=>writeFileSync(file,JSON.stringify(x),{mode:0o600})});process.stdout.write(JSON.stringify(out));`;
          const resumed=run(process.execPath,['--input-type=module','-e',restarted],{allowFailure:true,timeout:10000});
          if(resumed.status!==0 || JSON.parse(resumed.stdout)[0]?.status!=='published')throw new Error('Reinicio no reconcilió publicación en PostgreSQL');
          const lost=`import {spawnSync} from 'node:child_process';import {recoverLostCheckpoint} from ${JSON.stringify(moduleUrl)};const out=await recoverLostCheckpoint({runId:'${publicationRun}',pairs:[${JSON.stringify(pubPair)}],save:async()=>{},lookupVerification:async()=>({status:'unknown'}),lookupPublication:async x=>{const sql=${JSON.stringify(autoClaims)}+" select public.radarrisas_recover_publication_binding_v1('"+x.runId+"','"+x.candidateId+"','"+x.observationId+"');";const r=spawnSync('docker',['exec','-i',${JSON.stringify(container)},'psql','-qAt','-v','ON_ERROR_STOP=1','-U','postgres'],{input:sql,encoding:'utf8'});if(r.status!==0)throw Error('read failed');return JSON.parse(r.stdout.trim().split('\\n').at(-1));}});process.stdout.write(JSON.stringify(out));`;
          const lostResult=run(process.execPath,['--input-type=module','-e',lost],{allowFailure:true,timeout:10000});
          if(lostResult.status!==0 || JSON.parse(lostResult.stdout)[0]?.status!=='published')throw new Error(`Recuperación sin checkpoint falló: ${lostResult.stderr}`);
          const totals=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select (select count(*) from public.events where comedian='QA Publication Restart'),(select count(*) from public.automatic_publishing_decisions where candidate_id='${publishId}' and run_id='${publicationRun}')`]);
          if(totals.stdout.trim()!=='1|1')throw new Error('Reinicio duplicó publicación o auditoría');
          console.log('Real process SIGKILL/restart: committed publication reconciled against isolated PostgreSQL; one event and one audit');
        } finally {rmSync(pubDir,{recursive:true,force:true});}
        const flightId='77777777-0000-4000-8000-000000000034',flightRun='77777777-0000-4000-8000-000000000033';
        setupAutomaticRace(flightId,'publication-inflight-kill','QA Publication Inflight');
        const flightParts=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select l.observation_id,v.id from public.event_evidence_links l join public.event_source_verifications v on v.observation_id=l.observation_id where l.candidate_id='${flightId}'`]).stdout.trim().split('|');
        const flightDir=mkdtempSync(join(tmpdir(),'radarrisas-c2-inflight-'));
        const flightFile=join(flightDir,'checkpoint.json'),flightPair={candidateId:flightId,observationId:flightParts[0]};
        let owner;
        try {
          const flightCode=`import {writeFileSync} from 'node:fs';import {spawn} from 'node:child_process';import {coordinateAssociated} from ${JSON.stringify(moduleUrl)};
            await coordinateAssociated({pairs:[${JSON.stringify(flightPair)}],enabled:true,save:async x=>writeFileSync(${JSON.stringify(flightFile)},JSON.stringify(x),{mode:0o600}),verify:async()=>({observationId:${JSON.stringify(flightParts[0])},verificationId:${JSON.stringify(flightParts[1])},result:'verified',dryRun:false}),publish:async()=>{const sql="begin; "+${JSON.stringify(autoClaims)}+" select public.radarrisas_publish_bound_verification_v1('${flightId}','${flightParts[0]}','${flightParts[1]}','${flightRun}'); select pg_sleep(2); commit;";const p=spawn('docker',['exec','-i',${JSON.stringify(container)},'psql','-qAt','-v','ON_ERROR_STOP=1','-U','postgres'],{detached:true,stdio:['pipe','ignore','ignore']});p.stdin.end(sql);p.unref();setInterval(()=>{},1000);await new Promise(()=>{});}});`;
          owner=spawn(process.execPath,['--input-type=module','-e',flightCode],{stdio:'ignore'});
          let locked=false;
          for(let attempt=0;attempt<50;attempt++){
            const state=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select count(*) from pg_locks where relation='public.event_source_verifications'::regclass and mode='ShareLock' and granted"]);
            if(Number(state.stdout.trim())>0){locked=true;break;}await new Promise(resolve=>setTimeout(resolve,50));
          }
          if(!locked){owner.kill('SIGKILL');throw new Error('No se inició publicación en vuelo');}
          owner.kill('SIGKILL');await once(owner,'exit');
          if(JSON.parse(readFileSync(flightFile,'utf8'))[0]?.status!=='publication_in_flight')throw new Error('Falta checkpoint en vuelo');
          const uncertain=await executeAsync(`${autoClaims} select public.radarrisas_reconcile_publication_v1('${flightId}','${flightParts[0]}','${flightParts[1]}','${flightRun}');`);
          if(uncertain.code!==0 || !uncertain.stdout.includes('"status": "unknown"'))throw new Error('Solicitud en vuelo se consideró resuelta');
          let confirmed=false;
          for(let attempt=0;attempt<60;attempt++){
            const answer=await executeAsync(`${autoClaims} select public.radarrisas_reconcile_publication_v1('${flightId}','${flightParts[0]}','${flightParts[1]}','${flightRun}');`);
            if(answer.code===0 && answer.stdout.includes('"status": "confirmed"')){confirmed=true;break;}await new Promise(resolve=>setTimeout(resolve,100));
          }
          const totals=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select (select count(*) from public.events where comedian='QA Publication Inflight'),(select count(*) from public.automatic_publishing_decisions where candidate_id='${flightId}' and run_id='${flightRun}')`]);
          if(!confirmed || totals.stdout.trim()!=='1|1')throw new Error('Resultado tardío no fue único');
          const restartFlight=`import {readFileSync,writeFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import {resumeAssociated} from ${JSON.stringify(moduleUrl)};
            const file=${JSON.stringify(flightFile)},data=JSON.parse(readFileSync(file,'utf8'));const out=await resumeAssociated({runId:${JSON.stringify(flightRun)},pairs:[${JSON.stringify(flightPair)}],results:data,lookupVerification:async()=>({status:'unknown'}),lookupPublication:async x=>{const sql=${JSON.stringify(autoClaims)}+" select public.radarrisas_reconcile_publication_v1('"+x.candidateId+"','"+x.observationId+"','"+x.verificationId+"','"+x.runId+"');";const r=spawnSync('docker',['exec','-i',${JSON.stringify(container)},'psql','-qAt','-v','ON_ERROR_STOP=1','-U','postgres'],{input:sql,encoding:'utf8'});if(r.status!==0)throw Error('read failed');return JSON.parse(r.stdout.trim().split('\\n').at(-1));},verify:async()=>{throw Error('unexpected retry')},publish:async()=>{throw Error('unexpected publish')},save:async x=>writeFileSync(file,JSON.stringify(x),{mode:0o600})});process.stdout.write(JSON.stringify(out));`;
          const recoveredFlight=run(process.execPath,['--input-type=module','-e',restartFlight],{allowFailure:true,timeout:10000});
          if(recoveredFlight.status!==0 || JSON.parse(recoveredFlight.stdout)[0]?.status!=='published')throw new Error('Reinicio no recuperó publicación tardía');
          console.log('Real process SIGKILL during publication: unknown while transaction in flight, later confirmed one event and one audit');
        } finally {if(owner && owner.exitCode===null && owner.signalCode===null)owner.kill('SIGKILL');rmSync(flightDir,{recursive:true,force:true});}
      }
      const absent=await executeAsync(`${autoClaims} select public.radarrisas_reconcile_publication_v1('${id}','${obs}','${verification}','77777777-0000-4000-8000-000000000040');`);
      if(absent.code!==0 || !absent.stdout.includes('"status": "unknown"'))throw new Error('Ausencia se consideró certeza');
      for(const role of ['anon','authenticated','radarrisas_automation']){
        const allowed=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select has_function_privilege('${role}','public.radarrisas_reconcile_publication_v1(uuid,uuid,uuid,uuid)','execute')`]);
        if(allowed.stdout.trim()!=='f')throw new Error('Permiso indebido de reconciliación');
        const deniedVerify=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select has_function_privilege('${role}','public.radarrisas_reconcile_verification_v1(uuid,uuid)','execute')`]);
        if(deniedVerify.stdout.trim()!=='f')throw new Error('Permiso indebido de reconciliación de verificación');
      }
    }
    for(const [c,o,v] of [[id,'77777777-0000-4000-8000-000000000042',verification],[id,obs,'77777777-0000-4000-8000-000000000043'],['77777777-0000-4000-8000-000000000044',obs,verification]]) {
      const denied=await executeAsync(`${autoClaims} select public.radarrisas_publish_bound_verification_v1('${c}','${o}','${v}',gen_random_uuid());`);
      if(denied.code===0 || !denied.stderr.includes('Vinculación o verificación no válida'))throw new Error('Aceptó una vinculación manipulada');
    }
    applySql(`update public.event_source_verifications set observation_hash='altered' where id='${verification}'`);
    const wrongHash=await executeAsync(`${autoClaims} select public.radarrisas_publish_bound_verification_v1('${id}','${obs}','${verification}',gen_random_uuid());`);
    if(wrongHash.code===0 || !wrongHash.stderr.includes('Vinculación o verificación no válida'))throw new Error('Huella modificada aceptada');
    applySql(`update public.event_source_verifications v set observation_hash=o.payload_hash from public.event_evidence_observations o where v.id='${verification}' and o.id=v.observation_id; update public.event_source_verifications set expires_at=clock_timestamp()-interval '1 second' where id='${verification}'`);
    const expired=await executeAsync(`${autoClaims} select public.radarrisas_publish_bound_verification_v1('${id}','${obs}','${verification}',gen_random_uuid());`);
    if(expired.code===0 || !expired.stderr.includes('Vinculación o verificación no válida'))throw new Error('Verificación vencida aceptada');
    applySql(`update public.event_source_verifications set expires_at=checked_at+interval '24 hours' where id='${verification}'`);
    const concurrentMutation=executeAsync(`begin; update public.event_source_verifications set observation_hash='raced' where id='${verification}'; select pg_sleep(1); commit;`);
    await new Promise(resolve=>setTimeout(resolve,200));
    const raced=await executeAsync(`${autoClaims} select public.radarrisas_publish_bound_verification_v1('${id}','${obs}','${verification}',gen_random_uuid());`);
    const mutation=await concurrentMutation;
    if(mutation.code!==0 || raced.code===0 || !raced.stderr.includes('Vinculación o verificación no válida'))throw new Error('Cambio concurrente no fue rechazado');
    applySql(`update public.event_source_verifications v set observation_hash=o.payload_hash from public.event_evidence_observations o where v.id='${verification}' and o.id=v.observation_id`);
    const noEvents=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select count(*) from public.events where comedian='QA Bound Guard'`]);
    if(noEvents.stdout.trim()!=='0')throw new Error('Los rechazos crearon un evento');
    if(process.env.RADARRISAS_TEST_RECONCILIATION==='true'){
      // The response is deliberately delayed after the write but before commit.
      // A concurrent reader must not infer rollback from an invisible decision.
      const runId='77777777-0000-4000-8000-000000000040';
      let snapshots=0,lookups=0;
      const lookup=async()=>{lookups++;const response=await executeAsync(`${autoClaims} select public.radarrisas_reconcile_publication_v1('${id}','${obs}','${verification}','${runId}');`);if(response.code!==0)throw new Error('reconciliation query');return JSON.parse(response.stdout.trim().split('\n').at(-1));};
      const save=async()=>{snapshots++;};
      const checkpoint=[{candidateId:id,observationId:obs,verificationId:verification,status:'publication_in_flight'}];
      const before=await reconcileAssociated({runId,results:checkpoint,lookup,save,baseDelayMs:0});
      if(before[0].status!=='publication_outcome_unknown')throw new Error('Ausencia previa dejó de ser incierta');
      const pending=executeAsync(`begin; ${autoClaims} select public.radarrisas_publish_bound_verification_v1('${id}','${obs}','${verification}','77777777-0000-4000-8000-000000000040'); select pg_sleep(2); commit;`);
      let held=false;
      for(let attempt=0;attempt<30;attempt++){
        const state=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select count(*) from pg_locks where relation='public.event_source_verifications'::regclass and mode='ShareLock' and granted"]);
        if(Number(state.stdout.trim())>0){held=true;break;}await new Promise(resolve=>setTimeout(resolve,50));
      }
      if(!held)throw new Error('No se observó transacción en vuelo');
      const during=await executeAsync(`${autoClaims} select public.radarrisas_reconcile_publication_v1('${id}','${obs}','${verification}','77777777-0000-4000-8000-000000000040');`);
      if(during.code!==0 || !during.stdout.includes('"status": "unknown"'))throw new Error('Transacción en vuelo declarada resuelta');
      const unresolved=await reconcileAssociated({runId,results:before,lookup,save,baseDelayMs:0});
      if(unresolved[0].status!=='publication_outcome_unknown')throw new Error('Se asumió resuelta una solicitud en vuelo');
      const committed=await pending;
      if(committed.code!==0 || !committed.stdout.includes('"status": "published"'))throw new Error('Transacción de publicación no confirmó');
      const recovered=await reconcileAssociated({runId,results:unresolved,lookup,save});
      if(recovered[0].status!=='published' || recovered[0].reconciled!==true)throw new Error('No se reconcilió respuesta perdida');
      const repeated=await reconcileAssociated({runId,results:recovered,lookup,save});
      if(repeated[0].decisionId!==recovered[0].decisionId || lookups!==3 || snapshots!==3)throw new Error('Reconciliación no idempotente');
    }
    const result=await executeAsync(`${autoClaims} select public.radarrisas_publish_bound_verification_v1('${id}','${obs}','${verification}','77777777-0000-4000-8000-000000000040');`);
    if(result.code!==0 || !result.stdout.includes('"status": "published"'))throw new Error(`Publicación vinculada falló: ${result.stderr} ${result.stdout}`);
    const again=await executeAsync(`${autoClaims} select public.radarrisas_publish_bound_verification_v1('${id}','${obs}','${verification}','77777777-0000-4000-8000-000000000040');`);
    if(again.code!==0 || !again.stdout.includes('"idempotent": true'))throw new Error('Publicación vinculada no idempotente');
    const audit=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select (select count(*) from public.events where comedian='QA Bound Guard'),(select count(*) from public.automatic_publishing_decisions where candidate_id='${id}' and run_id='77777777-0000-4000-8000-000000000040' and result='published')`]);
    if(audit.stdout.trim()!=='1|1')throw new Error('Publicación o auditoría duplicada');
    if(process.env.RADARRISAS_TEST_RECONCILIATION==='true'){
      const settled=await executeAsync(`${autoClaims} select public.radarrisas_reconcile_publication_v1('${id}','${obs}','${verification}','77777777-0000-4000-8000-000000000040');`);
      const wrong=await executeAsync(`${autoClaims} select public.radarrisas_reconcile_publication_v1('${id}','77777777-0000-4000-8000-000000000042','${verification}','77777777-0000-4000-8000-000000000040');`);
      if(settled.code!==0 || !settled.stdout.includes('"status": "confirmed"') || !settled.stdout.includes('"result": "published"') || wrong.code!==0 || !wrong.stdout.includes('"status": "binding_conflict"'))throw new Error('Reconciliación incorrecta');
    }
    if(process.env.RADARRISAS_TEST_BOUND_LOCKS==='true'){
      // Hold the actual RPC's transaction open and measure an independent writer.
      const holder=executeAsync(`begin; ${autoClaims} select public.radarrisas_publish_bound_verification_v1('${id}','${obs}','${verification}','77777777-0000-4000-8000-000000000040'); select pg_sleep(2); commit;`);
      let held=false;
      for(let attempt=0;attempt<30;attempt++){
        const state=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select count(*) from pg_locks where relation='public.event_source_verifications'::regclass and mode='ShareLock' and granted"]);
        if(Number(state.stdout.trim())>0){held=true;break;}
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      if(!held)throw new Error('No se observó el bloqueo de la RPC');
      const operations={verification:`update public.event_source_verifications set result=result where id='${verification}';`,association:`update public.event_evidence_links set relation=relation where candidate_id='${id}' and observation_id='${obs}';`,observation:"update public.event_evidence_observations set source=source where false;",editorial:`update public.event_candidates set editorial_notes=editorial_notes where id='${id}';`,commercial:`update public.events set sold_out=sold_out where id=(select event_id from public.automatic_publishing_decisions where candidate_id='${id}' and run_id='77777777-0000-4000-8000-000000000040');`,configuration:"select pg_advisory_xact_lock(19771024);"};
      if(process.env.RADARRISAS_TEST_RECONCILIATION==='true')operations.reconciliation=`${autoClaims} select public.radarrisas_reconcile_publication_v1('${id}','${obs}','${verification}','77777777-0000-4000-8000-000000000040');`;
      const running=Object.entries(operations).map(async([name,sql])=>{const started=Date.now(),result=await executeAsync(sql);return {name,elapsed:Date.now()-started,code:result.code};});
      await new Promise(resolve=>setTimeout(resolve,200));
      const waiting=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select count(*) from pg_locks where relation='public.event_source_verifications'::regclass and mode='RowExclusiveLock' and not granted"]);
      const timings=await Promise.all(running), hold=await holder, verificationWait=timings.find(x=>x.name==='verification');
      if(Number(waiting.stdout.trim())<1 || timings.some(x=>x.code!==0) || hold.code!==0 || verificationWait.elapsed<500)throw new Error('La espera concurrente no fue observada correctamente');
      console.log(`Bound publication concurrency (held ~2s): ${JSON.stringify(timings)}`);
      for(const volume of [250,1000,5000]){
        const bench=await executeAsync(`begin; insert into public.event_candidates(comedian,show,event_date,event_time,venue,comuna) select 'Load fixture '||n,'Synthetic fixture '||n,current_date+90,'19:00','Synthetic venue','Providencia' from generate_series(1,${volume}) n; ${autoClaims} do $$ declare t timestamptz:=clock_timestamp(); r jsonb; begin r:=public.radarrisas_publish_bound_verification_v1('${id}','${obs}','${verification}','77777777-0000-4000-8000-000000000040'); raise notice 'bound_replay_ms=%',extract(epoch from clock_timestamp()-t)*1000; end $$; rollback;`);
        if(bench.code!==0)throw new Error(`Medición local falló: ${bench.stderr}`);
        const measurement=bench.stderr.match(/bound_replay_ms=([0-9.]+)/);
        if(!measurement)throw new Error('Medición de tiempo no disponible');
        console.log(`Bound publication idempotent replay: ${volume} synthetic extra candidates, ${measurement[1]} ms`);
      }
      // Small local samples only: these are not a production capacity estimate.
      for(const volume of [250,1000,5000]){
        const entries=[];
        for(let i=1;i<=5;i++){
          const candidate=`77777777-0000-4000-8001-${String(volume+i).padStart(12,'0')}`;
          setupAutomaticRace(candidate,`new-load-${volume}-${i}`,`QA New Load ${volume} ${i}`);
          const parts=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select l.observation_id,v.id from public.event_evidence_links l join public.event_source_verifications v on v.observation_id=l.observation_id where l.candidate_id='${candidate}'`]).stdout.trim().split('|');
          if(parts.length!==2)throw new Error('Fixture de medición incompleto');
          entries.push({candidate,observation:parts[0],verification:parts[1],runId:randomUUID()});
        }
        const calls=entries.map(x=>`t:=clock_timestamp(); r:=public.radarrisas_publish_bound_verification_v1('${x.candidate}','${x.observation}','${x.verification}','${x.runId}'); if r->>'status'<>'published' then raise exception 'Medición no publicada: %',r; end if; raise notice 'new_publication_ms=%',extract(epoch from clock_timestamp()-t)*1000;`).join('\n');
        const measurement=await executeAsync(`begin; insert into public.event_candidates(comedian,show,event_date,event_time,venue,comuna) select 'Load fixture '||n,'Synthetic fixture '||n,current_date+90,'19:00','Synthetic venue','Providencia' from generate_series(1,${volume}) n; ${autoClaims} do $$ declare t timestamptz; r jsonb; begin ${calls} end $$; rollback;`);
        if(measurement.code!==0)throw new Error(`Publicación de medición falló: ${measurement.stderr}`);
        const samples=[...measurement.stderr.matchAll(/new_publication_ms=([0-9.]+)/g)].map(x=>Number(x[1])).sort((a,b)=>a-b);
        if(samples.length!==5)throw new Error('Muestras de publicación insuficientes');
        console.log(`Bound publication new: ${volume} synthetic extra candidates, n=5, median=${samples[2]} ms, p95=${samples[4]} ms, max=${samples[4]} ms`);
      }
    }
  }
  const raceId='77777777-0000-4000-8000-000000000061';
  setupAutomaticRace(raceId,'qa-race-manual','QA Race Artist');
  const manualAuto=await Promise.all([
    executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${raceId}','77777777-0000-4000-8000-000000000062');`),
    executeAsync(`${adminClaims} select public.publish_event_candidate_reviewed_v1('${raceId}',false);`),
  ]);
  if(manualAuto.every(x=>x.code!==0))throw new Error('Ambas publicaciones concurrentes fallaron');
  const countRace=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select count(*) from public.events where comedian='QA Race Artist';"]);
  if(countRace.stdout.trim()!=='1')throw new Error('La carrera manual/automática produjo duplicados o ninguna publicación');
  const autoRaceId='77777777-0000-4000-8000-000000000065';
  setupAutomaticRace(autoRaceId,'qa-race-auto','QA Auto Race Artist');
  const automaticRace=await Promise.all([
    executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${autoRaceId}','77777777-0000-4000-8000-000000000066');`),
    executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${autoRaceId}','77777777-0000-4000-8000-000000000067');`),
  ]);
  if(automaticRace.some(x=>x.code!==0) || automaticRace.filter(x=>x.stdout.includes('"status": "published"')).length!==1)throw new Error('Carrera automática no serializada');
  const countAutoRace=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select count(*) from public.events where comedian='QA Auto Race Artist';"]);
  if(countAutoRace.stdout.trim()!=='1')throw new Error('Carrera automática produjo duplicados');
  if (process.env.RADARRISAS_TEST_SHARED_EVALUATOR_DRAFT === 'true') console.log('Prototipo SQL local: función compartida conectada; permisos internos y publicación sintética explícita superados.');
  const parityId='77777777-0000-4000-8000-000000000068';
  setupAutomaticRace(parityId,'qa-parity-inferred','QA Parity Artist','inferred');
  const dateSql=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select ((now() at time zone 'America/Santiago')::date+20)::text;"]);
  const parityDate=dateSql.stdout.trim(), parityNow=new Date();
  const claim=value=>({value,status:'confirmed',provenance:'fixture'});
  const candidate={id:parityId,comedian:'QA Parity Artist',show:'QA Race Show qa-parity-inferred',event_date:parityDate,event_time:'20:00',venue:'Palermo Teatro Bar',comuna:'Providencia'};
  const observation={id:'fixture-observation',payload_hash:'fixture-hash',source:'Ticketplus',source_url:'https://ticketplus.cl/events/qa-parity-inferred',ticket_url:'https://ticketplus.cl/events/qa-parity-inferred',normalized_date:parityDate,normalized_time:'20:00',date_status:'inferred',observed_at:new Date(parityNow.getTime()-1000).toISOString(),evidence:{fields:{title:claim('QA Race Show qa-parity-inferred'),comedy:claim('Stand Up'),venue:claim('Palermo Teatro Bar')},conflicts:[]}};
  const verification={observation_id:observation.id,observation_hash:observation.payload_hash,result:'verified',yearEvidence:'explicit_year_from_source',checked_at:new Date(parityNow.getTime()-1000).toISOString(),expires_at:new Date(parityNow.getTime()+3600000).toISOString(),attributes:{event_date:parityDate,event_time:'20:00'},conflicts:[]};
  const info=mode=>evaluateInformational({candidate,observation,verification,identity:'source_record',history:'clear',now:parityNow,mode}).classification;
  const parityHybrid=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${parityId}','77777777-0000-4000-8000-000000000060');`);
  const sharedDraft=process.env.RADARRISAS_TEST_SHARED_EVALUATOR_DRAFT === 'true';
  if(info('HYBRID')!=='eligible' || parityHybrid.code!==0 || !parityHybrid.stdout.includes(sharedDraft?'"status": "published"':'"status": "review"'))throw new Error(`Divergencia informativa HYBRID para inferencia: A.2=${info('HYBRID')}; RPC=${parityHybrid.stdout.trim() || 'sin resultado'}`);
  applySql("update public.automatic_publishing_config set mode='EXTENDED';");
  const extendedId=sharedDraft?'77777777-0000-4000-8000-000000000069':parityId;
  if(sharedDraft)setupAutomaticRace(extendedId,'qa-parity-inferred-extended','QA Parity Extended','inferred');
  const parityExtended=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${extendedId}','77777777-0000-4000-8000-000000000059');`);
  if(info('EXTENDED')!=='eligible' || parityExtended.code!==0 || !parityExtended.stdout.includes('"status": "published"'))throw new Error('Divergencia informativa EXTENDED con verificación independiente');
  applySql("update public.automatic_publishing_config set mode='HYBRID';");
  if(sharedDraft){
    if(process.env.RADARRISAS_TEST_ORIGINAL_DATE_STATUS==='true'){
      const incompleteDateId='77777777-0000-4000-8000-000000000079';
      setupAutomaticRace(incompleteDateId,'qa-original-unconfirmed','QA Original Unconfirmed','inferred','confirmed','Providencia',25,true,'20:00','inferred');
      const result=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${incompleteDateId}',gen_random_uuid());`);
      if(result.code!==0 || !result.stdout.includes('"status": "review"'))throw new Error(`Fecha original no confirmada no derivó a revisión: ${result.stderr || result.stdout}`);
      for(const [mode,id,suffix] of [['HYBRID','77777777-0000-4000-8000-000000000090','qa-no-year-attestation-hybrid'],['EXTENDED','77777777-0000-4000-8000-000000000091','qa-no-year-attestation-extended']]){
        applySql(`update public.automatic_publishing_config set mode='${mode}',enabled=true,authorized_sources='{"Ticketplus":true}'::jsonb;`);
        setupAutomaticRace(id,suffix,`QA ${mode} Without Year Attestation`,'inferred','confirmed','Providencia',26,true,'20:00','confirmed',false);
        const accepted=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${id}',gen_random_uuid());`);
        if(accepted.code!==0 || !accepted.stdout.includes('"status": "published"'))throw new Error(`${mode} exigió respaldo anual innecesario: ${accepted.stderr || accepted.stdout}`);
      }
      applySql("update public.automatic_publishing_config set mode='HYBRID';");
    }
    const missingId='77777777-0000-4000-8000-000000000070';
    setupAutomaticRace(missingId,'qa-missing-upcoming','QA Missing Upcoming','inferred','confirmed','Providencia',21,false,'20:00','confirmed',false);
    const missing=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${missingId}',gen_random_uuid());`);
    if(missing.code!==0 || !missing.stdout.includes('"status": "review"'))throw new Error('Sin evidencia de función próxima no se requiere revisión');
    const diagnostic=await executeAsync(`${autoClaims} select public.radarrisas_diagnose_informational_v1('${missingId}','HYBRID',clock_timestamp());`);
    if(diagnostic.code!==0 || !diagnostic.stdout.includes('"classification": "review"'))throw new Error('Diagnóstico no utiliza la misma evaluación');
    const forged=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${missingId}',gen_random_uuid(),'HYBRID',clock_timestamp());`);
    if(forged.code===0)throw new Error('RPC de publicación aceptó parámetros hipotéticos');
    if(process.env.RADARRISAS_TEST_EXPLICIT_YEAR_FIX==='true'){
      const supportedId='77777777-0000-4000-8000-000000000092';
      setupAutomaticRace(supportedId,'qa-verified-explicit-year','QA Verified Explicit Year','inferred','confirmed','Providencia',27,false);
      const supported=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${supportedId}',gen_random_uuid());`);
      if(supported.code!==0 || !supported.stdout.includes('"status": "published"'))throw new Error(`Año explícito verificado no aceptado: ${supported.stderr || supported.stdout}`);
      for(const [id,suffix,change] of [
        ['77777777-0000-4000-8000-000000000095','qa-wrong-year-verification',"attributes=jsonb_set(attributes,'{event_date}',to_jsonb('1999-01-01'::text))"],
        ['77777777-0000-4000-8000-000000000096','qa-expired-year-verification',"expires_at=checked_at-interval '1 second'"],
        ['77777777-0000-4000-8000-000000000097','qa-invalid-year-verification',"result='mismatch',conflicts='[\"synthetic_conflict\"]'::jsonb"],
      ]){
        setupAutomaticRace(id,suffix,`QA ${suffix}`,'inferred','confirmed','Providencia',29,false);
        applySql(`update public.event_source_verifications set ${change} where observation_id in (select observation_id from public.event_evidence_links where candidate_id='${id}');`);
        const denied=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${id}',gen_random_uuid());`);
        if(denied.code!==0 || !denied.stdout.includes('"status": "review"'))throw new Error(`Verificación inválida aceptada (${suffix}): ${denied.stderr || denied.stdout}`);
      }
      const dateParts=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select extract(dow from (now() at time zone 'America/Santiago')::date+28)::int,extract(day from (now() at time zone 'America/Santiago')::date+28)::int"]).stdout.trim().split('|').map(Number);
      const weekday=['domingo','lunes','martes','miercoles','jueves','viernes','sabado'][(dateParts[0]+1)%7];
      const conflictId='77777777-0000-4000-8000-000000000093';
      setupAutomaticRace(conflictId,`qa-${weekday}-${dateParts[1]}`,'QA Weekday Conflict','inferred','confirmed','Providencia',28,false);
      const conflict=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${conflictId}',gen_random_uuid());`);
      if(conflict.code!==0 || !conflict.stdout.includes('"status": "review"'))throw new Error(`Día de semana contradictorio aceptado: ${conflict.stderr || conflict.stdout}`);
      applySql(`insert into public.event_candidates(id,comedian,show,event_date,event_time,venue,comuna,ticket_provider,source_url,ticket_url) values('77777777-0000-4000-8000-000000000094','QA No Evidence','QA No Evidence Show',(now() at time zone 'America/Santiago')::date+35,'20:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa-no-evidence','https://ticketplus.cl/events/qa-no-evidence');
       do $$ declare ctx jsonb; r jsonb; begin ctx:=private.radarrisas_evaluation_context_v1('77777777-0000-4000-8000-000000000094',now()); r:=private.radarrisas_informational_v1(ctx,'HYBRID',now()); if r->>'classification'<>'review' or r->'reasons' ? 'no_conflicts' then raise exception 'Ausencia de observación se confundió con contradicción: %',r; end if; end $$;`);
    }
    const timeId='77777777-0000-4000-8000-000000000072';
    setupAutomaticRace(timeId,'qa-conflicting-time','QA Conflicting Time','inferred','confirmed','Providencia',22,true,'22:00');
    const timeConflict=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${timeId}',gen_random_uuid());`);
    if(timeConflict.code!==0 || !timeConflict.stdout.includes('"status": "review"'))throw new Error('Contradicción temporal no derivó a revisión');
    const reusedId='77777777-0000-4000-8000-000000000073';
    setupAutomaticRace(reusedId,'qa-reused-legitimate','QA Reused Different','inferred','confirmed','Providencia',23);
    applySql(`insert into public.events(slug,comedian,show,event_date,event_time,venue,comuna,ticket_provider,ticket_url,source_url,verified,sold_out,availability_status,archived_at) select 'qa-reused-earlier-day','QA Other Artist','QA Other Show',event_date-1,event_time,venue,comuna,ticket_provider,ticket_url,source_url,false,false,'unknown',now() from public.event_candidates where id='${reusedId}';`);
    const reused=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${reusedId}',gen_random_uuid());`);
    if(reused.code!==0 || !reused.stdout.includes('"status": "published"'))throw new Error(`URL reutilizada en función distinta: ${reused.stderr || reused.stdout}`);
    const historicalId='77777777-0000-4000-8000-000000000074';
    setupAutomaticRace(historicalId,'qa-reused-historical','QA Reused Historical','inferred','confirmed','Providencia',24);
    applySql(`insert into public.events(slug,comedian,show,event_date,event_time,venue,comuna,ticket_provider,ticket_url,source_url,verified,sold_out,availability_status,archived_at) select 'qa-reused-prior-year','QA Earlier Artist','QA Earlier Show',(event_date-interval '1 year')::date,event_time,venue,comuna,ticket_provider,ticket_url,source_url,false,false,'unknown',now() from public.event_candidates where id='${historicalId}';`);
    const historical=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${historicalId}',gen_random_uuid());`);
    if(historical.code!==0 || !historical.stdout.includes('"status": "review"') || !historical.stdout.includes('"source_history_ambiguous"'))throw new Error(`URL reutilizada históricamente no derivó a revisión: ${historical.stderr || historical.stdout}`);
    const testId='77777777-0000-4000-8000-000000000071';
    setupAutomaticRace(testId,'qa-regression-guards','QA Regression Guards');
    const check=async(label,status,reason)=>{
      const result=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${testId}',gen_random_uuid());`);
      if(result.code!==0 || !result.stdout.includes(`"status": "${status}"`) || (reason && !result.stdout.includes(`"${reason}"`)))throw new Error(`${label}: ${result.stderr || result.stdout}`);
    };
    applySql("update public.automatic_publishing_config set mode='MANUAL';");
    await check('MANUAL','blocked','manual_mode');
    applySql("update public.automatic_publishing_config set mode='HYBRID',enabled=false;");
    await check('Interruptor apagado','blocked','disabled');
    applySql("update public.automatic_publishing_config set enabled=true,authorized_sources='{}';");
    await check('Fuente no autorizada','blocked','source_not_authorized');
    applySql("update public.automatic_publishing_config set authorized_sources='{\"Ticketplus\":true}';");
    applySql(`update public.event_candidates set review_status='rejected' where id='${testId}';`);
    await check('Candidato rechazado','blocked','candidate_not_pending');
    applySql(`update public.event_candidates set review_status='pending',editorial_notes='posible coincidencia editorial' where id='${testId}';`);
    await check('Coincidencia ambigua','review','identity_ambiguous');
    applySql(`update public.event_candidates set editorial_notes=null,event_date=(now() at time zone 'America/Santiago')::date-1 where id='${testId}';`);
    await check('Función vencida','blocked','performance_not_future');
    applySql(`update public.event_candidates set event_date=source_event_date,comedian='QA Artista Corregida',show='QA Título Corregido' where id='${testId}';`);
    await check('Identidad editorial contradictoria','review','editorial_identity_unconfirmed');
    const preserved=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select count(*) from public.event_candidates where id='${testId}' and comedian='QA Artista Corregida' and show='QA Título Corregido' and review_status='pending'`]);
    if(preserved.stdout.trim()!=='1')throw new Error('Se perdió una corrección editorial');
    applySql(`update public.event_candidates set comedian='QA Regression Guards',show='QA Race Show qa-regression-guards' where id='${testId}'; update public.event_source_verifications set result='mismatch',conflicts='["synthetic_conflict"]' where observation_id in (select observation_id from public.event_evidence_links where candidate_id='${testId}');`);
    await check('Verificación contradictoria','review','independent_verification_not_current');
    applySql(`update public.event_source_verifications set result='verified',conflicts='[]',expires_at=checked_at-interval '1 second' where observation_id in (select observation_id from public.event_evidence_links where candidate_id='${testId}');`);
    await check('Verificación vencida','review','independent_verification_not_current');
    applySql(`update public.event_source_verifications set expires_at=checked_at+interval '24 hours' where observation_id in (select observation_id from public.event_evidence_links where candidate_id='${testId}'); insert into public.events(slug,comedian,show,event_date,event_time,venue,comuna,ticket_provider,ticket_url,source_url,verified,sold_out,availability_status,archived_at) select 'qa-regression-hidden',comedian,show,event_date,event_time,venue,comuna,ticket_provider,ticket_url,source_url,false,false,'unknown',now() from public.event_candidates where id='${testId}';`);
    await check('Evento ocultado y archivado','blocked','historical_or_duplicate');
    console.log('Prototipo SQL local: MANUAL, interruptor, fuente, rechazo, ambigüedad, vencimiento, verificación e histórico superados.');
  }
  const parityVectors=[
    {id:'77777777-0000-4000-8000-000000000051',suffix:'qa-parity-valid',artist:'QA Parity Valid',category:'confirmed',commune:'Providencia',days:21,expected:'eligible'},
    {id:'77777777-0000-4000-8000-000000000052',suffix:'qa-parity-category',artist:'QA Parity Category',category:'inferred',commune:'Providencia',days:22,expected:'review'},
    {id:'77777777-0000-4000-8000-000000000053',suffix:'qa-parity-commune',artist:'QA Parity Commune',category:'confirmed',commune:'Ñuñoa',days:23,expected:'review'},
    {id:'77777777-0000-4000-8000-000000000054',suffix:'qa-parity-past',artist:'QA Parity Past',category:'confirmed',commune:'Providencia',days:-1,expected:'blocked'},
  ];
  for(const vector of parityVectors){
    setupAutomaticRace(vector.id,vector.suffix,vector.artist,'confirmed',vector.category,vector.commune,vector.days);
    const date=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select ((now() at time zone 'America/Santiago')::date+(${vector.days}))::text;`]).stdout.trim();
    const o={...observation,source_url:`https://ticketplus.cl/events/${vector.suffix}`,ticket_url:`https://ticketplus.cl/events/${vector.suffix}`,normalized_date:date,date_status:'confirmed',evidence:{fields:{title:claim(`QA Race Show ${vector.suffix}`),comedy:{...claim('Stand Up'),status:vector.category},venue:claim('Palermo Teatro Bar')},conflicts:[]}};
    const c={...candidate,id:vector.id,comedian:vector.artist,show:`QA Race Show ${vector.suffix}`,event_date:date,comuna:vector.commune};
    const local=evaluateInformational({candidate:c,observation:o,identity:'source_record',history:'clear',now:new Date(),mode:'HYBRID'}).classification;
    const server=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${vector.id}',gen_random_uuid());`);
    const serverStatus=server.code===0 ? JSON.parse(server.stdout.trim()).status : 'error';
    if(local!==vector.expected || (serverStatus==='published'?'eligible':serverStatus)!==local)throw new Error(`Divergencia informativa ${vector.suffix}: ${local}/${serverStatus}`);
  }
  const disableId='77777777-0000-4000-8000-000000000063';
  setupAutomaticRace(disableId,'qa-race-disable','QA Disable Artist');
  const disabling=executeAsync(`begin; ${adminClaims} select public.radarrisas_set_automatic_publishing_config_v1('MANUAL',false,'a2-v1','{}'::jsonb); select pg_sleep(1); commit;`);
  let locked=false;
  for(let attempt=0;attempt<40;attempt++){
    const q=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select exists(select 1 from pg_locks where locktype='advisory' and classid=0 and objid=19771024 and granted);"]);
    if(q.stdout.trim()==='t'){locked=true;break;} await new Promise(resolve=>setTimeout(resolve,25));
  }
  if(!locked)throw new Error('No se pudo observar el cerrojo de desactivación');
  const afterDisable=executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${disableId}','77777777-0000-4000-8000-000000000064');`);
  const [disabled,attempted]=await Promise.all([disabling,afterDisable]);
  if(disabled.code!==0 || attempted.code!==0 || !attempted.stdout.includes('disabled'))throw new Error('Una publicación usó configuración anterior a la desactivación');
  const countDisabled=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select count(*) from public.events where comedian='QA Disable Artist';"]);
  if(countDisabled.stdout.trim()!=='0')throw new Error('Se publicó después de confirmar desactivación');

  if(process.env.RADARRISAS_LOCAL_RECOVERY_RPC){
    const path=process.env.RADARRISAS_LOCAL_RECOVERY_RPC;
    if(process.env.RADARRISAS_TEST_SHARED_EVALUATOR_DRAFT!=='true' || !path.includes('/RadarRisas/Staging Backups/b2-before-') || !path.endsWith('/rpc-before.sql'))throw new Error('Ruta de respaldo de recuperación inválida');
    const previous=await readFile(path,'utf8');
    if(!previous.includes('FUNCTION public.radarrisas_publish_verified_candidate_v1'))throw new Error('Definición anterior ausente');
    applySql(previous);
    const restored=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure)"]).stdout.trimEnd();
    if(restored!==previous.trimEnd())throw new Error('Definición restaurada difiere del respaldo');
    applySql(await readFile(new URL('supabase/migrations/202612010002_shared_informational_evaluator.sql',root),'utf8'));
    const again=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select position('radarrisas_evaluation_context_v1' in pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure))>0,has_function_privilege('anon','public.radarrisas_publish_verified_candidate_v1(uuid,uuid)','execute')"]);
    if(again.stdout.trim()!=='t|f')throw new Error('Reinstalación local o permisos inválidos');
    console.log('Restauración local de RPC respaldada y reinstalación de migración superadas.');
  }
  if(process.env.RADARRISAS_LOCAL_RECOVERY_CONTEXT){
    const path=process.env.RADARRISAS_LOCAL_RECOVERY_CONTEXT;
    if(process.env.RADARRISAS_TEST_ORIGINAL_DATE_FIX!=='true' || !path.includes('/RadarRisas/Staging Backups/b2-before-') || !path.endsWith('/context-before.sql'))throw new Error('Respaldo de constructor inválido');
    const previous=await readFile(path,'utf8');
    if(!previous.includes('FUNCTION private.radarrisas_evaluation_context_v1'))throw new Error('Constructor anterior ausente');
    applySql(previous);
    const restored=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select pg_get_functiondef('private.radarrisas_evaluation_context_v1(uuid,timestamp with time zone)'::regprocedure)"]).stdout.trimEnd();
    if(restored!==previous.trimEnd())throw new Error('Constructor restaurado difiere del respaldo');
    applySql(await readFile(new URL('supabase/migrations/202612010003_require_confirmed_original_date.sql',root),'utf8'));
    const result=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select position('original_date''->>''status''=''confirmed' in pg_get_functiondef('private.radarrisas_evaluation_context_v1(uuid,timestamp with time zone)'::regprocedure))>0,has_function_privilege('radarrisas_verifier','private.radarrisas_evaluation_context_v1(uuid,timestamp with time zone)','execute')"]);
    if(result.stdout.trim()!=='t|f')throw new Error('Reaplicación o permisos del constructor inválidos');
    console.log('Restauración local de constructor respaldado y reaplicación de corrección superadas.');
  }
  if(process.env.RADARRISAS_LOCAL_RECOVERY_PAIR){
    const path=process.env.RADARRISAS_LOCAL_RECOVERY_PAIR;
    if(process.env.RADARRISAS_TEST_EXPLICIT_YEAR_FIX!=='true' || !path.includes('/RadarRisas/Staging Backups/b2-before-') || path.endsWith('/'))throw new Error('Ruta de respaldo inválida');
    const context=await readFile(`${path}/context-before.sql`,'utf8'), evaluator=await readFile(`${path}/evaluator-before.sql`,'utf8');
    if(!context.includes('FUNCTION private.radarrisas_evaluation_context_v1') || !evaluator.includes('FUNCTION private.radarrisas_informational_v1'))throw new Error('Funciones respaldadas inválidas');
    applySql(context);applySql(evaluator);
    const restoredContext=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select pg_get_functiondef('private.radarrisas_evaluation_context_v1(uuid,timestamptz)'::regprocedure)"]).stdout.trimEnd();
    const restoredEvaluator=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select pg_get_functiondef('private.radarrisas_informational_v1(jsonb,text,timestamptz)'::regprocedure)"]).stdout.trimEnd();
    if(restoredContext!==context.trimEnd() || restoredEvaluator!==evaluator.trimEnd())throw new Error('Restauración local no coincide con respaldo');
    applySql(await readFile(new URL('supabase/migrations/202612010004_support_verified_explicit_year.sql',root),'utf8'));
    const check=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',"select position('verified_explicit_year' in pg_get_functiondef('private.radarrisas_informational_v1(jsonb,text,timestamptz)'::regprocedure))>0,has_function_privilege('radarrisas_verifier','private.radarrisas_informational_v1(jsonb,text,timestamptz)','execute')"]);
    if(check.stdout.trim()!=='t|f')throw new Error('Reaplicación o permisos inválidos');
    console.log('Restauración local de ambas funciones respaldadas y reaplicación de migración superadas.');
  }
  if(process.env.RADARRISAS_TEST_MVP_DATE_GUARD==='true'){
    if(process.env.RADARRISAS_TEST_BOUND_VERIFICATION!=='true' || process.env.RADARRISAS_TEST_SHARED_EVALUATOR_DRAFT!=='true')throw new Error('Faltan dependencias de prueba del bloqueo MVP');
    applySql(await readFile(new URL('supabase/migrations/202612010013_hold_inferred_publication.sql',root),'utf8'));
  }
  if(process.env.RADARRISAS_TEST_B3_GUARD==='true'){
    if(process.env.RADARRISAS_TEST_C2_EVENT_UPDATE_GUARD==='true'){
      applySql("insert into public.events(id,slug,comedian,show,event_date,event_time,venue,comuna,ticket_provider,ticket_url,verified,archived_at) values ('bbbbbbbb-0000-4000-8000-000000000201','qa-c2-hidden','QA Hidden','QA Hidden Show',current_date+30,'20:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa-hidden',false,now()),('bbbbbbbb-0000-4000-8000-000000000202','qa-c2-visible','QA Visible','QA Visible Show',current_date+30,'20:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa-visible',true,null),('bbbbbbbb-0000-4000-8000-000000000203','qa-c2-archived','QA Archived','QA Archived Show',current_date+30,'20:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa-archived',true,now()),('bbbbbbbb-0000-4000-8000-000000000204','qa-c2-unverified','QA Unverified','QA Unverified Show',current_date+30,'20:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa-unverified',false,null);");
    }
    applySql(await readFile(new URL('supabase/tests/database/staging-concurrency-guard.sql',root),'utf8'));
    applySql(await readFile(new URL('supabase/tests/database/staging-concurrency-guard-test.sql',root),'utf8'));
    if(process.env.RADARRISAS_TEST_C2_EVENT_UPDATE_GUARD==='true'){
      applySql(await readFile(new URL('supabase/drafts/c2_guard_existing_event_visibility.sql',root),'utf8'));
      applySql(`do $$ begin
        begin update public.events set verified=true,archived_at=null where id='bbbbbbbb-0000-4000-8000-000000000201'; raise exception 'Activación no bloqueada'; exception when insufficient_privilege then null; end;
        begin update public.events set archived_at=null where id='bbbbbbbb-0000-4000-8000-000000000203'; raise exception 'Desarchivo no bloqueado'; exception when insufficient_privilege then null; end;
        begin update public.events set verified=true where id='bbbbbbbb-0000-4000-8000-000000000204'; raise exception 'Verificación no bloqueada'; exception when insufficient_privilege then null; end;
        begin update public.events set event_date=event_date+1 where id='bbbbbbbb-0000-4000-8000-000000000202'; raise exception 'Cambio de función no bloqueado'; exception when insufficient_privilege then null; end;
        begin update public.events set show='QA cambio editorial' where id='bbbbbbbb-0000-4000-8000-000000000202'; raise exception 'Edición pública no bloqueada'; exception when insufficient_privilege then null; end;
        begin update public.events set image_url='https://example.invalid/fixture.png' where id='bbbbbbbb-0000-4000-8000-000000000202'; raise exception 'Imagen pública no bloqueada'; exception when insufficient_privilege then null; end;
        begin update public.events set featured=true where id='bbbbbbbb-0000-4000-8000-000000000202'; raise exception 'Destacado público no bloqueado'; exception when insufficient_privilege then null; end;
        update public.events set price_from=1234 where id='bbbbbbbb-0000-4000-8000-000000000202';
      end $$;`);
      console.log('Guardia C.2 local: reactivación y cambio editorial bloqueados; actualización comercial conservada.');
    }
    const guardedId='bbbbbbbb-0000-4000-8000-000000000003';
    setupAutomaticRace(guardedId,'qa-sandbox-guard-rpc','QA Guard Race');
    applySql(`update public.event_candidates set editorial_notes='SYNTHETIC STAGING FIXTURE — NEVER TRANSFER TO PRODUCTION' where id='${guardedId}'; insert into private.radarrisas_b3_synthetic_allowlist select id,source_record_id,source_url from public.event_candidates where id='${guardedId}'; update public.automatic_publishing_config set mode='HYBRID',enabled=true,authorized_sources='{"Ticketplus":true}';`);
    const guarded=await Promise.all([1,2].map(()=>executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${guardedId}',gen_random_uuid());`)));
    if(guarded.some(r=>r.code!==0) || guarded.filter(r=>r.stdout.includes('"status": "published"')).length!==1)throw new Error('Carrera de RPC bajo guardia no produjo una publicación');
    if(process.env.RADARRISAS_TEST_BOUND_VERIFICATION==='true'){
      const outsideId='bbbbbbbb-0000-4000-8000-000000000004';
      setupAutomaticRace(outsideId,'qa-outside-bound-guard','QA Outside Bound Guard');
      const ids=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select o.id,v.id from public.event_evidence_observations o join public.event_evidence_links l on l.observation_id=o.id join public.event_source_verifications v on v.observation_id=o.id where l.candidate_id='${outsideId}';`]).stdout.trim().split('|');
      if(ids.length!==2)throw new Error('Fixture sin vinculación para guardia');
      const rejected=await executeAsync(`${autoClaims} select public.radarrisas_publish_bound_verification_v1('${outsideId}','${ids[0]}','${ids[1]}',gen_random_uuid());`);
      if(rejected.code===0 || !rejected.stderr.includes('B3: publicación fuera del inventario sintético'))throw new Error('La RPC vinculada no quedó protegida por la allowlist');
    }
    applySql(`update public.automatic_publishing_config set mode='MANUAL',enabled=false,authorized_sources='{}'; update public.events set verified=false,archived_at=now() where source_url='https://ticketplus.cl/events/qa-sandbox-guard-rpc';`);
    if(process.env.RADARRISAS_TEST_C2_EVENT_UPDATE_GUARD==='true')applySql('drop trigger radarrisas_c2_guard_existing_event_visibility on public.events; drop function private.radarrisas_c2_guard_existing_event_visibility();');
    applySql(await readFile(new URL('supabase/tests/database/staging-concurrency-guard-remove.sql',root),'utf8'));
    console.log('Guardia B.3: aislamiento y permisos locales superados.');
  }

  if(process.env.RADARRISAS_TEST_MVP_DATE_GUARD==='true'){
    for(const [mode,id,suffix,route] of [
      ['HYBRID','bbbbbbbb-0000-4000-8000-000000000101','mvp-hybrid-direct','direct'],
      ['EXTENDED','bbbbbbbb-0000-4000-8000-000000000102','mvp-extended-direct','direct'],
      ['HYBRID','bbbbbbbb-0000-4000-8000-000000000103','mvp-hybrid-bound','bound'],
      ['EXTENDED','bbbbbbbb-0000-4000-8000-000000000104','mvp-extended-bound','bound'],
    ]){
      applySql(`update public.automatic_publishing_config set mode='${mode}',enabled=true,authorized_sources='{"Ticketplus":true}'::jsonb;`);
      setupAutomaticRace(id,suffix,`QA ${suffix}`,'inferred','confirmed','Providencia',20,true,'20:00','confirmed',false);
      let sql=`select public.radarrisas_publish_verified_candidate_v1('${id}',gen_random_uuid());`;
      if(route==='bound') {
        const ids=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select o.id,v.id from public.event_evidence_observations o join public.event_evidence_links l on l.observation_id=o.id join public.event_source_verifications v on v.observation_id=o.id where l.candidate_id='${id}';`]).stdout.trim().split('|');
        if(ids.length!==2)throw new Error('Fixture sin vinculación única');
        sql=`select public.radarrisas_publish_bound_verification_v1('${id}','${ids[0]}','${ids[1]}',gen_random_uuid());`;
      }
      const result=await executeAsync(`${autoClaims} ${sql}`);
      if(result.code!==0 || !result.stdout.includes('"status": "review"') || !result.stdout.includes('mvp_date_not_confirmed'))throw new Error(`El bloqueo MVP falló en ${mode}/${route}: ${result.stderr} ${result.stdout}`);
      const count=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select count(*) from public.events where source_url='https://ticketplus.cl/events/${suffix}';`]);
      if(count.stdout.trim()!=='0')throw new Error('Una función inferida fue publicada');
    }
    const explicit='bbbbbbbb-0000-4000-8000-000000000105';
    setupAutomaticRace(explicit,'mvp-explicit','QA MVP Explicit');
    const allowed=await executeAsync(`${autoClaims} select public.radarrisas_publish_verified_candidate_v1('${explicit}',gen_random_uuid());`);
    if(allowed.code!==0 || !allowed.stdout.includes('"status": "published"'))throw new Error(`La fecha explícita no pudo publicarse: ${allowed.stderr} ${allowed.stdout}`);
    const boundExplicit='bbbbbbbb-0000-4000-8000-000000000106', boundRun='bbbbbbbb-0000-4000-8000-000000000107';
    setupAutomaticRace(boundExplicit,'mvp-explicit-bound','QA MVP Explicit Bound');
    const boundIds=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select o.id,v.id from public.event_evidence_observations o join public.event_evidence_links l on l.observation_id=o.id join public.event_source_verifications v on v.observation_id=o.id where l.candidate_id='${boundExplicit}';`]).stdout.trim().split('|');
    if(boundIds.length!==2)throw new Error('Fixture explícita sin vinculación única');
    const boundSql=`${autoClaims} select public.radarrisas_publish_bound_verification_v1('${boundExplicit}','${boundIds[0]}','${boundIds[1]}','${boundRun}');`;
    const boundOnce=await executeAsync(boundSql), boundTwice=await executeAsync(boundSql);
    if(boundOnce.code!==0 || !boundOnce.stdout.includes('"status": "published"') || boundTwice.code!==0 || !boundTwice.stdout.includes('"idempotent": true'))throw new Error(`Fecha explícita vinculada no fue idempotente: ${boundOnce.stderr} ${boundTwice.stderr}`);
    for(const role of ['anon','authenticated','radarrisas_automation']) {
      const privileges=run('docker',['exec',container,'psql','-qAt','-U','postgres','-c',`select has_function_privilege('${role}','public.radarrisas_publish_verified_candidate_v1(uuid,uuid)','execute'),has_function_privilege('${role}','public.radarrisas_publish_bound_verification_v1(uuid,uuid,uuid,uuid)','execute');`]);
      if(privileges.stdout.trim()!=='f|f')throw new Error(`Acceso indebido a las RPC de publicación: ${role}`);
    }
    applySql("update public.automatic_publishing_config set mode='MANUAL',enabled=false,authorized_sources='{}';");
    console.log('Bloqueo MVP: inferidas retenidas en ambas RPC y modos; fecha explícita publicada en PostgreSQL local.');
  }

  console.log("Supabase integration: all local database assertions passed.");
  console.log("Concurrent approvals: exactly one publication succeeded.");
  console.log("Concurrent source ingestion: idempotency and shared URLs passed.");
  console.log("Draft automatic publishing: manual race and concurrent disable passed in isolated PostgreSQL.");
  console.log("Draft parity: valid, category, geography, past, inferred HYBRID and verified EXTENDED fixtures agree.");
  console.log("Anonymous and unauthorized RPC invocation: rejected.");
} finally {
  run("docker", ["rm", "--force", container], { allowFailure: true });
}
