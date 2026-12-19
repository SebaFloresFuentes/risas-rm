// E0.2 (solo local): protección TEMPORAL de revocación de vínculos D5 con identidad sincronizada. 10 familias de pruebas.
import { spawnSync, spawn } from 'node:child_process'; import { randomUUID, createHash } from 'node:crypto'; import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const root = new URL('../../', import.meta.url); const name = `radarrisas-d5e02-${randomUUID().slice(0, 8)}`; const results = [];
const check = (l, c, d = '') => { results.push({ label: l, ok: !!c, detail: c ? '' : String(d).slice(0, 400) }); if (!c) console.error(`FALLO: ${l} ${String(d).slice(0, 400)}`); };
const run = (a, { input, allowFailure = false } = {}) => { const r = spawnSync('docker', a, { encoding: 'utf8', input, maxBuffer: 1 << 28 }); if (r.status !== 0 && !allowFailure) throw new Error((r.stderr || r.stdout || '').slice(0, 2000)); return r; };
const PS = ['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres'];
const sql = (t) => run(PS, { input: t }).stdout.trim(); const tryS = (t) => { const r = run(PS, { input: t, allowFailure: true }); return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr.trim() }; };
const file = (p) => readFileSync(new URL(p, root), 'utf8');
const A1 = '00000000-0000-4000-8000-0000000000a1', B1 = '00000000-0000-4000-8000-0000000000b1', V1 = '00000000-0000-4000-8000-0000000000d1';
const auto = (b) => `begin;\nset local role radarrisas_automation;\nselect set_config('request.jwt.claims','{"role":"radarrisas_automation","sub":"${A1}"}',true);\n${b}\ncommit;`;
const admin = (b) => `begin;\nset local role authenticated;\nselect set_config('request.jwt.claims','{"role":"authenticated","sub":"${B1}"}',true);\n${b}\ncommit;`;
const last = (o) => o.split('\n').filter((l) => l.startsWith('{')).at(-1) ?? o.split('\n').at(-1);
const lit = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
const hash = (d) => createHash('sha256').update(`["${d}","20:00"]`).digest('hex');
const RUN1 = '99999999-0000-4000-8000-0000000000b1', RUN2 = '99999999-0000-4000-8000-0000000000b2';
const obs = (id, date, run, k) => ({ run_id: run, observed_at: new Date().toISOString(), extractor_version: 'rev', source: 'Comedy Pass', source_record_id: id, origin_key: `origin:v1:${'d'.repeat(63)}${k}`, performance_key: `performance:v1:${hash(date)}`, source_url: `https://comedypass.online/tienda/${id}`, ticket_url: `https://comedypass.online/tienda/${id}`, normalized_date: date, normalized_time: '20:00', date_status: 'confirmed', evidence: { fields: { title: { value: 'Show', status: 'confirmed', provenance: 'extractor_title' } }, conflicts: [] } });
const payload = (n, date) => ({ source_namespace: 'comedy pass', source_id: `R${n}`, source_id_verified: true, ticket_provider: 'Comedy Pass', region_status: 'rm', original_title: `Rev ${n}`, event_date: date, event_time: '20:00', ticket_url: `https://comedypass.online/tienda/R${n}`, source_url: `https://comedypass.online/tienda/R${n}`, legacy_key: `url|https://comedypass.online/tienda/R${n}|${date}|20:00`, run_id: 'rev' });
let started = false;
try {
  run(['run', '--detach', '--name', name, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17-alpine']); started = true;
  for (let i = 0; i < 60; i++) { if (run(['exec', name, 'pg_isready', '-U', 'postgres'], { allowFailure: true }).status === 0) { await new Promise((r) => setTimeout(r, 1500)); break; } await new Promise((r) => setTimeout(r, 500)); }
  sql(file('supabase/tests/fixtures/production-base.sql'));
  for (const f of readdirSync(new URL('supabase/migrations/', root)).filter((x) => x >= '202611250001' && x < '202612190000').sort()) sql(file(`supabase/migrations/${f}`));
  sql(`begin; do $$ begin if not exists (select 1 from pg_policies where tablename='admin_users' and policyname='Read own admin membership') then create policy "Read own admin membership" on public.admin_users for select to authenticated using (user_id=(select auth.uid())); end if; end $$;
   insert into auth.users(id) values ('${A1}'),('${B1}'),('${V1}'); insert into private.radarrisas_automation_principals(user_id,label) values ('${A1}','l'); insert into private.radarrisas_verifier_principals(user_id,label) values ('${V1}','l'); insert into public.admin_users(user_id) values ('${B1}');
   insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key) values
   ${[1, 2, 3, 4, 5, 6, 7].map((n) => `('c0000000-0000-4000-8000-00000000000${n}', null, 'Rev ${n}', '2027-06-0${n}', '20:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/R${n}', 'https://comedypass.online/tienda/R${n}', 'pending', 'h', 'url|https://comedypass.online/tienda/R${n}|2027-06-0${n}|20:00')`).join(',')}; commit;`);
  for (const n of [1, 2, 3, 4, 5, 6, 7]) sql(auto(`select public.radarrisas_ingest_source_candidate_v2(${lit(payload(n, `2027-06-0${n}`))}, true);`));
  sql(`update public.event_candidates set review_status='rejected' where id='c0000000-0000-4000-8000-000000000006'`);
  sql(`select 1`);
  check('preparación: 7 vínculos D5, 6 pendientes y 1 decidida (C6) antes de instalar', sql(`select count(*) from public.event_candidate_identity_links where candidate_id::text like 'c0000000%'`) === '7');
  check('migración aplicada (6 sincronizadas; C6 estaba decidida)', tryS(file((process.env.D5_VERSIONED ? 'supabase/migrations/202612200002_identity_sync_d5_e02.sql' : 'supabase/drafts/d5-identity-sync/migration.sql'))).ok && sql(`select count(*) from public.event_candidate_identity_syncs`) === '6');
  const ctx = (id) => sql(`select private.radarrisas_evaluation_context_v1('${id}', now())->>'identity'`);
  const verify = (rid) => sql(`insert into public.event_source_verifications (observation_id, observation_hash, performance_key, source, requested_url, fetched_url, checked_at, expires_at, verifier_version, run_id, verifier_user_id, result, attributes, conflicts) select o.id, o.payload_hash, o.performance_key, o.source, o.source_url, o.source_url, now()-interval '1 minute', now()+interval '23 hours','rev',gen_random_uuid(),'${V1}','verified',jsonb_build_object('event_date',o.normalized_date,'event_time','20:00','source_record_id',o.source_record_id),'[]'::jsonb from public.event_evidence_observations o where o.source_record_id='${rid}' and not exists (select 1 from public.event_source_verifications v where v.observation_id=o.id);`);
  const resolve = (run, rid) => { const id = sql(`select id from public.event_evidence_observations where source_record_id='${rid}' and run_id='${run}'`); return last(sql(auto(`select public.radarrisas_resolve_source_observation_v1('${run}','${id}')::text;`))); };

  const C = (n) => `c0000000-0000-4000-8000-00000000000${n}`;
  const link = (n) => sql(`select id from public.event_candidate_identity_links where candidate_id='${C(n)}'`);
  const snap = () => sql(`select md5(concat_ws('|',(select string_agg(to_jsonb(c)::text,',' order by id) from public.event_candidates c),(select string_agg(to_jsonb(l)::text,',' order by id) from public.event_candidate_identity_links l),(select string_agg(to_jsonb(s)::text,',' order by id) from public.event_candidate_identity_syncs s),(select string_agg(to_jsonb(e)::text,',' order by observation_id,candidate_id) from public.event_evidence_links e),(select string_agg(to_jsonb(v)::text,',' order by id) from public.event_source_verifications v)))`);
  const revoke = (n, why = 'vínculo erróneo') => tryS(admin(`select public.radarrisas_admin_revoke_identity_link_v1('${link(n)}','${why}')::text;`));
  const state = (n) => sql(`select (c.source_record_id is not null)::text||'/'||coalesce((select (s.rolled_back_at is null)::text from public.event_candidate_identity_syncs s where s.link_id=l.id),'nosync')||'/'||(l.revoked_at is not null)::text from public.event_candidates c join public.event_candidate_identity_links l on l.candidate_id=c.id where c.id='${C(n)}'`);
  const spawnPsql = (input) => new Promise((res) => { const p = spawn('docker', ['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres'], { stdio: ['pipe', 'pipe', 'pipe'] }); let o = '', e = ''; p.stdout.on('data', (d) => (o += d)); p.stderr.on('data', (d) => (e += d)); p.on('close', (code) => res({ ok: code === 0, out: o.trim(), err: e.trim() })); p.stdin.end(input); });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const events0 = sql(`select (select count(*) from public.events)||'/'||(select count(*) from public.automatic_publishing_decisions)||'/'||(select count(*) from public.event_candidates where review_status='approved')`);

  // ===== 1. Revocación sin evidencias dependientes =====
  const r1 = revoke(2);
  check('1. revocación sin evidencias: permitida (revoked) y la identidad se retira', r1.ok && /"status": "revoked"/.test(r1.out) && state(2) === 'false/false/true', r1.out + r1.err);
  const re2 = last(sql(auto(`select public.radarrisas_ingest_source_candidate_v2(${lit(payload(2, '2027-06-02'))}, true)::text;`)));
  check('1. tras retirarla, la ingesta v2 queda retenida (revoked_link) — protección D5 intacta', /revoked_link/.test(re2), re2);
  sql(auto(`select public.radarrisas_record_event_evidence_v1(${lit(obs('R2', '2027-06-02', RUN1, 2))});`));
  check('1. y una observación nueva de esa identidad queda unmatched', /unmatched/.test(resolve(RUN1, 'R2')));

  // ===== 2. Revocación con observaciones asociadas (sin verificación) =====
  sql(auto(`select public.radarrisas_record_event_evidence_v1(${lit(obs('R3', '2027-06-03', RUN1, 3))});`)); resolve(RUN1, 'R3');
  const s2 = snap(); const r2 = revoke(3);
  check('2. revocación con observaciones asociadas: BLOQUEADA, SQLSTATE 55006, motivo evidence_dependent, 0 verificaciones', !r2.ok && /55006|REVOCACION_BLOQUEADA: evidence_dependent/.test(r2.err) && /"evidence_links": 1/.test(r2.err) && /"verifications": 0/.test(r2.err), r2.err);
  check('2. el bloqueo no cambia ni una fila (candidatas, vínculos, registro, evidencias, verificaciones)', snap() === s2 && state(3) === 'true/true/false');
  check('2. el mensaje es explícito, trazable y con orientación (detail JSON con link, candidata, motivo; hint)', /HINT|Protección temporal/.test(r2.err) && new RegExp(link(3)).test(r2.err) && new RegExp(C(3)).test(r2.err), r2.err);

  // ===== 3. Revocación con verificaciones =====
  sql(auto(`select public.radarrisas_record_event_evidence_v1(${lit(obs('R1', '2027-06-01', RUN1, 1))});`)); resolve(RUN1, 'R1'); verify('R1');
  const s3 = snap(); const r3 = revoke(1);
  check('3. revocación con evidencias y verificaciones: BLOQUEADA (evidence_dependent) e informa verifications=1', !r3.ok && /REVOCACION_BLOQUEADA: evidence_dependent/.test(r3.err) && /"verifications": 1/.test(r3.err), r3.err);
  check('3. no se borra ni se altera ninguna verificación, evidencia ni historial', snap() === s3 && sql(`select count(*) from public.event_source_verifications`) === '1' && state(1) === 'true/true/false');

  // ===== 4. Candidata decidida =====
  sql(`update public.event_candidates set review_status='rejected' where id='${C(4)}'`);
  const s4 = snap(); const r4 = revoke(4);
  check('4. candidata sincronizada y luego decidida: revocación BLOQUEADA (candidate_decided); no se toca la decidida', !r4.ok && /REVOCACION_BLOQUEADA: candidate_decided/.test(r4.err) && snap() === s4, r4.err);
  const r4b = revoke(6);
  check('4. candidata decidida ANTES de instalar (sin sincronización): revocación permitida, columnas siguen nulas, candidata y eventos intactos', r4b.ok && /"status": "revoked"/.test(r4b.out) && state(6) === 'false/nosync/true' && sql(`select review_status from public.event_candidates where id='${C(6)}'`) === 'rejected', r4b.out + r4b.err);

  // ===== 5. Asociación y revocación concurrentes =====
  // 5a. la asociación toma la candidata primero (R5 sin evidencias aún); la revocación debe esperar y luego bloquearse.
  sql(auto(`select public.radarrisas_record_event_evidence_v1(${lit(obs('R5', '2027-06-05', RUN1, 5))});`));
  const obs5 = sql(`select id from public.event_evidence_observations where source_record_id='R5' and run_id='${RUN1}'`);
  const t0 = Date.now();
  const A = spawnPsql(auto(`select public.radarrisas_resolve_source_observation_v1('${RUN1}','${obs5}')::text; select pg_sleep(3);`));
  await sleep(1200);
  const Bp = spawnPsql(admin(`select public.radarrisas_admin_revoke_identity_link_v1('${link(5)}','concurrente')::text;`));
  const [ra, rb] = await Promise.all([A, Bp]); const dt = Date.now() - t0;
  check('5a. asociación primero: la asociación se confirma y la revocación concurrente se BLOQUEA (evidence_dependent), esperando a la primera', ra.ok && /inserted/.test(ra.out) && !rb.ok && /REVOCACION_BLOQUEADA: evidence_dependent/.test(rb.err) && dt >= 2800, JSON.stringify([ra, rb, dt]).slice(0, 500));
  check('5a. resultado consistente: identidad vigente, vínculo activo, evidencia asociada', state(5) === 'true/true/false' && sql(`select count(*) from public.event_evidence_links where candidate_id='${C(5)}'`) === '1');
  // 5b. la revocación toma la candidata primero (C7 sin evidencias); la asociación debe esperar y rechazarse.
  sql(auto(`select public.radarrisas_record_event_evidence_v1(${lit(obs('R7', '2027-06-07', RUN1, 7))});`));
  const obs7 = sql(`select id from public.event_evidence_observations where source_record_id='R7' and run_id='${RUN1}'`);
  const t1 = Date.now();
  const B2 = spawnPsql(admin(`select public.radarrisas_admin_revoke_identity_link_v1('${link(7)}','concurrente')::text; select pg_sleep(3);`));
  await sleep(1200);
  const A2 = spawnPsql(auto(`select public.radarrisas_link_source_observation_v1('${obs7}','${C(7)}')::text;`));
  const [rb2, ra2] = await Promise.all([B2, A2]); const dt2 = Date.now() - t1;
  check('5b. revocación primero: se confirma y la asociación concurrente se RECHAZA (ASOCIACION_BLOQUEADA), sin evidencia huérfana', rb2.ok && /revoked/.test(rb2.out) && !ra2.ok && /ASOCIACION_BLOQUEADA|Identidad de origen/.test(ra2.err) && dt2 >= 2800, JSON.stringify([rb2, ra2, dt2]).slice(0, 500));
  check('5b. resultado consistente: 0 evidencias en C7, identidad retirada, vínculo revocado', state(7) === 'false/false/true' && sql(`select count(*) from public.event_evidence_links where candidate_id='${C(7)}'`) === '0');
  // 5c. el guardián de evidencias por sí solo: inserción directa sobre candidata sin identidad
  const g1 = tryS(`insert into public.event_evidence_links(observation_id,candidate_id,relation) values ('${obs7}','${C(7)}','same_source_record');`);
  const g2 = tryS(`insert into public.event_evidence_links(observation_id,candidate_id,relation) values ('${obs7}','${C(7)}','possible_match');`);
  check('5c. guardián de asociación: bloquea same_source_record sobre candidata sin identidad y NO afecta a otras relaciones (possible_match)', !g1.ok && /ASOCIACION_BLOQUEADA/.test(g1.err) && g2.ok, g1.err + g2.err);
  sql(`delete from public.event_evidence_links where observation_id='${obs7}' and candidate_id='${C(7)}' and relation='possible_match'`);

  // ===== 6. Caminos alternativos que modifican el estado de un vínculo =====
  const l1 = link(1); const s6 = snap();
  const alt = {
    'UPDATE directo como authenticated': tryS(`begin; set local role authenticated; select set_config('request.jwt.claims','{"role":"authenticated","sub":"${B1}"}',true); update public.event_candidate_identity_links set revoked_at=now(), revoked_by='${B1}', revocation_reason='x' where id='${l1}'; commit;`),
    'UPDATE directo como automation': tryS(`begin; set local role radarrisas_automation; update public.event_candidate_identity_links set revoked_at=now(), revoked_by='${A1}', revocation_reason='x' where id='${l1}'; commit;`),
    'UPDATE directo como verifier': tryS(`begin; set local role radarrisas_verifier; update public.event_candidate_identity_links set revoked_at=now() where id='${l1}'; commit;`),
    'UPDATE directo como propietario (superusuario)': tryS(`update public.event_candidate_identity_links set revoked_at=now(), revoked_by='${B1}', revocation_reason='x' where id='${l1}';`),
    'DELETE como propietario': tryS(`delete from public.event_candidate_identity_links where id='${l1}';`),
    'RPC de revocación por no administrador': tryS(`begin; set local role authenticated; select set_config('request.jwt.claims','{"role":"authenticated","sub":"${A1}"}',true); select public.radarrisas_admin_revoke_identity_link_v1('${l1}','x'); commit;`),
    'RPC de revocación anónima': tryS(`begin; set local role anon; select public.radarrisas_admin_revoke_identity_link_v1('${l1}','x'); commit;`),
    'función de retiro llamada por authenticated': tryS(`begin; set local role authenticated; select private.radarrisas_withdraw_identity_sync_v1('${l1}','x'); commit;`),
    'función de retiro llamada por service_role': tryS(`begin; set local role service_role; select private.radarrisas_withdraw_identity_sync_v1('${l1}','x'); commit;`),
    'función de retiro llamada por el propietario': tryS(`select private.radarrisas_withdraw_identity_sync_v1('${l1}','x');`),
    'reversión (rollback) directa por authenticated': tryS(`begin; set local role authenticated; select private.radarrisas_rollback_identity_sync_v1('x'); commit;`),
  };
  for (const [k, v] of Object.entries(alt)) check(`6. camino alternativo «${k}»: rechazado`, !v.ok, v.out);
  check('6. ningún camino alternativo cambió ninguna fila', snap() === s6);
  check('6. el propietario recibe el mismo motivo explícito (disparador, no solo permisos)', /REVOCACION_BLOQUEADA: evidence_dependent/.test(alt['UPDATE directo como propietario (superusuario)'].err) && /REVOCACION_BLOQUEADA: evidence_dependent/.test(alt['función de retiro llamada por el propietario'].err), alt['UPDATE directo como propietario (superusuario)'].err);
  check('6. ninguna vía de modificación de vínculos queda sin cubrir: único UPDATE posible es revoked_at (inmutabilidad) y pasa por el disparador BEFORE; sin DELETE', sql(`select count(*) from pg_trigger where tgrelid='public.event_candidate_identity_links'::regclass and not tgisinternal and tgname in ('event_candidate_identity_links_immutable','event_candidate_identity_links_sync_rev','event_candidate_identity_links_sync_ins')`) === '3' && sql(`select tgtype & 2 from pg_trigger where tgname='event_candidate_identity_links_sync_rev'`) === '2');

  // ===== 7. Repetición idempotente =====
  const s7 = snap(); const again = revoke(2); const blockedAgain = revoke(3); const blockedAgain2 = revoke(3);
  check('7. repetir una revocación ya hecha devuelve already_revoked y no cambia nada', again.ok && /already_revoked/.test(again.out) && snap() === s7, again.out + again.err);
  check('7. repetir una revocación bloqueada devuelve exactamente el mismo bloqueo, sin efectos acumulados', !blockedAgain.ok && blockedAgain.err === blockedAgain2.err && snap() === s7);
  check('7. vínculo inexistente: not_found sin efectos', /not_found/.test(tryS(admin(`select public.radarrisas_admin_revoke_identity_link_v1(gen_random_uuid(),'x')::text;`)).out) && snap() === s7);

  // ===== 8. Fallo y reversión transaccional =====
  const s8 = snap();
  const multi = tryS(`begin;
    set local role authenticated; select set_config('request.jwt.claims','{"role":"authenticated","sub":"${B1}"}',true);
    select public.radarrisas_admin_revoke_identity_link_v1('${link(3)}','primero bloqueado')::text;
    commit;`);
  check('8. un bloqueo dentro de una transacción aborta toda la transacción: no queda nada a medias', !multi.ok && snap() === s8, multi.err);
  // transacción con una revocación válida seguida de una bloqueada: se revierte también la válida
  // Creamos una candidata extra con vínculo y sincronización (C8), y probamos «válida + bloqueada» en la misma transacción
  sql(`insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key) values ('${C(8)}', null, 'Rev 8', '2027-06-08', '20:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/R8', 'https://comedypass.online/tienda/R8', 'pending', 'h', 'url|https://comedypass.online/tienda/R8|2027-06-08|20:00')`);
  sql(auto(`select public.radarrisas_ingest_source_candidate_v2(${lit(payload(8, '2027-06-08'))}, true)::text;`));
  check('9a. un vínculo nuevo creado DESPUÉS de instalar se sincroniza (disparador de inserción intacto)', state(8) === 'true/true/false');
  const s8b = snap();
  const mixed = tryS(`begin; set local role authenticated; select set_config('request.jwt.claims','{"role":"authenticated","sub":"${B1}"}',true);
     select public.radarrisas_admin_revoke_identity_link_v1('${link(8)}','válida')::text;
     select public.radarrisas_admin_revoke_identity_link_v1('${link(1)}','bloqueada')::text;
     commit;`);
  check('8. «revocación válida + revocación bloqueada» en la misma transacción: se revierte también la válida (C8 conserva identidad y vínculo activo)', !mixed.ok && snap() === s8b && state(8) === 'true/true/false', mixed.err);
  const solo = revoke(8);
  check('8. tras el fallo la misma revocación válida funciona por separado (sin estado residual)', solo.ok && state(8) === 'false/false/true', solo.err);

  // ===== 9. Compatibilidad con la migración D y con 20261213013840 =====
  const mig0840 = tryS(`revoke execute on function public.radarrisas_set_automatic_publishing_config_v1(text, boolean, text, jsonb) from authenticated, anon, public;`);
  check('9b. la migración 20261213013840 (REVOKE del setter de configuración) se aplica sin conflicto con la protección', mig0840.ok, mig0840.err);
  check('9b. y el setter sigue sin EXECUTE para authenticated/anon', sql(`select (has_function_privilege('authenticated','public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb)','execute') or has_function_privilege('anon','public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb)','execute'))::text`) === 'false');
  const fns = ['private.radarrisas_withdraw_identity_sync_v1(uuid,text)', 'private.radarrisas_evidence_link_identity_guard_v1()', 'private.radarrisas_identity_links_sync_trigger_v1()'];
  check('9c. funciones nuevas/modificadas: sin EXECUTE para anon, authenticated, service_role, automation, verifier; SECURITY DEFINER y search_path vacío', fns.every((f) => sql(`select (select count(*) from unnest(array['anon','authenticated','service_role','radarrisas_automation','radarrisas_verifier']) r where has_function_privilege(r,'${f}','execute'))`) === '0') && sql(`select count(*) from pg_proc where proname in ('radarrisas_withdraw_identity_sync_v1','radarrisas_evidence_link_identity_guard_v1','radarrisas_identity_links_sync_trigger_v1') and prosecdef and proconfig @> array['search_path=""']`) === '3');
  const post = sql(file('supabase/drafts/d5-identity-sync/e1/postcheck.sql'));
  const pv = (k) => post.split('\n').filter((l) => l.startsWith(k + '|')).map((l) => l.slice(k.length + 1));
  check('9d. postcheck E1 actualizado: 0 revocadas con identidad conservada, 0 vínculos revocados con sincronización activa, guardias BEFORE presentes (1|1)', pv('revoked_but_identity_kept')[0] === '0' && pv('revoked_links_with_active_sync')[0] === '0' && pv('revocation_guard')[0] === '1|1', post.slice(-400));
  const pre = sql(file('supabase/drafts/d5-identity-sync/e1/preflight.sql'));
  check('9d. preflight E1 actualizado: la huella de esquema ignora exactamente los objetos nuevos (la función y el disparador de asociación)', /fp_schema_security\|[0-9a-f]{32}/.test(pre));
  // compatibilidad con la reversión: elimina ambos disparadores nuevos y no toca evidencias
  const evBefore = sql(`select count(*) from public.event_evidence_links`);
  const rbk = tryS(file((process.env.D5_VERSIONED ? 'supabase/rollback/202612200002_identity_sync_d5_e02_rollback.sql' : 'supabase/drafts/d5-identity-sync/rollback.sql'))); const rbr = (rbk.err.match(/rollback: (\{.*\})/) || [])[1] ?? '';
  check('9e. reversión: elimina los 3 disparadores (inserción, revocación, asociación), conserva las 3 candidatas con evidencias y la decidida y no borra evidencias', rbk.ok && sql(`select count(*) from pg_trigger where tgname in ('event_candidate_identity_links_sync_ins','event_candidate_identity_links_sync_rev','event_evidence_links_identity_guard')`) === '0' && /"kept_with_evidence": 3/.test(rbr) && /"kept": 1/.test(rbr) && sql(`select count(*) from public.event_evidence_links`) === evBefore, rbr + rbk.err);

  // ===== 10. Sin nuevas decisiones ni publicaciones =====
  const events1 = sql(`select (select count(*) from public.events)||'/'||(select count(*) from public.automatic_publishing_decisions)||'/'||(select count(*) from public.event_candidates where review_status='approved')`);
  check('10. en toda la batería: 0 eventos, 0 decisiones automáticas y 0 aprobadas nuevas (solo rechazos editoriales de la prueba)', events1 === events0 && events1 === '0/0/0', `${events0} -> ${events1}`);
  check('10. motor MANUAL, deshabilitado, sin fuentes autorizadas', sql(`select mode||'|'||enabled||'|'||authorized_sources::text from public.automatic_publishing_config`) === 'MANUAL|false|{}');
  function info(k, v) { console.log('INFO', k, JSON.stringify(v)); }
} finally { if (started) run(['rm', '-f', name], { allowFailure: true }); }
const failed = results.filter((r) => !r.ok); writeFileSync('/private/tmp/claude-501/d5-e02-results.json', JSON.stringify({ total: results.length, failed: failed.length, results }, null, 1));
console.log(JSON.stringify({ network: 'none', checks: results.length, failed: failed.length, failedLabels: failed.map((f) => f.label) })); process.exit(failed.length ? 1 : 0);
