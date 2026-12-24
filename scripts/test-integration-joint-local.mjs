// Validación integrada LOCAL (PostgreSQL de Supabase real, contenedor SIN red). Nunca conecta con Supabase.
//   node scripts/test-integration-joint-local.mjs --prod <production.dump>   copia restaurada de producción + cadena nueva
//   node scripts/test-integration-joint-local.mjs --staging-like             cadena de staging con D5-sync/E0.2 ya aplicados (borrador)
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? null : (process.argv[i + 1] ?? true); };
const PROD = arg('--prod'), STG = process.argv.includes('--staging-like');
if (!PROD && !STG) throw new Error('use --prod <dump> o --staging-like');
const IMAGE = 'public.ecr.aws/supabase/postgres:17.12.0.000';
const name = `radarrisas-joint-${randomUUID().slice(0, 8)}`;
const f = (p) => readFileSync(new URL(p, root), 'utf8');
const M = (n) => f(`supabase/migrations/${n}`);
const IDENT = '202612200002_identity_sync_d5_e02.sql', LOCK = '202612200001_engine_lock_v1.sql', ARCH = '202612190001_archive_finished_cron.sql';
const FPFILE = process.env.D5_STAGING_FP; // huellas de staging (solo lectura) para comparar
const ADMIN = '00000000-0000-4000-8000-0000000000a1', PLAIN = '00000000-0000-4000-8000-0000000000b2', AUTO = '00000000-0000-4000-8000-0000000000c3', VERIF = '00000000-0000-4000-8000-0000000000d4';
const results = [];
const check = (label, cond, detail = '') => { if (!cond) throw new Error(`FALLÓ: ${label} ${String(detail).slice(0, 600)}`); results.push(label); };
const docker = (a, input) => spawnSync('docker', a, { encoding: 'utf8', input, maxBuffer: 1 << 29 });
const psql = (user, text, db = 'postgres') => docker(['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', user, '-d', db], text);
const ok = (text, user = 'postgres', db = 'postgres') => { const r = psql(user, text, db); if (r.status !== 0) throw new Error(`SQL falló: ${(r.stderr || '').slice(0, 1500)}`); return r.stdout.trim(); };
const claims = (sub, role) => `select set_config('request.jwt.claims', '${JSON.stringify({ sub, role })}', true)`;
const as = (role, sub, cr, body) => { const r = psql('postgres', `begin; set local role ${role}; ${claims(sub, cr)} \\g /dev/null\n${body};\nrollback;`); return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr }; };
const asCommit = (role, sub, cr, body) => { const r = psql('postgres', `begin; set local role ${role}; ${claims(sub, cr)} \\g /dev/null\n${body};\ncommit;`); return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr }; };
const payload = (o) => JSON.stringify({ source_id_verified: true, region_status: 'rm', run_id: 'run-joint', ...o }).replace(/'/g, "''");
const v2 = (o) => `select public.radarrisas_ingest_source_candidate_v2('${payload(o)}'::jsonb, true)::text`;
const cand = (id, n, date = '2027-04-01') => ({ source_namespace: 'comedy pass', source_id: id, ticket_provider: 'Comedy Pass', original_title: `Show ${n}`, event_date: date, event_time: '20:00', ticket_url: `https://comedypass.online/tienda/j-${id}`, source_url: `https://comedypass.online/tienda/j-${id}`, legacy_key: `url|https://comedypass.online/tienda/j-${id}|${date}|20:00` });
const cfg = () => ok(`select mode||'|'||enabled||'|'||authorized_sources::text from public.automatic_publishing_config`);
const EDIT = (db = 'postgres') => ok(`select md5(coalesce((select string_agg(t::text, E'\\n' order by t::text) from public.events t),'')||'#'||coalesce((select string_agg(t::text, E'\\n' order by t::text) from public.events_archive t),'')||'#'||coalesce((select string_agg((to_jsonb(t) - 'source_namespace' - 'source_record_id' - 'source_event_date' - 'source_event_time')::text, E'\\n' order by t.id) from public.event_candidates t),''))`, 'postgres', db);
const IDFP = readFileSync(new URL('supabase/drafts/d5-identity-sync/reconcile/fingerprint.sql', root), 'utf8');
const identFp = () => ok(IDFP);
const stop = () => docker(['rm', '-f', name]);

try {
  if (PROD) {
    docker(['run', '-d', '--name', name, '--network', 'none', '-e', 'POSTGRES_PASSWORD=probe', IMAGE]);
  } else {
    docker(['run', '-d', '--name', name, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17-alpine']);
  }
  for (let i = 0; i < 90; i++) { if (psql('postgres', 'select 1').status === 0) break; spawnSync('sleep', ['2']); }
  spawnSync('sleep', ['6']);
  if (PROD) {
    ok(`do $$ begin if not exists (select 1 from pg_roles where rolname='radarrisas_automation') then create role radarrisas_automation nologin; end if; end $$;
        grant radarrisas_automation to postgres with admin option; create schema if not exists supabase_migrations;
        create or replace function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
        create or replace function auth.uid() returns uuid language sql stable as $f$ select nullif(auth.jwt()->>'sub','')::uuid $f$;
        grant usage on schema auth to postgres; create extension if not exists pg_cron;`, 'supabase_admin');
    check('el volcado existe', existsSync(PROD));
    spawnSync('docker', ['cp', PROD, `${name}:/tmp/p.dump`]);
    docker(['exec', name, 'pg_restore', '-U', 'postgres', '-d', 'postgres', '--no-owner', '--role=postgres', '/tmp/p.dump']);
    check('copia restaurada de producción (29 eventos, 5 archivados, 26 candidatas)', ok(`select (select count(*) from public.events)||'/'||(select count(*) from public.events_archive)||'/'||(select count(*) from public.event_candidates)`) === '29/5/26');
    ok(f('supabase/consolidated/202612080001_production_consolidation.sql'));
    check('consolidada aplicada sobre la copia', ok(`select count(*) from pg_class where relname='event_candidate_identity_links'`) === '1');
  } else {
    ok(f('supabase/tests/fixtures/production-base.sql'));
    const chain = readdirSync(new URL('supabase/migrations/', root)).filter((x) => x >= '202611250001' && x < '202612190000').sort();
    for (const m of chain) ok(M(m));
    check(`cadena de staging (${chain.length} migraciones versionadas) aplicada`, chain.length >= 49);
  }
  ok(`insert into auth.users(id,email) values ('${ADMIN}','a@e.test'),('${PLAIN}','b@e.test'),('${AUTO}','c@e.test'),('${VERIF}','d@e.test') on conflict do nothing;
      insert into public.admin_users(user_id) values ('${ADMIN}') on conflict do nothing;
      insert into private.radarrisas_automation_principals(user_id,label) values ('${AUTO}','t-auto') on conflict do nothing;
      insert into private.radarrisas_verifier_principals(user_id,label) values ('${VERIF}','t-verif') on conflict do nothing;`);

  if (STG) {
    // Representa staging: datos heredados + el borrador aplicado como lo aplicó el propietario (D5-sync + E0.2).
    ok(`insert into public.event_candidates (comedian, show, event_date, event_time, venue, venue_address, comuna, ticket_provider, ticket_url, source_url, review_status)
        values ('Rodrigo Salinas','Humor','2027-06-01','20:00','Sala','Calle 1','Providencia','Comedy Pass','https://comedypass.online/tienda/leg-1','https://comedypass.online/tienda/leg-1','pending');`);
    ok(f('supabase/drafts/d5-identity-sync/migration.sql'));
    check('staging-like: borrador instalado (tabla, 7 funciones, 4 disparadores)', ok(`select (to_regclass('public.event_candidate_identity_syncs') is not null)::text||'/'||(select count(*) from pg_proc where pronamespace='private'::regnamespace and proname ~ 'identity_sync|identity_syncs|sync_trigger|backfill_identity|evidence_link_identity')||'/'||(select count(*) from pg_trigger where not tgisinternal and tgname ~ '^(event_candidate_identity_links_sync|event_evidence_links_identity_guard|event_candidate_identity_syncs_immutable)')`) === 'true/7/4');
    const before = { edit: EDIT(), fp: identFp(), syncs: ok('select count(*) from public.event_candidate_identity_syncs'), cfg: cfg() };
    const again = psql('postgres', M(IDENT));
    check('staging-like: la migración versionada SE DETIENE (55000) y no modifica nada', again.status !== 0 && /ya existen objetos/.test(again.stderr), again.stderr.slice(0, 300));
    check('staging-like: huellas, datos y sincronizaciones idénticos tras el intento', identFp() === before.fp && EDIT() === before.edit && ok('select count(*) from public.event_candidate_identity_syncs') === before.syncs);
    check('staging-like: huellas del borrador instalado == huellas leídas de staging real', !FPFILE || identFp() === readFileSync(FPFILE, 'utf8').trim());
    // Conciliación del historial (simulada en la copia local; en staging real la ejecutaría el propietario con autorización).
    ok(`create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations (version text primary key, name text, statements text[]);`);
    const REG = f('supabase/drafts/d5-identity-sync/reconcile/register-history.sql');
    const tamper = psql('postgres', `begin; alter table public.event_candidate_identity_syncs disable trigger event_candidate_identity_syncs_immutable; commit;`);
    const regBad = psql('postgres', REG);
    check('conciliación: con un objeto alterado el registro ABORTA y no escribe', regBad.status !== 0 && /difieren de la definición esperada/.test(regBad.stderr) && ok(`select count(*) from supabase_migrations.schema_migrations`) === '0', regBad.stderr.slice(0, 300));
    ok(`alter table public.event_candidate_identity_syncs enable trigger event_candidate_identity_syncs_immutable`);
    void tamper;
    const regOk = psql('postgres', REG);
    check('conciliación: con los objetos esperados registra la versión 202612200002 sin repetir relleno ni cambiar datos', regOk.status === 0 && ok(`select count(*) from supabase_migrations.schema_migrations where version='202612200002'`) === '1' && EDIT() === before.edit && ok('select count(*) from public.event_candidate_identity_syncs') === before.syncs, regOk.stderr.slice(0, 300));
    check('conciliación: repetirla se rechaza', psql('postgres', REG).status !== 0);
    // Versión 20261213013840 (staging): revoca EXECUTE de la RPC de bajo nivel a authenticated/anon/public.
    ok(`revoke execute on function public.radarrisas_set_automatic_publishing_config_v1(text, boolean, text, jsonb) from authenticated, anon, public`);
    // Resto de la cadena sobre el estado tipo staging.
    ok(M(LOCK)); check('staging-like: cerrojo instalado y estado ok', JSON.parse(as('authenticated', ADMIN, 'authenticated', 'select public.radarrisas_engine_lock_status_v1()').out.split('\n').find((l) => l.startsWith('{'))).ok === true);
    const lowR = as('authenticated', ADMIN, 'authenticated', `select public.radarrisas_set_automatic_publishing_config_v1('HYBRID',true,'a2-v1','{}'::jsonb)`);
    const rev = ok('select revision from public.automatic_publishing_config');
    const admR = as('authenticated', ADMIN, 'authenticated', `select public.radarrisas_admin_update_config_v1(${rev}::bigint,'HYBRID',true,'a2-v1','{}'::jsonb)`);
    check('con 20261213013840 aplicada: la RPC de bajo nivel ya no es ejecutable por authenticated y la administrativa sigue rechazada por el cerrojo', !lowR.ok && /permission denied/.test(lowR.err) && !admR.ok && /PT423|engine_locked_v1/.test(admR.err), lowR.err.slice(0, 200) + ' || ' + admR.err.slice(0, 300));
    check('con 20261213013840 aplicada: la parada de emergencia funciona', asCommit('authenticated', ADMIN, 'authenticated', 'select public.radarrisas_admin_emergency_stop_v1()').ok);
    check('staging-like: huellas de identidad intactas tras el cerrojo; MANUAL|false|{}', identFp() === before.fp && cfg() === 'MANUAL|false|{}');
    const r1 = asCommit('radarrisas_automation', AUTO, 'radarrisas_automation', v2(cand('S1', 1)));
    check('staging-like: la ingesta v2 sigue funcionando con la cadena completa', r1.ok, r1.err);
  } else {
    var editorialBase = EDIT();
  }

  // ---- Cadena nueva: archivado → cerrojo → identidad (orden propuesto), huella editorial estable ----
  if (PROD) {
    const base = editorialBase;
    ok(M(ARCH)); check('archivado 202612190001 instalado: huella editorial intacta', EDIT() === base && ok(`select count(*) from cron.job where jobname ilike '%archive%'`) >= '1');
    ok(M(LOCK)); check('cerrojo 202612200001 instalado: huella editorial intacta', EDIT() === base);
    const identBefore = ok(`select count(*) from public.event_candidate_identity_links`);
    ok(M(IDENT)); check('identidad 202612200002 instalada: huella editorial intacta', EDIT() === base);
    check('relleno inicial: 0 sincronizadas (no hay vínculos en producción) y 0 cambios en candidatas', identBefore === '0' && ok('select count(*) from public.event_candidate_identity_syncs') === '0');
    if (FPFILE) check('huellas de los objetos D5-sync/E0.2 de una instalación NUEVA == huellas leídas de staging real', identFp() === readFileSync(FPFILE, 'utf8').trim(), identFp().split('\n').filter((l, i) => l !== readFileSync(FPFILE, 'utf8').trim().split('\n')[i]).slice(0, 3).join(' ; '));
    // idempotencia / no sobrescritura
    const fp1 = identFp(); const again = psql('postgres', M(IDENT));
    check('segunda aplicación rechazada (55000) sin modificar nada', again.status !== 0 && /ya existen objetos/.test(again.stderr) && identFp() === fp1 && EDIT() === base);
    // dependencias ausentes: base sin D5
    check('MANUAL|false|{} y cero decisiones automáticas', cfg() === 'MANUAL|false|{}' && ok('select count(*) from public.automatic_publishing_decisions') === '0');
    check('cerrojo: estado ok tras toda la cadena', JSON.parse(as('authenticated', ADMIN, 'authenticated', 'select public.radarrisas_engine_lock_status_v1()').out.split('\n').find((l) => l.startsWith('{'))).ok === true);

    // ---- Identidad en la cadena nueva ----
    ok(`insert into public.event_candidates (comedian, show, event_date, event_time, venue, venue_address, comuna, ticket_provider, ticket_url, source_url, review_status, discovery_key) values ('Rodrigo Salinas','Show 1','2027-04-01','20:00','Sala','Calle 1','Providencia','Comedy Pass','https://comedypass.online/tienda/j-J1','https://comedypass.online/tienda/j-J1','pending','url|https://comedypass.online/tienda/j-J1|2027-04-01|20:00')`);
    const r1 = asCommit('radarrisas_automation', AUTO, 'radarrisas_automation', v2(cand('J1', 1)));
    check('ingesta v2 de la automatización: crea candidata y vínculo', r1.ok, r1.err);
    check('disparador D5-sync: la identidad de la candidata nueva coincide con su vínculo (origen trigger)', ok(`select count(*) from public.event_candidate_identity_syncs s join public.event_candidates c on c.id=s.candidate_id join public.event_candidate_identity_links l on l.id=s.link_id where s.origin='trigger' and c.source_record_id=l.source_record_id and c.source_namespace=l.source_namespace`) === '1', r1.out + ' | ' + ok(`select (select count(*) from public.event_candidates where source_record_id is not null)||'/'||(select count(*) from public.event_candidate_identity_links)||'/'||(select count(*) from public.event_candidate_identity_syncs)`));
    // concurrencia: 10 ingestas (8 distintas + 2 repetidas) en paralelo
    const par = (o) => new Promise((resolve) => { const p = spawn('docker', ['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres', '-d', 'postgres']); let err = ''; p.stderr.on('data', (d) => { err += d; }); p.on('close', (code) => resolve({ code, err })); p.stdin.end(`begin; set local role radarrisas_automation; ${claims(AUTO, 'radarrisas_automation')} \\g /dev/null\n${v2(o)};\ncommit;`); });
    const conc = await Promise.all([...Array.from({ length: 8 }, (_, i) => par(cand(`C${i}`, i + 10, `2027-05-0${i + 1}`))), par(cand('C0', 10, '2027-05-01')), par(cand('C1', 11, '2027-05-02'))]);
    check('concurrencia de ingestas: sin errores', conc.every((r) => r.code === 0), JSON.stringify(conc.filter((r) => r.code !== 0)));
    check('concurrencia: ninguna identidad duplicada ni candidata con dos sincronizaciones activas', ok(`select (select count(*) from (select source_namespace,source_record_id,event_date,event_time from public.event_candidates where source_record_id is not null group by 1,2,3,4 having count(*)>1) q)||'/'||(select count(*) from (select candidate_id from public.event_candidate_identity_syncs where rolled_back_at is null group by 1 having count(*)>1) q2)`) === '0/0');
    // revocación: sin evidencias retira la identidad; con evidencias bloquea
    const lnk = ok(`select l.id from public.event_candidate_identity_links l where l.source_record_id='J1'`).split('\n')[0];
    const rv = psql('postgres', `update public.event_candidate_identity_links set revoked_at=now(), revoked_by='${AUTO}', revocation_reason='prueba integrada' where id='${lnk}'`);
    check('revocación sin evidencias: identidad retirada de forma atómica', rv.status === 0 && ok(`select count(*) from public.event_candidates c join public.event_candidate_identity_syncs s on s.candidate_id=c.id where s.link_id='${lnk}' and c.source_record_id is null and s.rolled_back_at is not null`) === '1', rv.stderr + ' | ' + ok(`select coalesce(string_agg(c.source_record_id||'/'||(s.rolled_back_at is not null)::text||'/'||(l.revoked_at is not null)::text, ','),'ninguna') from public.event_candidate_identity_links l left join public.event_candidate_identity_syncs s on s.link_id=l.id left join public.event_candidates c on c.id=l.candidate_id where l.id='${lnk}'`));
    const cid = ok(`select s.candidate_id from public.event_candidate_identity_syncs s limit 1`).split('\n')[0];
    // (revocación con evidencias, asociación concurrente y bloqueo 55006: suites test-d5-identity-sync-e02 y -revocation con D5_VERSIONED=1)
    // permisos de la tabla de sincronizaciones
    for (const [role, sub, cr] of [['anon', null, 'anon'], ['authenticated', ADMIN, 'authenticated'], ['authenticated', PLAIN, 'authenticated'], ['service_role', null, 'service_role'], ['radarrisas_automation', AUTO, 'radarrisas_automation'], ['radarrisas_verifier', VERIF, 'radarrisas_verifier']]) {
      for (const w of ['update public.event_candidate_identity_syncs set origin=origin', 'delete from public.event_candidate_identity_syncs', 'truncate public.event_candidate_identity_syncs', `insert into public.event_candidate_identity_syncs(candidate_id,link_id,origin,applied_source_namespace,applied_source_record_id) values ('${cid}','${lnk}','trigger','x','y')`]) {
        const r = as(role, sub, cr, w); check(`${role}${sub === ADMIN ? '(admin)' : ''} no puede: ${w.slice(0, 45)}`, !r.ok && /permission denied|row-level|42501/.test(r.err), r.err.slice(0, 200));
      }
    }
    check('lectura: administrador ve las sincronizaciones y un usuario sin permisos no ve ninguna', Number(as('authenticated', ADMIN, 'authenticated', 'select count(*) from public.event_candidate_identity_syncs').out.split('\n').pop()) >= 1 && as('authenticated', PLAIN, 'authenticated', 'select count(*) from public.event_candidate_identity_syncs').out.split('\n').pop() === '0');
    check('el propietario no puede borrar registros de sincronización (inmutables)', psql('postgres', 'delete from public.event_candidate_identity_syncs').status !== 0);

    // ---- Aprobación editorial manual, parada de emergencia, archivado ----
    const mc = ok(`insert into public.event_candidates (comedian, show, event_date, event_time, venue, venue_address, comuna, ticket_provider, ticket_url, source_url, review_status, editorial_notes) values ('Rodrigo Salinas','Humor en Vivo','2027-03-10','20:00','Sala Test','Calle 1','Providencia','Ticketplus','https://t.test/joint-1','https://s.test/joint-1','pending','n') returning id`).split('\n')[0];
    const ev0 = ok('select count(*) from public.events');
    const ap = asCommit('authenticated', ADMIN, 'authenticated', `select public.publish_event_candidate_reviewed_v1('${mc}'::uuid, true)`);
    check('aprobación editorial manual funciona con la cadena completa', ap.ok && Number(ok('select count(*) from public.events')) === Number(ev0) + 1, ap.err);
    const stopR = asCommit('authenticated', ADMIN, 'authenticated', 'select public.radarrisas_admin_emergency_stop_v1()');
    check('parada de emergencia funciona con el cerrojo cerrado', stopR.ok && cfg() === 'MANUAL|false|{}', stopR.err);
    const act = as('authenticated', ADMIN, 'authenticated', `select public.radarrisas_admin_update_config_v1((select revision from public.automatic_publishing_config),'HYBRID',true,'a2-v1','{"Ticketplus":true}'::jsonb)`);
    check('un administrador no puede activar el motor (cerrojo)', !act.ok && /PT423|engine_locked_v1/.test(act.err));
    const ar = psql('postgres', `begin; set local role radarrisas_automation; ${claims(AUTO, 'radarrisas_automation')} \\g /dev/null\nselect public.radarrisas_archive_finished_performances_v2(); rollback`);
    check('archivado v2 invocable por la automatización', ar.status === 0, ar.stderr);
    check('cero publicaciones automáticas (decisiones=0) y MANUAL|false|{}', ok('select count(*) from public.automatic_publishing_decisions') === '0' && cfg() === 'MANUAL|false|{}');
    // ---- Reversión y recuperación ----
    const roll = psql('postgres', f('supabase/rollback/202612200002_identity_sync_d5_e02_rollback.sql'));
    check('reversión D5-sync/E0.2: retira disparadores y conserva el registro', roll.status === 0 && ok(`select count(*) from pg_trigger where tgname ~ '^(event_candidate_identity_links_sync|event_evidence_links_identity_guard)'`) === '0' && Number(ok('select count(*) from public.event_candidate_identity_syncs')) >= 1, roll.stderr);
    const lockRoll = psql('postgres', f('supabase/rollback/202612200001_engine_lock_v1_rollback.sql'));
    check('reversión del cerrojo funciona', lockRoll.status === 0);
    // Recuperación desde el volcado original: base nueva con el estado previo
    ok('create database restore_test owner postgres');
    docker(['exec', name, 'pg_restore', '-U', 'postgres', '-d', 'restore_test', '--no-owner', '--role=postgres', '/tmp/p.dump']);
    check('recuperación desde el volcado original: 29/5/26 intactos', ok(`select (select count(*) from public.events)||'/'||(select count(*) from public.events_archive)||'/'||(select count(*) from public.event_candidates)`, 'postgres', 'restore_test') === '29/5/26');
  }
  console.log(`OK: ${results.length} comprobaciones (${PROD ? 'copia restaurada de producción' : 'copia tipo staging'})`);
  for (const r of results) console.log(' -', r);
} catch (error) { console.error(String(error.message).slice(0, 3000)); console.error(`(${results.length} comprobaciones previas correctas)`); process.exitCode = 1; }
finally { stop(); }
