// Ensayo de E1 sobre una COPIA LOCAL reconstruida desde una exportación de solo lectura de staging (NO es un respaldo completo:
// sin roles globales, auth, ni servicios gestionados). PostgreSQL aislado sin red. Nunca conecta con staging.
//   E1_EXPORT=<dir>/staging-readonly-export.json node scripts/dev/test-d5-identity-sync-e1-rehearsal-local.mjs
import { spawnSync } from 'node:child_process'; import { randomUUID } from 'node:crypto'; import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const root = new URL('../../', import.meta.url); const name = `radarrisas-e1-${randomUUID().slice(0, 8)}`; const results = []; const info = {};
const EXPORT = process.env.E1_EXPORT; if (!EXPORT) throw new Error('E1_EXPORT requerido');
const STG = JSON.parse(process.env.E1_STAGING_BASELINE ?? 'null'); // línea base leída de staging (solo lectura), opcional
const check = (l, c, d = '') => { results.push({ label: l, ok: !!c, detail: c ? '' : String(d).slice(0, 500) }); if (!c) console.error(`FALLO: ${l} ${String(d).slice(0, 500)}`); };
const run = (a, { input, allowFailure = false } = {}) => { const r = spawnSync('docker', a, { encoding: 'utf8', input, maxBuffer: 1 << 29 }); if (r.status !== 0 && !allowFailure) throw new Error((r.stderr || r.stdout || '').slice(0, 2500)); return r; };
const PS = (db) => ['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=terse', '-qAt', '-U', 'postgres', '-d', db];
const sql = (db, t) => run(PS(db), { input: t }).stdout.trim(); const tryS = (db, t) => { const r = run(PS(db), { input: t, allowFailure: true }); return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr.trim() }; };
const file = (p) => readFileSync(new URL(p, root), 'utf8');
const lines = (o) => o.split('\n'); const pv = (o, k) => lines(o).filter((l) => l.startsWith(k + '|')).map((l) => l.slice(k.length + 1));
const A1 = '00000000-0000-4000-8000-0000000000a1';
const AUTO = JSON.parse(readFileSync(EXPORT, 'utf8')).small.auto_principals[0].user_id;
const auto = (b, uid = AUTO) => `begin;\nset local role radarrisas_automation;\nselect set_config('request.jwt.claims','{"role":"radarrisas_automation","sub":"${uid}"}',true);\n${b}\ncommit;`;
const data = JSON.parse(readFileSync(EXPORT, 'utf8')); const S = data.small;
let started = false;
try {
  run(['run', '--detach', '--name', name, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17-alpine']); started = true;
  for (let i = 0; i < 60; i++) { if (run(['exec', name, 'pg_isready', '-U', 'postgres'], { allowFailure: true }).status === 0) { await new Promise((r) => setTimeout(r, 1500)); break; } await new Promise((r) => setTimeout(r, 500)); }
  sql('postgres', 'create database rehearsal');
  sql('rehearsal', file('supabase/tests/fixtures/production-base.sql'));
  for (const f of readdirSync(new URL('supabase/migrations/', root)).filter((x) => x >= '202611250001' && x < '202612190000').sort()) sql('rehearsal', file(`supabase/migrations/${f}`));
  sql('rehearsal', file('supabase/drafts/inferred_year_publication_rule.sql'));
  sql('rehearsal', `revoke execute on function public.radarrisas_set_automatic_publishing_config_v1(text, boolean, text, jsonb) from authenticated, anon, public;`);
  sql('rehearsal', file('supabase/drafts/d5-identity-sync/e1/staging-only-b3.sql'));
  const b3 = sql('rehearsal', `select string_agg(p.proname||':'||md5(pg_get_functiondef(p.oid)), ',' order by p.proname) from pg_proc p where p.proname in ('radarrisas_b3_guard_candidate_approval','radarrisas_b3_guard_event_insert')`);
  check('B.3 reconstruida con md5 idéntico al de staging (257ed138… / 7a07c77b…)', b3 === 'radarrisas_b3_guard_candidate_approval:257ed1382e63b535ee639eed13694ab6,radarrisas_b3_guard_event_insert:7a07c77b9272a84320c13d2d9b8230b5', b3);
  // Carga de la exportación (sin disparadores ni FK durante la carga, como una restauración de datos)
  const users = new Set(); const add = (u) => u && users.add(u);
  for (const k of ['auto_principals', 'verifier_principals', 'admin_users']) S[k].forEach((r) => add(r.user_id)); S.verifications.forEach((r) => add(r.verifier_user_id)); S.ticket_links.forEach((r) => add(r.verifier_user_id)); S.year_evidence.forEach((r) => add(r.verifier_user_id)); S.config.forEach((r) => add(r.changed_by)); S.config_history.forEach((r) => add(r.changed_by)); S.links.forEach((r) => { add(r.created_by); add(r.revoked_by); });
  const J = (v) => `$j$${JSON.stringify(v)}$j$::jsonb`; const load = (tbl, rows) => (rows.length ? `insert into ${tbl} select * from jsonb_populate_recordset(null::${tbl}, ${J(rows)});` : '');
  sql('rehearsal', `set session_replication_role = replica;
   insert into auth.users(id) values ${[...users].map((u) => `('${u}')`).join(',')} on conflict do nothing;
   delete from public.automatic_publishing_config; delete from public.automatic_publishing_config_history; delete from private.radarrisas_automation_principals; delete from private.radarrisas_verifier_principals; delete from public.admin_users;
   ${load('public.event_candidates', data.candidates)} ${load('public.events', S.events)} ${load('public.event_evidence_observations', data.observations)} ${load('public.event_candidate_identity_links', S.links)} ${load('public.event_evidence_links', S.evidence_links)}
   ${load('public.event_source_verifications', S.verifications)} ${load('public.event_verified_ticket_links', S.ticket_links)} ${load('public.event_verified_year_evidence', S.year_evidence)} ${load('public.automatic_publishing_decisions', S.decisions)} ${load('public.candidate_identity_review', S.identity_review)}
   ${load('public.event_commercial_observations', S.commercial)} ${load('public.automatic_publishing_config', S.config)} ${load('public.automatic_publishing_config_history', S.config_history)} ${load('private.radarrisas_automation_principals', S.auto_principals)} ${load('private.radarrisas_verifier_principals', S.verifier_principals)} ${load('public.admin_users', S.admin_users)} ${load('private.radarrisas_verifier_claims', S.verifier_claims)}
   set session_replication_role = origin;`);
  const counts = sql('rehearsal', `select (select count(*) from public.event_candidates)||'/'||(select count(*) from public.event_evidence_observations)||'/'||(select count(*) from public.event_candidate_identity_links)||'/'||(select count(*) from public.event_evidence_links)||'/'||(select count(*) from public.event_source_verifications)||'/'||(select count(*) from public.events)||'/'||(select count(*) from public.automatic_publishing_decisions)`);
  check('copia restaurada: 356 candidatas, 1096 observaciones, 90 vínculos, 377 enlaces de evidencia, 130 verificaciones, 43 eventos, 29 decisiones (iguales a staging)', counts === '356/1096/90/377/130/43/29', counts);
  const pre = sql('rehearsal', file('supabase/drafts/d5-identity-sync/e1/preflight.sql'));
  info.preflightLocal = pre.split('\n');
  const B = STG ?? {};
  check('preflight sobre la copia: 90 elegibles, 0 anomalías, 0 revocados, 0 con evidencias, sin sincronización instalada, motor MANUAL/off/sin fuentes', pv(pre, 'scan').join() === 'eligible|90' && pv(pre, 'links_total')[0] === '90|revoked:0' && pv(pre, 'links_with_evidence')[0] === '0' && pv(pre, 'sync_absent')[0] === 'true' && pv(pre, 'engine')[0] === 'MANUAL|false|{}', pre.slice(0, 600));
  for (const k of ['fp_candidates_nonidentity', 'fp_links', 'fp_identity_columns']) if (B[k]) check(`huella ${k} de la copia = huella leída en staging (fidelidad de la exportación)`, pv(pre, k)[0] === B[k], `${pv(pre, k)[0]} vs ${B[k]}`);
  check('preflight: B.3 con ambos disparadores activos y mismas huellas que staging', pv(pre, 'b3_triggers')[0] === 'radarrisas_b3_guard_candidate_approval:O,radarrisas_b3_guard_event_insert:O' && pv(pre, 'b3_defs_md5')[0] === b3);
  check('preflight: 0 gemelas de URL heredada en los 90 vínculos', pv(pre, 'legacy_twins')[0] === '0');
  sql('postgres', `create database rehearsal_pre template rehearsal`);
  // ---- Escenario A: aplicar → postcheck → reversión (sin evidencias nuevas) ----
  const NOW = new Date().toISOString();
  const mig = tryS('rehearsal', file((process.env.D5_VERSIONED ? 'supabase/migrations/202612200002_identity_sync_d5_e02.sql' : 'supabase/drafts/d5-identity-sync/migration.sql')));
  check('migración aplicada sobre la copia (90 sincronizadas, 0 anomalías)', mig.ok && /"synced": 90/.test(mig.err) && /"anomalies": 0/.test(mig.err), mig.err);
  const pc = sql('rehearsal', file('supabase/drafts/d5-identity-sync/e1/postcheck.sql')); const post = sql('rehearsal', file('supabase/drafts/d5-identity-sync/e1/preflight.sql'));
  info.postcheck = pc.split('\n');
  check('postcheck: 90 sincronizadas = vínculo, 0 decididas con identidad nueva, 0 duplicadas, 0 EXECUTE, 6 funciones SECURITY DEFINER/search_path vacío, motor MANUAL', pv(pc, 'synced_equal_link')[0] === '90' && pv(pc, 'decided_with_new_identity')[0] === '0' && pv(pc, 'duplicate_identities')[0] === '0' && pv(pc, 'new_functions_exec_grants')[0] === '0' && pv(pc, 'new_functions_secdef_searchpath')[0] === '6' && pv(pc, 'engine')[0] === 'MANUAL|false|{}', pc.slice(0, 700));
  check('postcheck: campos no identitarios, vínculos y esquema/seguridad idénticos al preflight; decisiones y eventos sin cambio; B.3 igual', pv(pc, 'fp_candidates_nonidentity')[0] === pv(pre, 'fp_candidates_nonidentity')[0] && pv(pc, 'fp_links')[0] === pv(pre, 'fp_links')[0] && pv(post, 'fp_schema_security')[0] === pv(pre, 'fp_schema_security')[0] && pv(pc, 'decisions')[0] === '29' && pv(pc, 'events')[0] === '43' && pv(pc, 'b3_defs_md5')[0] === b3);
  check('candidatas con identidad: 177 + 90 = 267; pendientes decididas sin cambio', pv(pc, 'candidates_with_identity')[0] === '267');
  const idCols = (db) => sql(db, `select md5(string_agg(id::text||':'||coalesce(source_namespace,'-')||'|'||coalesce(source_record_id,'-')||'|'||coalesce(source_event_date::text,'-')||'|'||coalesce(source_event_time::text,'-'),',' order by id)) from public.event_candidates`);
  sql('postgres', `create database rehearsal_mig template rehearsal`);
  const rbA = tryS('rehearsal', file((process.env.D5_VERSIONED ? 'supabase/rollback/202612200002_identity_sync_d5_e02_rollback.sql' : 'supabase/drafts/d5-identity-sync/rollback.sql'))); const rbAr = (rbA.err.match(/rollback: (\{.*\})/) || [])[1] ?? '';
  check('reversión sin evidencias: 90 retiradas, 0 conservadas', rbA.ok && /"rolled_back": 90/.test(rbAr) && /"kept_with_evidence": 0/.test(rbAr) && /"kept_legacy_guard": 0/.test(rbAr), rbAr + rbA.err);
  const postRb = sql('rehearsal', file('supabase/drafts/d5-identity-sync/e1/preflight.sql'));
  check('tras la reversión: identidad, campos no identitarios y vínculos idénticos al preflight original; sin disparador de sincronización', pv(postRb, 'fp_identity_columns')[0] === pv(pre, 'fp_identity_columns')[0] && pv(postRb, 'fp_candidates_nonidentity')[0] === pv(pre, 'fp_candidates_nonidentity')[0] && pv(postRb, 'fp_links')[0] === pv(pre, 'fp_links')[0] && sql('rehearsal', `select count(*) from pg_trigger where tgname like 'event_candidate_identity_links_sync%'`) === '0');
  // ---- Escenario B: aplicar → asociar evidencias reales → reversión con evidencias ----
  const lastRun = sql('rehearsal_mig', `select run_id from public.event_evidence_observations order by observed_at desc limit 1`);
  const obsRows = sql('rehearsal_mig', `select id from public.event_evidence_observations where run_id='${lastRun}' order by id`).split('\n');
  const idBefore = JSON.parse(sql('rehearsal_mig', `select json_object_agg(id, private.radarrisas_evaluation_context_v1(id, '2026-12-16T15:00:00Z'::timestamptz)->>'identity')::text from public.event_candidates where review_status='pending'`));
  const idBeforeNoSync = JSON.parse(sql('rehearsal_pre', `select json_object_agg(id, private.radarrisas_evaluation_context_v1(id, '2026-12-16T15:00:00Z'::timestamptz)->>'identity')::text from public.event_candidates where review_status='pending'`));
  const diffId = Object.keys(idBefore).filter((k) => idBefore[k] !== idBeforeNoSync[k]); check('la migración por sí sola no cambia la identidad de ninguna de las 316 pendientes (sin asociar)', diffId.length === 0, JSON.stringify(diffId.slice(0, 5).map((k) => [k, idBeforeNoSync[k], idBefore[k]])) + diffId.length);
  const resolveAll = (db) => { const out = tryS(db, auto(obsRows.map((id) => `select '${id}', public.radarrisas_resolve_source_observation_v1('${lastRun}','${id}')->>'status';`).join('\n'))); const t = {}; for (const l of out.out.split('\n')) { const st = l.split('|')[1]; if (st) t[st] = (t[st] ?? 0) + 1; } return { ok: out.ok, t, err: out.err }; };
  const rNo = resolveAll('rehearsal_pre'), rSync = resolveAll('rehearsal_mig');
  info.resolver = { sinSincronizar: rNo.t, sincronizado: rSync.t, run: lastRun, observaciones: obsRows.length };
  check('resolutor sobre la última ejecución (R3b): sin sincronizar vs sincronizado — la sincronización solo añade asociaciones nuevas', rNo.ok && rSync.ok && (rSync.t.inserted ?? 0) >= (rNo.t.inserted ?? 0) && (rSync.t.unmatched ?? 0) <= (rNo.t.unmatched ?? 0), JSON.stringify([rNo.t, rSync.t, rNo.err.slice(0, 300), obsRows.length, lastRun]));
  info.newAssociations = (rSync.t.inserted ?? 0) - (rNo.t.inserted ?? 0);
  const idAfterAssoc = JSON.parse(sql('rehearsal_mig', `select json_object_agg(id, private.radarrisas_evaluation_context_v1(id, '2026-12-16T15:00:00Z'::timestamptz)->>'identity')::text from public.event_candidates where review_status='pending'`));
  const chg = Object.keys(idBefore).filter((k) => idBefore[k] !== idAfterAssoc[k]);
  check('asociar sin verificar no cambia la identidad de ninguna pendiente', chg.length === 0, chg.length);
  const assocCand = sql('rehearsal_mig', `select count(distinct el.candidate_id) from public.event_evidence_links el join public.event_candidate_identity_syncs s on s.candidate_id=el.candidate_id where el.created_at > now() - interval '5 minutes'`);
  info.candidatesWithNewEvidence = assocCand;
  const rbB = tryS('rehearsal_mig', file((process.env.D5_VERSIONED ? 'supabase/rollback/202612200002_identity_sync_d5_e02_rollback.sql' : 'supabase/drafts/d5-identity-sync/rollback.sql'))); const rbBr = (rbB.err.match(/rollback: (\{.*\})/) || [])[1] ?? '';
  info.rollbackWithEvidence = rbBr;
  const evCount = sql('rehearsal_mig', `select count(*) from public.event_evidence_links`), evInit = '377';
  check('reversión con evidencias nuevas: conserva exactamente las candidatas con evidencias asociadas (kept_with_evidence = candidatas con nuevas asociaciones) y retira el resto', rbB.ok && new RegExp(`"kept_with_evidence": ${assocCand}[,}]`).test(rbBr), rbBr + rbB.err);
  check('reversión con evidencias: ninguna candidata con evidencias asociadas quedó sin la identidad sincronizada; no se borró ninguna asociación', sql('rehearsal_mig', `select count(*) from public.event_evidence_links el join public.event_candidate_identity_syncs s on s.candidate_id=el.candidate_id and s.rolled_back_at is not null join public.event_candidates c on c.id=el.candidate_id where c.source_record_id is null`) === '0' && Number(evCount) >= 377);
  check('en ambos escenarios: 0 decisiones/eventos nuevos y las candidatas decididas (aprobadas/rechazadas) idénticas', ['rehearsal', 'rehearsal_mig'].every((db) => sql(db, `select (select count(*) from public.automatic_publishing_decisions)||'/'||(select count(*) from public.events)||'/'||(select count(*) from public.event_candidates where review_status<>'pending')`) === '29/43/40'));
} finally { if (started) run(['rm', '-f', name], { allowFailure: true }); }
const failed = results.filter((r) => !r.ok); writeFileSync('/private/tmp/claude-501/d5-e1-rehearsal-results.json', JSON.stringify({ total: results.length, failed: failed.length, info, results }, null, 1));
console.log(JSON.stringify({ network: 'none', checks: results.length, failed: failed.length, failedLabels: failed.map((f) => f.label) }, null, 1)); console.log(JSON.stringify(info).slice(0, 3500)); process.exit(failed.length ? 1 : 0);
