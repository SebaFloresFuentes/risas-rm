// Ensayo de E1 sobre una copia aislada RESTAURADA desde el respaldo completo de staging (pg_dump -Fc de public, private, auth,
// supabase_migrations; sin roles globales ni servicios gestionados). Contenedor sin red. Nunca conecta con staging.
//   E1_DUMP=<dir>/staging-before-d5.dump node scripts/dev/test-d5-identity-sync-e1-backup-rehearsal-local.mjs
import { spawnSync, spawn } from 'node:child_process'; import { randomUUID } from 'node:crypto'; import { readFileSync, writeFileSync } from 'node:fs'; import { dirname, basename } from 'node:path';
const root = new URL('../../', import.meta.url); const name = `radarrisas-e1b-${randomUUID().slice(0, 8)}`; const results = []; const info = {};
const DUMP = process.env.E1_DUMP; if (!DUMP) throw new Error('E1_DUMP requerido');
const check = (l, c, d = '') => { results.push({ label: l, ok: !!c, detail: c ? '' : String(d).slice(0, 500) }); if (!c) console.error(`FALLO: ${l} ${String(d).slice(0, 500)}`); };
const run = (a, { input, allowFailure = false } = {}) => { const r = spawnSync('docker', a, { encoding: 'utf8', input, maxBuffer: 1 << 29 }); if (r.status !== 0 && !allowFailure) throw new Error((r.stderr || r.stdout || '').slice(0, 2500)); return r; };
const PS = (db) => ['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=terse', '-qAt', '-U', 'postgres', '-d', db];
const sql = (db, t) => run(PS(db), { input: t }).stdout.trim(); const tryS = (db, t) => { const r = run(PS(db), { input: t, allowFailure: true }); return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr.trim() }; };
const spawnP = (db, input) => new Promise((res) => { const p = spawn('docker', PS(db), { stdio: ['pipe', 'pipe', 'pipe'] }); let o = '', e = ''; p.stdout.on('data', (d) => (o += d)); p.stderr.on('data', (d) => (e += d)); p.on('close', (c) => res({ ok: c === 0, out: o.trim(), err: e.trim() })); p.stdin.end(input); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const file = (p) => readFileSync(new URL(p, root), 'utf8'); const pv = (o, k) => o.split('\n').filter((l) => l.startsWith(k + '|')).map((l) => l.slice(k.length + 1));
let started = false;
try {
  run(['run', '--detach', '--name', name, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-v', `${dirname(DUMP)}:/work:ro`, 'postgres:17-alpine']); started = true;
  for (let i = 0; i < 60; i++) { if (run(['exec', name, 'pg_isready', '-U', 'postgres'], { allowFailure: true }).status === 0) { await sleep(1500); break; } await sleep(500); }
  sql('postgres', `do $$ declare r text; begin foreach r in array array['anon','authenticated','service_role','authenticator','supabase_admin','supabase_auth_admin','supabase_storage_admin','dashboard_user','radarrisas_automation','radarrisas_verifier'] loop if not exists (select 1 from pg_roles where rolname=r) then execute format('create role %I nologin', r); end if; end loop; end $$; create schema if not exists extensions; create extension if not exists pgcrypto with schema extensions; create extension if not exists "uuid-ossp" with schema extensions;`);
  const rs = run(['exec', name, 'pg_restore', '-U', 'postgres', '-d', 'postgres', '--no-owner', `/work/${basename(DUMP)}`], { allowFailure: true });
  info.restoreStderr = rs.stderr.trim().split('\n').slice(0, 5);
  check('restauración del respaldo: solo el error benigno «schema public already exists»', /already exists/.test(rs.stderr) && rs.stderr.trim().split('\n').filter((l) => /error/.test(l) && !/already exists|errors ignored/.test(l)).length === 0, rs.stderr.slice(0, 400));
  const base = (q) => sql('postgres', q);
  const counts = base(`select (select count(*) from public.event_candidates)||'/'||(select count(*) from public.event_evidence_observations)||'/'||(select count(*) from public.event_candidate_identity_links)||'/'||(select count(*) from public.event_evidence_links)||'/'||(select count(*) from public.events)||'/'||(select count(*) from public.automatic_publishing_decisions)`);
  info.counts = counts;
  const pre = base(file('supabase/drafts/d5-identity-sync/e1/preflight.sql')); info.preflight = pre.split('\n');
  check('preflight sobre la restauración: 90 elegibles, 0 anomalías, 90 vínculos, 0 revocados, 0 con evidencias, sin sincronización, motor MANUAL|false|{}', pv(pre, 'scan').join() === 'eligible|90' && pv(pre, 'links_total')[0] === '90|revoked:0' && pv(pre, 'links_with_evidence')[0] === '0' && pv(pre, 'sync_absent')[0] === 'true' && pv(pre, 'engine')[0] === 'MANUAL|false|{}', pre.slice(0, 500));
  check('restauración: B.3 con ambos disparadores activos y md5 idénticos a staging (257ed138…/7a07c77b…)', pv(pre, 'b3_triggers')[0] === 'radarrisas_b3_guard_candidate_approval:O,radarrisas_b3_guard_event_insert:O' && pv(pre, 'b3_defs_md5')[0] === 'radarrisas_b3_guard_candidate_approval:257ed1382e63b535ee639eed13694ab6,radarrisas_b3_guard_event_insert:7a07c77b9272a84320c13d2d9b8230b5');
  check('restauración: decisiones 29, pendientes 316, aprobadas 37, rechazadas 3', pv(pre, 'decisions')[0] === '29' && pv(pre, 'candidates_by_status').join() === 'approved|37,pending|316,rejected|3');
  const ADM = base(`select user_id from public.admin_users limit 1`), AUT = base(`select user_id from private.radarrisas_automation_principals limit 1`), VER = base(`select user_id from private.radarrisas_verifier_principals limit 1`);
  const auto = (b) => `begin;\nset local role radarrisas_automation;\nselect set_config('request.jwt.claims','{"role":"radarrisas_automation","sub":"${AUT}"}',true);\n${b}\ncommit;`;
  const admin = (b) => `begin;\nset local role authenticated;\nselect set_config('request.jwt.claims','{"role":"authenticated","sub":"${ADM}"}',true);\n${b}\ncommit;`;
  sql('postgres', `create database tpl_base template postgres`);
  const snapSql = `select md5(concat_ws('|',(select string_agg(to_jsonb(c)::text,',' order by id) from public.event_candidates c),(select string_agg(to_jsonb(l)::text,',' order by id) from public.event_candidate_identity_links l),(select string_agg(to_jsonb(e)::text,',' order by observation_id,candidate_id) from public.event_evidence_links e),(select string_agg(to_jsonb(v)::text,',' order by id) from public.event_source_verifications v),(select count(*) from public.events)::text,(select count(*) from public.automatic_publishing_decisions)::text))`;
  // ---------- Copia A: migración D + E0.2, protecciones ----------
  sql('postgres', `create database copy_a template tpl_base`);
  const A = (t) => sql('copy_a', t); const At = (t) => tryS('copy_a', t);
  const mig = At(file((process.env.D5_VERSIONED ? 'supabase/migrations/202612200002_identity_sync_d5_e02.sql' : 'supabase/drafts/d5-identity-sync/migration.sql')));
  check('migración D + E0.2 sobre la copia restaurada: 90 sincronizadas, 0 anomalías', mig.ok && /"synced": 90/.test(mig.err) && /"anomalies": 0/.test(mig.err), mig.err);
  const pc = A(file('supabase/drafts/d5-identity-sync/e1/postcheck.sql')); const post = A(file('supabase/drafts/d5-identity-sync/e1/preflight.sql')); info.postcheck = pc.split('\n');
  check('postcheck: 90 = vínculo, 0 decididas con identidad nueva, 0 duplicadas, 0 EXECUTE, 6 funciones SECURITY DEFINER/search_path vacío, motor MANUAL|false|{}, revoked_but_identity_kept 0, revoked_links_with_active_sync 0, guardias 1|1', pv(pc, 'synced_equal_link')[0] === '90' && pv(pc, 'decided_with_new_identity')[0] === '0' && pv(pc, 'duplicate_identities')[0] === '0' && pv(pc, 'new_functions_exec_grants')[0] === '0' && pv(pc, 'new_functions_secdef_searchpath')[0] === '6' && pv(pc, 'engine')[0] === 'MANUAL|false|{}' && pv(pc, 'revoked_but_identity_kept')[0] === '0' && pv(pc, 'revoked_links_with_active_sync')[0] === '0' && pv(pc, 'revocation_guard')[0] === '1|1', pc.slice(0, 900));
  check('postcheck: campos no identitarios, vínculos y esquema/seguridad idénticos al preflight; 29 decisiones, 43 eventos; B.3 igual', pv(pc, 'fp_candidates_nonidentity')[0] === pv(pre, 'fp_candidates_nonidentity')[0] && pv(pc, 'fp_links')[0] === pv(pre, 'fp_links')[0] && pv(post, 'fp_schema_security')[0] === pv(pre, 'fp_schema_security')[0] && pv(pc, 'decisions')[0] === '29' && pv(pc, 'events')[0] === '43' && pv(pc, 'b3_defs_md5')[0] === pv(pre, 'b3_defs_md5')[0]);
  const decidedStatus = `select review_status||':'||n from (select review_status, count(*) n from public.event_candidates group by 1) q order by 1`;
  check('candidatas decididas y aprobadas sin cambio (37/316/3) tras la migración', A(decidedStatus).replace(/\n/g, ',') === 'approved:37,pending:316,rejected:3');
  const idCtx = (db) => JSON.parse(sql(db, `select json_object_agg(id, private.radarrisas_evaluation_context_v1(id, '2026-12-16T16:00:00Z'::timestamptz)->>'identity')::text from public.event_candidates where review_status='pending'`));
  const idBase = idCtx('tpl_base'), idA = idCtx('copy_a'); const chg = Object.keys(idBase).filter((k) => idBase[k] !== idA[k]);
  check('identidad: la migración no cambia la clasificación de ninguna de las 316 pendientes', chg.length === 0, chg.length);
  // resolutor con datos reales (última ejecución)
  const lastRun = A(`select run_id from public.event_evidence_observations order by observed_at desc limit 1`);
  const pairs = A(`select o.id||'|'||c.id from public.event_evidence_observations o join public.event_candidates c on c.review_status='pending' and o.source=c.ticket_provider and o.source_record_id=c.source_record_id and o.normalized_date=c.source_event_date and o.normalized_time=c.source_event_time where o.run_id='${lastRun}' and not exists (select 1 from public.event_evidence_links l where l.candidate_id=c.id) order by c.id limit 6`).split('\n').map((l) => l.split('|'));
  info.pairs = pairs.length; check('hay candidatas sincronizadas con observaciones reales asociables en la última ejecución', pairs.length >= 5, pairs.length);
  const [[oR, cR], [oC1, cC1], [oC2, cC2], [oD, cD], [oAlt, cAlt]] = pairs;
  const link = (c) => A(`select id from public.event_candidate_identity_links where candidate_id='${c}' and revoked_at is null`);
  const state = (c) => A(`select (c.source_record_id is not null)::text||'/'||coalesce((select (s.rolled_back_at is null)::text from public.event_candidate_identity_syncs s where s.candidate_id=c.id order by s.id desc limit 1),'nosync') from public.event_candidates c where c.id='${c}'`);
  const revoke = (c) => At(admin(`select public.radarrisas_admin_revoke_identity_link_v1('${link(c)}','prueba E1 copia')::text;`));
  // 1 sin evidencias
  const rv = revoke(cR);
  check('revocación sin evidencias (candidata real): permitida y la identidad se retira', rv.ok && /revoked/.test(rv.out) && state(cR) === 'false/false', rv.err);
  // 2 con observaciones asociadas (+ verificación si existe), 3 decidida
  const res = At(auto(`select public.radarrisas_resolve_source_observation_v1('${lastRun}','${oC1}')::text;`));
  check('asociación real posterior a la sincronización (resolutor R3b): inserted', /inserted/.test(res.out), res.out + res.err);
  const s0 = A(snapSql); const rb1 = revoke(cC1);
  check('revocación con observación asociada: BLOQUEADA (evidence_dependent), sin cambios', !rb1.ok && /REVOCACION_BLOQUEADA: evidence_dependent/.test(rb1.err) && A(snapSql) === s0, rb1.err);
  const vcount = A(`select count(*) from public.event_source_verifications`);
  A(`insert into public.event_source_verifications (observation_id, observation_hash, performance_key, source, requested_url, fetched_url, checked_at, expires_at, verifier_version, run_id, verifier_user_id, result, attributes, conflicts) select o.id, o.payload_hash, o.performance_key, o.source, o.source_url, o.source_url, now()-interval '1 minute', now()+interval '23 hours','e1',gen_random_uuid(),'${VER}','verified','{}'::jsonb,'[]'::jsonb from public.event_evidence_observations o where o.id='${oC1}'`);
  const rb2 = At(`\\set VERBOSITY default\n` + admin(`select public.radarrisas_admin_revoke_identity_link_v1('${link(cC1)}','prueba E1 copia')::text;`)); check('revocación con verificación: BLOQUEADA e informa verifications ≥ 1', !rb2.ok && /"verifications": [1-9]/.test(rb2.err), rb2.err);
  A(`delete from public.event_source_verifications where observation_id='${oC1}' and verifier_version='e1'`); check('la verificación sintética de prueba se retiró (solo en la copia)', A(`select count(*) from public.event_source_verifications`) === vcount);
  A(`update public.event_candidates set review_status='rejected' where id='${cD}'`);
  const rb3 = revoke(cD); check('revocación de candidata decidida: BLOQUEADA (candidate_decided)', !rb3.ok && /REVOCACION_BLOQUEADA: candidate_decided/.test(rb3.err), rb3.err);
  // 4 concurrencia con datos reales
  const t0 = Date.now(); const pA = spawnP('copy_a', auto(`select public.radarrisas_resolve_source_observation_v1('${lastRun}','${oC2}')::text; select pg_sleep(3);`)); await sleep(1200);
  const pB = spawnP('copy_a', admin(`select public.radarrisas_admin_revoke_identity_link_v1('${link(cC2)}','conc')::text;`)); const [ra, rbb] = await Promise.all([pA, pB]);
  check('concurrencia (asociación primero): asociación confirmada y revocación BLOQUEADA tras esperar', ra.ok && /inserted/.test(ra.out) && !rbb.ok && /evidence_dependent/.test(rbb.err) && Date.now() - t0 >= 2800, JSON.stringify([ra, rbb]).slice(0, 400));
  const t1 = Date.now(); const lAlt = link(cAlt); const pB2 = spawnP('copy_a', admin(`select public.radarrisas_admin_revoke_identity_link_v1('${lAlt}','conc')::text; select pg_sleep(3);`)); await sleep(1200);
  const pA2 = spawnP('copy_a', auto(`select public.radarrisas_resolve_source_observation_v1('${lastRun}','${oAlt}')::text;`)); const [rb2c, ra2] = await Promise.all([pB2, pA2]);
  check('concurrencia (revocación primero): revocación confirmada; la asociación posterior se resuelve sin crear evidencia sobre identidad retirada', rb2c.ok && /revoked/.test(rb2c.out) && A(`select count(*) from public.event_evidence_links where candidate_id='${cAlt}'`) === '0' && (!ra2.ok || /unmatched|review|existing/.test(ra2.out)) && Date.now() - t1 >= 2800, JSON.stringify([rb2c, ra2]).slice(0, 400));
  // 5 caminos alternativos
  const lC1 = link(cC1); const s1 = A(snapSql);
  const alts = [At(`begin; set local role authenticated; select set_config('request.jwt.claims','{"role":"authenticated","sub":"${ADM}"}',true); update public.event_candidate_identity_links set revoked_at=now(), revoked_by='${ADM}', revocation_reason='x' where id='${lC1}'; commit;`), At(`begin; set local role radarrisas_automation; update public.event_candidate_identity_links set revoked_at=now() where id='${lC1}'; commit;`), At(`begin; set local role radarrisas_verifier; select private.radarrisas_withdraw_identity_sync_v1('${lC1}','x'); commit;`), At(`begin; set local role anon; select public.radarrisas_admin_revoke_identity_link_v1('${lC1}','x'); commit;`), At(`delete from public.event_candidate_identity_links where id='${lC1}'`)];
  const ow = At(`update public.event_candidate_identity_links set revoked_at=now(), revoked_by='${ADM}', revocation_reason='x' where id='${lC1}'`);
  check('caminos alternativos (UPDATE directo por roles, retiro por verifier, RPC anónima, DELETE): todos rechazados y sin cambios', alts.every((x) => !x.ok) && A(snapSql) === s1);
  check('propietario con UPDATE directo: bloqueado por el disparador (mismo motivo)', !ow.ok && /evidence_dependent/.test(ow.err) && A(snapSql) === s1, ow.err);
  // 6 repetición idempotente
  const rep = At(admin(`select public.radarrisas_admin_revoke_identity_link_v1('${A(`select id from public.event_candidate_identity_links where candidate_id='${cR}'`)}','otra vez')::text;`));
  check('repetir una revocación ya realizada: already_revoked', rep.ok && /already_revoked/.test(rep.out), rep.out + rep.err);
  // 7 publicación y motor
  const pub = At(`begin; set local role radarrisas_verifier; select set_config('request.jwt.claims','{"role":"radarrisas_verifier","sub":"${VER}"}',true); select public.radarrisas_publish_verified_candidate_v1('${cC1}', gen_random_uuid())::text; commit;`);
  check('publicación automática con motor MANUAL/off: bloqueada (disabled), sin evento', pub.ok && /"status": "blocked"/.test(pub.out) && /"disabled"/.test(pub.out), pub.out + pub.err);
  const fin = A(`select (select count(*) from public.events)||'/'||(select count(*) from public.automatic_publishing_decisions where result='published')||'/'||(select count(*) from public.event_candidates where review_status='approved')||'/'||(select mode||'|'||enabled||'|'||authorized_sources::text from public.automatic_publishing_config)`);
  check('0 eventos nuevos (43), 0 decisiones publicadas nuevas (12; el intento de publicación de la prueba solo registró una decisión «blocked»), 37 aprobadas, motor MANUAL|false|{}', fin === '43/12/37/MANUAL|false|{}' && A(`select count(*) from public.automatic_publishing_decisions`) === '30', fin);
  const pcA = A(file('supabase/drafts/d5-identity-sync/e1/postcheck.sql'));
  check('postcheck tras las pruebas: 0 revocadas con identidad conservada, 0 vínculos revocados con sincronización activa', pv(pcA, 'revoked_but_identity_kept')[0] === '0' && pv(pcA, 'revoked_links_with_active_sync')[0] === '0');
  const rbk = At(file((process.env.D5_VERSIONED ? 'supabase/rollback/202612200002_identity_sync_d5_e02_rollback.sql' : 'supabase/drafts/d5-identity-sync/rollback.sql'))); const rbr = (rbk.err.match(/rollback: (\{.*\})/) || [])[1] ?? ''; info.rollbackA = rbr;
  check('reversión sobre la copia con evidencias reales: 0 asociaciones borradas, se conservan las candidatas con evidencias, sin disparadores nuevos', rbk.ok && /"kept_with_evidence": [1-9]/.test(rbr) && A(`select count(*) from pg_trigger where tgname in ('event_candidate_identity_links_sync_ins','event_candidate_identity_links_sync_rev','event_evidence_links_identity_guard')`) === '0');
  // ---------- Copia B: migración → reversión inmediata ----------
  sql('postgres', `create database copy_b template tpl_base`);
  const mb = tryS('copy_b', file((process.env.D5_VERSIONED ? 'supabase/migrations/202612200002_identity_sync_d5_e02.sql' : 'supabase/drafts/d5-identity-sync/migration.sql'))); const rb = tryS('copy_b', file((process.env.D5_VERSIONED ? 'supabase/rollback/202612200002_identity_sync_d5_e02_rollback.sql' : 'supabase/drafts/d5-identity-sync/rollback.sql'))); const rbbR = (rb.err.match(/rollback: (\{.*\})/) || [])[1] ?? '';
  const preB = sql('copy_b', file('supabase/drafts/d5-identity-sync/e1/preflight.sql'));
  check('reversión inmediata (sin evidencias nuevas): 90 retiradas y las huellas de identidad, no identitarios, vínculos y esquema vuelven EXACTAMENTE a las del respaldo', mb.ok && rb.ok && /"rolled_back": 90/.test(rbbR) && ['fp_identity_columns', 'fp_candidates_nonidentity', 'fp_links', 'fp_schema_security'].every((k) => pv(preB, k)[0] === pv(pre, k)[0]), rbbR);
} finally { if (started) run(['rm', '-f', name], { allowFailure: true }); }
const failed = results.filter((r) => !r.ok); writeFileSync('/private/tmp/claude-501/d5-e1-backup-results.json', JSON.stringify({ total: results.length, failed: failed.length, info, results }, null, 1));
console.log(JSON.stringify({ network: 'none', checks: results.length, failed: failed.length, failedLabels: failed.map((f) => f.label) }, null, 1)); console.log(JSON.stringify(info).slice(0, 2500)); process.exit(failed.length ? 1 : 0);
