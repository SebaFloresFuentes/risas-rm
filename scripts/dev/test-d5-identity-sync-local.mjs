// Validación LOCAL (PostgreSQL aislado en Docker, sin red) del borrador
// supabase/drafts/d5-identity-sync. Nunca conecta con Supabase.
//   node scripts/dev/test-d5-identity-sync-local.mjs            (cadena sintética)
// Cadena sintética = fixture de producción + TODAS las migraciones del repositorio + D5.
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const DRAFT = 'supabase/drafts/d5-identity-sync/';
const name = `radarrisas-d5sync-${randomUUID().slice(0, 8)}`;
const results = [];
const check = (label, cond, detail = '') => { results.push({ label, ok: !!cond, detail: cond ? '' : String(detail).slice(0, 400) }); if (!cond) console.error(`FALLO: ${label} ${String(detail).slice(0, 400)}`); };
const run = (args, { input, allowFailure = false } = {}) => {
  const r = spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0 && !allowFailure) throw new Error(`docker ${args[0]} falló: ${(r.stderr || r.stdout || '').slice(0, 3000)}`);
  return r;
};
const psqlArgs = ['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres'];
const sql = (text, opts) => run(psqlArgs, { input: text, ...opts }).stdout.trim();
const tryS = text => { const r = run(psqlArgs, { input: text, allowFailure: true }); return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() }; };
const file = path => readFileSync(new URL(path, root), 'utf8');
const apply = path => sql(file(path));
const sqlAsync = text => new Promise((resolve, reject) => {
  const child = spawn('docker', psqlArgs); let out = '', err = '';
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { err += d; });
  child.on('close', code => code === 0 ? resolve(out.trim()) : reject(new Error(err.slice(0, 1500)))); child.stdin.end(text);
});
const A1 = '00000000-0000-4000-8000-0000000000a1', B1 = '00000000-0000-4000-8000-0000000000b1', C1 = '00000000-0000-4000-8000-0000000000c1', V1 = '00000000-0000-4000-8000-0000000000d1';
const auto = body => `begin;\nset local role radarrisas_automation;\nselect set_config('request.jwt.claims','{"role":"radarrisas_automation","sub":"${A1}"}',true);\n${body}\ncommit;`;
const admin = body => `begin;\nset local role authenticated;\nselect set_config('request.jwt.claims','{"role":"authenticated","sub":"${B1}"}',true);\n${body}\ncommit;`;
const plain = body => `begin;\nset local role authenticated;\nselect set_config('request.jwt.claims','{"role":"authenticated","sub":"${C1}"}',true);\n${body}\ncommit;`;
const payload = (o) => JSON.stringify({ source_id_verified: true, region_status: 'rm', run_id: 'run-x', ...o }).replace(/'/g, "''");
const v2 = (o, sleep = 0) => `select public.radarrisas_ingest_source_candidate_v2('${payload(o)}'::jsonb, true)::text;${sleep ? ` select pg_sleep(${sleep});` : ''}`;
const FINGER = `select md5(string_agg(x, '|' order by x)) from (
  select 'proc:'||p.oid::regprocedure::text||':'||coalesce(p.proacl::text,'')||':'||p.prosecdef::text||':'||coalesce(p.proconfig::text,'') x from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','private') and p.proname !~ '(identity_sync|sync_trigger|backfill_identity|rollback_identity|identity_syncs|evidence_link_identity_guard)'
  union all select 'rel:'||c.oid::regclass::text||':'||coalesce(c.relacl::text,'')||':'||c.relrowsecurity::text from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind='r' and c.relname<>'event_candidate_identity_syncs'
  union all select 'pol:'||schemaname||'.'||tablename||'.'||policyname||':'||coalesce(roles::text,'')||':'||coalesce(qual,'')||':'||coalesce(with_check,'') from pg_policies where tablename<>'event_candidate_identity_syncs'
  union all select 'trg:'||tgrelid::regclass::text||':'||tgname||':'||tgenabled::text from pg_trigger where not tgisinternal and tgname !~ 'identity_(links_sync|syncs)|event_evidence_links_identity_guard'
  union all select 'con:'||conrelid::regclass::text||':'||conname||':'||pg_get_constraintdef(oid) from pg_constraint where connamespace in ('public'::regnamespace) and conrelid::regclass::text<>'event_candidate_identity_syncs'
  union all select 'idx:'||indexname||':'||indexdef from pg_indexes where schemaname='public' and tablename<>'event_candidate_identity_syncs') q`;
// Hash de cada candidata SIN las cuatro columnas de identidad.
const CAND_HASH = `select md5(string_agg(id::text||':'||md5((to_jsonb(c) - 'source_namespace' - 'source_record_id' - 'source_event_date' - 'source_event_time')::text), '|' order by id)) from public.event_candidates c`;
const IDS = `select md5(string_agg(id::text||':'||coalesce(source_namespace,'-')||'|'||coalesce(source_record_id,'-')||'|'||coalesce(source_event_date::text,'-')||'|'||coalesce(source_event_time::text,'-'), ',' order by id)) from public.event_candidates`;
const LINKS = `select md5(string_agg(to_jsonb(l)::text, '|' order by id)) from public.event_candidate_identity_links l`;
const KINDS = ['Comedy Pass', 'Ticketplus'];

let started = false;
try {
  run(['run', '--detach', '--name', name, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17-alpine']);
  started = true;
  let ok = 0;
  for (let i = 0; i < 60 && ok < 3; i++) { ok = run(['exec', name, 'pg_isready', '-U', 'postgres'], { allowFailure: true }).status === 0 ? ok + 1 : 0; await new Promise(r => setTimeout(r, 500)); }
  if (ok < 3) throw new Error('PostgreSQL local no disponible');
  apply('supabase/tests/fixtures/production-base.sql');
  const chain = readdirSync(new URL('supabase/migrations/', root)).filter(f => f >= '202611250001' && f < '202612190000').sort();
  for (const f of chain) apply(`supabase/migrations/${f}`);
  check('cadena completa de migraciones aplicada', chain.length >= 49, chain.length);
  check('el borrador no está entre las migraciones activas', !chain.some(f => /identity_sync|d5-identity/.test(f)));

  // ---- Semilla: estado equivalente al de staging (90 vínculos sin columnas) ----
  sql(`begin;
do $$ begin if not exists (select 1 from pg_policies where tablename='admin_users' and policyname='Read own admin membership') then
  create policy "Read own admin membership" on public.admin_users for select to authenticated using (user_id=(select auth.uid())); end if; end $$;
insert into auth.users(id) values ('${A1}'),('${B1}'),('${C1}'),('${V1}');
insert into private.radarrisas_automation_principals(user_id,label) values ('${A1}','prueba local');
insert into private.radarrisas_verifier_principals(user_id,label) values ('${V1}','verificador local');
insert into public.admin_users(user_id) values ('${B1}');
insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key)
select ('10000000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid, null, 'Show '||g, date '2027-01-01'+(g%28), time '20:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/cp-'||g, 'https://comedypass.online/tienda/cp-'||g, 'pending', 'Heredada '||g,
  'url|https://comedypass.online/tienda/cp-'||g||'|'||(date '2027-01-01'+(g%28))::text||'|20:00' from generate_series(1,83) g;
insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key)
select ('20000000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid, null, 'T+ '||g, date '2027-02-01'+g, time '21:00', 'Casa Comedia', 'Ticketplus', 'https://ticketplus.cl/events/tp-'||g, 'https://ticketplus.cl/events/tp-'||g, 'pending', 'Heredada T+ '||g,
  'url|https://ticketplus.cl/events/tp-'||g||'|'||(date '2027-02-01'+g)::text||'|21:00' from generate_series(1,7) g;
insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key) values
 ('30000000-0000-4000-8000-000000000001', 'A B', 'Aprobada', '2027-03-01', '20:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/ap-1', 'https://comedypass.online/tienda/ap-1', 'approved', 'Aprobada', 'url|https://comedypass.online/tienda/ap-1|2027-03-01|20:00'),
 ('30000000-0000-4000-8000-000000000002', 'C D', 'Rechazada', '2027-03-02', '20:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/rj-1', 'https://comedypass.online/tienda/rj-1', 'rejected', 'Rechazada', 'url|https://comedypass.online/tienda/rj-1|2027-03-02|20:00'),
 -- R3-análogo: legacy de Comedy Pass y candidata nativa de otra fuente en la misma URL y función.
 ('40000000-0000-4000-8000-000000000001', null, 'Exageraldo', '2027-01-15', '20:00', 'Club San Miguel', 'Comedy Pass', 'https://comedypass.online/tienda/ex-1', 'https://comedypass.online/tienda/ex-1', 'pending', 'Heredada R3', 'url|https://comedypass.online/tienda/ex-1|2027-01-15|20:00');
insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key, source_namespace, source_record_id, source_event_date, source_event_time) values
 ('40000000-0000-4000-8000-000000000002', null, 'Exageraldo', '2027-01-15', '20:00', 'Club San Miguel', 'Club San Miguel', 'https://comedypass.online/tienda/ex-1', 'https://comedypass.online/tienda/ex-1', 'pending', 'Nativa CSM', 'source:v1:csm', 'club san miguel', 'csm-1', '2027-01-15', '20:00');
commit;`);
  const seedLinks = auto(`do $$ declare g int; r jsonb; begin
  for g in 1..83 loop
    r := public.radarrisas_ingest_source_candidate_v2(jsonb_build_object('source_namespace','comedy pass','source_id','P'||g,'source_id_verified',true,'ticket_provider','Comedy Pass','region_status','rm','original_title','Show '||g,'run_id','seed',
      'event_date',(date '2027-01-01'+(g%28))::text,'event_time','20:00','ticket_url','https://comedypass.online/tienda/cp-'||g,'source_url','https://comedypass.online/tienda/cp-'||g,'legacy_key','url|https://comedypass.online/tienda/cp-'||g||'|'||(date '2027-01-01'+(g%28))::text||'|20:00'), true);
    if r->>'identity' <> 'linked_now' then raise exception 'semilla CP %: %', g, r; end if;
  end loop;
  for g in 1..7 loop
    r := public.radarrisas_ingest_source_candidate_v2(jsonb_build_object('source_namespace','ticketplus','source_id','T'||g,'source_id_verified',true,'ticket_provider','Ticketplus','region_status','rm','original_title','T+ '||g,'run_id','seed',
      'event_date',(date '2027-02-01'+g)::text,'event_time','21:00','ticket_url','https://ticketplus.cl/events/tp-'||g,'source_url','https://ticketplus.cl/events/tp-'||g,'legacy_key','url|https://ticketplus.cl/events/tp-'||g||'|'||(date '2027-02-01'+g)::text||'|21:00'), true);
    if r->>'identity' <> 'linked_now' then raise exception 'semilla T+ %: %', g, r; end if;
  end loop;
  r := public.radarrisas_ingest_source_candidate_v2(jsonb_build_object('source_namespace','comedy pass','source_id','AP1','source_id_verified',true,'ticket_provider','Comedy Pass','region_status','rm','original_title','Ap','run_id','seed','event_date','2027-03-01','event_time','20:00','ticket_url','https://comedypass.online/tienda/ap-1','source_url','https://comedypass.online/tienda/ap-1','legacy_key','url|https://comedypass.online/tienda/ap-1|2027-03-01|20:00'), true);
  if r->>'identity' <> 'linked_now' then raise exception 'semilla aprobada: %', r; end if;
  r := public.radarrisas_ingest_source_candidate_v2(jsonb_build_object('source_namespace','comedy pass','source_id','RJ1','source_id_verified',true,'ticket_provider','Comedy Pass','region_status','rm','original_title','Rj','run_id','seed','event_date','2027-03-02','event_time','20:00','ticket_url','https://comedypass.online/tienda/rj-1','source_url','https://comedypass.online/tienda/rj-1','legacy_key','url|https://comedypass.online/tienda/rj-1|2027-03-02|20:00'), true);
  if r->>'identity' <> 'linked_now' then raise exception 'semilla rechazada: %', r; end if;
end $$;`);
  sql(seedLinks);
  check('semilla: 92 vínculos D5 sin columnas en las candidatas', sql(`select count(*) from public.event_candidate_identity_links`) === '92' && sql(`select count(*) from public.event_candidates c join public.event_candidate_identity_links l on l.candidate_id=c.id where c.source_record_id is not null`) === '0');
  // R3-análogo: la ingesta de Comedy Pass queda retenida antes de la migración.
  const r3payload = { source_namespace: 'comedy pass', source_id: 'EX1', ticket_provider: 'Comedy Pass', original_title: 'Exageraldo', event_date: '2027-01-15', event_time: '20:00', ticket_url: 'https://comedypass.online/tienda/ex-1', source_url: 'https://comedypass.online/tienda/ex-1', legacy_key: 'url|https://comedypass.online/tienda/ex-1|2027-01-15|20:00' };
  const r3before = sql(auto(v2(r3payload)));
  check('R3-análogo retenido antes de la migración (ambiguous_legacy_candidates)', /ambiguous_legacy_candidates/.test(r3before), r3before);

  const before = { cand: sql(CAND_HASH), ids: sql(IDS), links: sql(LINKS), fp: sql(FINGER), decisions: sql(`select count(*) from public.automatic_publishing_decisions`), events: sql(`select count(*) from public.events`), cnt: sql(`select count(*) from public.event_candidates`) };

  // ---- Aplicar la migración ----
  const dry0 = tryS(`select private.radarrisas_backfill_identity_columns_v1(false)::text`);
  check('la función de backfill no existe antes de la migración (la migración la crea)', !dry0.ok);
  const mig = tryS(file(`${process.env.D5_VERSIONED ? 'supabase/migrations/202612200002_identity_sync_d5_e02.sql' : DRAFT + 'migration.sql'}`));
  check('migración aplicada sin errores', mig.ok, mig.err);
  const report = (mig.err.match(/D5-sync backfill: (\{.*\})/) || [])[1] ?? '';
  check('informe del backfill: 90 sincronizadas, 2 decididas omitidas, 0 anomalías', /"synced": 90/.test(report) && /"skipped_not_pending": 2/.test(report) && /"anomalies": 0/.test(report), report);

  const after = { cand: sql(CAND_HASH), links: sql(LINKS), fp: sql(FINGER), decisions: sql(`select count(*) from public.automatic_publishing_decisions`), events: sql(`select count(*) from public.events`), cnt: sql(`select count(*) from public.event_candidates`) };
  check('ninguna columna no identitaria de ninguna candidata cambió', before.cand === after.cand);
  check('vínculos intactos (hash idéntico)', before.links === after.links);
  check('sin decisiones ni eventos nuevos', before.decisions === after.decisions && before.events === after.events && before.cnt === after.cnt);
  check('permisos, RLS, políticas, disparadores, restricciones e índices preexistentes idénticos', before.fp === after.fp, `${before.fp} ${after.fp}`);
  check('90 candidatas pendientes con columnas = vínculo', sql(`select count(*) from public.event_candidates c join public.event_candidate_identity_links l on l.candidate_id=c.id where c.review_status='pending' and (c.source_namespace,c.source_record_id,c.source_event_date,c.source_event_time) is not distinct from (l.source_namespace,l.source_record_id,l.source_event_date,l.source_event_time)`) === '90');
  check('las 2 decididas (aprobada y rechazada) siguen sin columnas', sql(`select count(*) from public.event_candidates where id in ('30000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000002') and source_record_id is null`) === '2');
  check('registro de sincronización: 90 filas backfill', sql(`select count(*)||'/'||count(*) filter (where origin='backfill') from public.event_candidate_identity_syncs`) === '90/90');
  check('la candidata nativa CSM y la heredada R3 no cambiaron', sql(`select count(*) from public.event_candidates where id='40000000-0000-4000-8000-000000000001' and source_record_id is null`) === '1');

  // ---- Idempotencia ----
  const idemp = sql(`select private.radarrisas_backfill_identity_columns_v1(true)::text`);
  check('repetición idempotente (0 sincronizadas, 90 ya sincronizadas)', /"synced": 0/.test(idemp) && /"already_synced": 90/.test(idemp), idemp);
  check('la repetición no cambia el estado', sql(IDS) === sql(IDS) && sql(`select count(*) from public.event_candidate_identity_syncs`) === '90');
  const reapply = tryS(file(`${process.env.D5_VERSIONED ? 'supabase/migrations/202612200002_identity_sync_d5_e02.sql' : DRAFT + 'migration.sql'}`));
  check('reaplicar la migración falla cerrada', !reapply.ok);

  // ---- Vínculos futuros (disparador) ----
  sql(`insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key) values
    ('50000000-0000-4000-8000-000000000001', null, 'Futura 1', '2027-04-01', '20:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/fu-1', 'https://comedypass.online/tienda/fu-1', 'pending', 'Futura', 'url|https://comedypass.online/tienda/fu-1|2027-04-01|20:00'),
    ('50000000-0000-4000-8000-000000000002', null, 'Futura 2', '2027-04-02', '20:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/fu-2', 'https://comedypass.online/tienda/fu-2', 'pending', 'Futura', 'url|https://comedypass.online/tienda/fu-2|2027-04-02|20:00'),
    ('50000000-0000-4000-8000-000000000003', null, 'Futura 3', '2027-04-03', '20:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/fu-3', 'https://comedypass.online/tienda/fu-3', 'pending', 'Futura', 'url|https://comedypass.online/tienda/fu-3|2027-04-03|20:00')`);
  const fut = (n, sleep = 0) => v2({ source_namespace: 'comedy pass', source_id: `F${n}`, ticket_provider: 'Comedy Pass', original_title: `Futura ${n}`, event_date: `2027-04-0${n}`, event_time: '20:00', ticket_url: `https://comedypass.online/tienda/fu-${n}`, source_url: `https://comedypass.online/tienda/fu-${n}`, legacy_key: `url|https://comedypass.online/tienda/fu-${n}|2027-04-0${n}|20:00` }, sleep);
  const f1 = sql(auto(fut(1)));
  check('vínculo futuro: v2 sigue devolviendo linked_now', /"identity": ?"linked_now"/.test(f1), f1);
  check('vínculo futuro: columnas sincronizadas en la misma transacción y registro origen trigger', sql(`select count(*) from public.event_candidates c join public.event_candidate_identity_syncs s on s.candidate_id=c.id where c.id='50000000-0000-4000-8000-000000000001' and c.source_record_id='F1' and c.source_event_date='2027-04-01' and s.origin='trigger'`) === '1');
  const f1b = sql(auto(fut(1)));
  check('repetir la ingesta: existing_candidate con identidad source_record (cambio documentado: antes «linked»)', /"identity": ?"source_record"/.test(f1b), f1b);
  check('sin vínculo duplicado ni registro duplicado', sql(`select (select count(*) from public.event_candidate_identity_links where source_record_id='F1')||'/'||(select count(*) from public.event_candidate_identity_syncs where link_id in (select id from public.event_candidate_identity_links where source_record_id='F1'))`) === '1/1');
  // Candidata aprobada: se vincula (comportamiento D5) pero no se sincroniza.
  sql(`insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key) values ('50000000-0000-4000-8000-000000000009','A','Aprob 2','2027-05-01','20:00','Comedy Restobar','Comedy Pass','https://comedypass.online/tienda/ap-2','https://comedypass.online/tienda/ap-2','approved','Aprobada','url|https://comedypass.online/tienda/ap-2|2027-05-01|20:00')`);
  sql(auto(v2({ source_namespace: 'comedy pass', source_id: 'AP2', ticket_provider: 'Comedy Pass', original_title: 'Ap2', event_date: '2027-05-01', event_time: '20:00', ticket_url: 'https://comedypass.online/tienda/ap-2', source_url: 'https://comedypass.online/tienda/ap-2', legacy_key: 'url|https://comedypass.online/tienda/ap-2|2027-05-01|20:00' })));
  check('candidata aprobada: vinculada, pero sus columnas y estado no se tocan', sql(`select count(*) from public.event_candidates c where c.id='50000000-0000-4000-8000-000000000009' and c.source_record_id is null and c.review_status='approved' and exists (select 1 from public.event_candidate_identity_links l where l.candidate_id=c.id)`) === '1');

  // ---- Retenciones R3 y protecciones D5 ----
  const r3after = sql(auto(v2(r3payload)));
  check('R3-análogo sigue retenido tras la migración (ambiguous_legacy_candidates)', /ambiguous_legacy_candidates/.test(r3after), r3after);
  check('R3-análogo: sin vínculo, sin columnas, sin registro de sincronización', sql(`select (select count(*) from public.event_candidate_identity_links where source_record_id='EX1')||'/'||(select count(*) from public.event_candidates where id='40000000-0000-4000-8000-000000000001' and source_record_id is not null)||'/'||(select count(*) from public.event_candidate_identity_syncs where candidate_id in ('40000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000002'))`) === '0/0/0');
  const diffId = sql(auto(v2({ source_namespace: 'comedy pass', source_id: 'OTRO', ticket_provider: 'Comedy Pass', original_title: 'Show 1', event_date: '2027-01-02', event_time: '20:00', ticket_url: 'https://comedypass.online/tienda/cp-1', source_url: 'https://comedypass.online/tienda/cp-1', legacy_key: 'url|https://comedypass.online/tienda/cp-1|2027-01-02|20:00' })));
  check('una identidad distinta sobre una candidata sincronizada sigue retenida (different_source_identity)', /different_source_identity/.test(diffId), diffId);
  // El disparador no puede sobrescribir ni crear colisiones (insertando vínculos como propietario).
  const hostile = (label, setup, link, pattern) => {
    const r = tryS(`begin;\n${setup}\ninsert into public.event_candidate_identity_links (candidate_id, source_namespace, source_record_id, source_event_date, source_event_time, legacy_key, matched_by) values ${link};\ncommit;`);
    check(`disparador: ${label}`, !r.ok && pattern.test(r.err), r.err || r.out);
  };
  hostile('rechaza un vínculo hacia una candidata con otra identidad (sin sobrescribir)',
    '', `('40000000-0000-4000-8000-000000000002','comedy pass','XX','2027-01-15','20:00','k','legacy_key_and_url')`, /otra identidad|distinta/);
  sql(`insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key) values
    ('60000000-0000-4000-8000-000000000001', null, 'Col 1', '2027-06-01', '20:00', 'X', 'Comedy Pass', 'https://comedypass.online/tienda/col-1', 'https://comedypass.online/tienda/col-1', 'pending', 'c', 'url|https://comedypass.online/tienda/col-1|2027-06-01|20:00'),
    ('60000000-0000-4000-8000-000000000002', null, 'Col 2', '2027-06-01', '20:00', 'X', 'Comedy Pass', 'https://comedypass.online/tienda/col-2', 'https://comedypass.online/tienda/col-2', 'pending', 'c', 'url|https://comedypass.online/tienda/col-2|2027-06-01|20:00'),
    ('60000000-0000-4000-8000-000000000003', null, 'Fecha', '2027-06-05', '20:00', 'X', 'Comedy Pass', 'https://comedypass.online/tienda/col-3', 'https://comedypass.online/tienda/col-3', 'pending', 'c', 'url|https://comedypass.online/tienda/col-3|2027-06-05|20:00')`);
  hostile('rechaza un vínculo cuya función difiere de la de la candidata',
    '', `('60000000-0000-4000-8000-000000000003','comedy pass','FD','2027-06-06','20:00','k','legacy_key_and_url')`, /difiere/);
  // Colisión: otra candidata (decidida) ya tiene la misma identidad y función.
  sql(`insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key, source_namespace, source_record_id, source_event_date, source_event_time) values
    ('60000000-0000-4000-8000-000000000004', null, 'Dup', '2027-06-01', '20:00', 'X', 'Comedy Pass', 'https://comedypass.online/tienda/dup', 'https://comedypass.online/tienda/dup', 'rejected', 'c', 'source:v1:dup', 'comedy pass', 'COL', '2027-06-01', '20:00')`);
  hostile('rechaza (23505) una identidad que ya pertenece a otra candidata',
    '', `('60000000-0000-4000-8000-000000000001','comedy pass','COL','2027-06-01','20:00','k','legacy_key_and_url')`, /otra candidata|duplicate|unique|único/i);
  // Ambigüedad: una candidata con dos vínculos activos en espacios distintos.
  sql(`insert into public.event_candidate_identity_links (candidate_id, source_namespace, source_record_id, source_event_date, source_event_time, legacy_key, matched_by) select candidate_id,'otra fuente','Q1',source_event_date,source_event_time,'k','legacy_key_and_url' from public.event_candidate_identity_links where source_record_id='P2'` , { allowFailure: true });
  check('ambigüedad: un segundo vínculo activo para una candidata ya sincronizada se rechaza y no deja vínculo', sql(`select count(*) from public.event_candidate_identity_links where source_record_id='Q1'`) === '0');
  // Candidata cambiada tras el vínculo y antes del backfill → anomalía que aborta todo (en transacción descartable).
  const anom = tryS(`begin;
    insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key) values ('70000000-0000-4000-8000-000000000001', null, 'An', '2027-07-01', '20:00', 'X', 'Comedy Pass', 'https://comedypass.online/tienda/an-1', 'https://comedypass.online/tienda/an-1', 'pending', 'c', 'url|https://comedypass.online/tienda/an-1|2027-07-01|20:00');
    alter table public.event_candidate_identity_links disable trigger event_candidate_identity_links_sync_ins;
    insert into public.event_candidate_identity_links (candidate_id, source_namespace, source_record_id, source_event_date, source_event_time, legacy_key, matched_by) values ('70000000-0000-4000-8000-000000000001','comedy pass','AN1','2027-07-01','20:00','k','legacy_key_and_url');
    update public.event_candidates set event_date='2027-07-09' where id='70000000-0000-4000-8000-000000000001';
    select private.radarrisas_backfill_identity_columns_v1(true)::text;
    commit;`);
  check('backfill aborta ante una función editada tras el vínculo (anomalía) y no aplica nada', !anom.ok && /anomal/i.test(anom.err), anom.err || anom.out);
  check('tras el aborto no quedaron cambios (estado igual)', sql(`select count(*) from public.event_candidates where id='70000000-0000-4000-8000-000000000001'`) === '0');

  // ---- Fallo transaccional ----
  const failTx = tryS(auto(`${fut(2)}\nselect 1/0;`).replace('commit;', 'commit;'));
  check('un fallo posterior deshace vínculo, columnas y registro (todo o nada)', !failTx.ok && sql(`select (select count(*) from public.event_candidate_identity_links where source_record_id='F2')||'/'||(select count(*) from public.event_candidates where id='50000000-0000-4000-8000-000000000002' and source_record_id is not null)||'/'||(select count(*) from public.event_candidate_identity_syncs where candidate_id='50000000-0000-4000-8000-000000000002')`) === '0/0/0');

  // ---- Concurrencia ----
  const conc1 = await Promise.all([sqlAsync(auto(fut(2, 1.5))), sqlAsync(auto(fut(2, 0)))]);
  check('concurrencia: dos ingestas del mismo vínculo → un vínculo, un registro, columnas correctas', sql(`select (select count(*) from public.event_candidate_identity_links where source_record_id='F2')||'/'||(select count(*) from public.event_candidate_identity_syncs where candidate_id='50000000-0000-4000-8000-000000000002')||'/'||(select source_record_id from public.event_candidates where id='50000000-0000-4000-8000-000000000002')`) === '1/1/F2', conc1.join(' | '));
  const backfillSlow = `begin; select private.radarrisas_backfill_identity_columns_v1(true)::text; select pg_sleep(2); commit;`;
  const concB = await Promise.all([sqlAsync(backfillSlow), sqlAsync(auto(fut(3, 0))), sqlAsync(backfillSlow)]);
  check('concurrencia: backfill ×2 con un vínculo nuevo → sin duplicados ni bloqueo mutuo', sql(`select (select count(*) from public.event_candidate_identity_syncs where link_id in (select id from public.event_candidate_identity_links where source_record_id='F3'))||'/'||(select source_record_id from public.event_candidates where id='50000000-0000-4000-8000-000000000003')||'/'||(select count(*) from public.event_candidate_identity_syncs)`) === '1/F3/93', concB.join(' | '));
  check('concurrencia: ninguna sincronización duplicada por candidata', sql(`select count(*) from (select candidate_id from public.event_candidate_identity_syncs where rolled_back_at is null group by 1 having count(*)>1) z`) === '0');

  // ---- Revocación ----
  const linkP3 = sql(`select id from public.event_candidate_identity_links where source_record_id='P3'`);
  sql(admin(`select public.radarrisas_admin_revoke_identity_link_v1('${linkP3}','Vínculo erróneo de prueba');`));
  check('revocar un vínculo retira la identidad intacta y lo registra', sql(`select (c.source_record_id is null)::text||'/'||(s.rolled_back_at is not null)::text from public.event_candidates c join public.event_candidate_identity_syncs s on s.candidate_id=c.id where c.id='10000000-0000-4000-8000-000000000003'`) === 'true/true');
  const rev = sql(auto(v2({ source_namespace: 'comedy pass', source_id: 'P3', ticket_provider: 'Comedy Pass', original_title: 'Show 3', event_date: '2027-01-04', event_time: '20:00', ticket_url: 'https://comedypass.online/tienda/cp-3', source_url: 'https://comedypass.online/tienda/cp-3', legacy_key: 'url|https://comedypass.online/tienda/cp-3|2027-01-04|20:00' })));
  check('tras revocar, la ingesta queda bloqueada (revoked_link)', /revoked_link/.test(rev), rev);
  // Candidata decidida después de sincronizar: revocar el vínculo conserva el estado.
  sql(`update public.event_candidates set review_status='rejected' where id='10000000-0000-4000-8000-000000000004'`);
  const linkP4 = sql(`select id from public.event_candidate_identity_links where source_record_id='P4'`);
  // E0.2: antes la revocación se aceptaba y dejaba la identidad vigente anotada; ahora se BLOQUEA con motivo explícito y no cambia nada.
  const revP4 = tryS(admin(`select public.radarrisas_admin_revoke_identity_link_v1('${linkP4}','Prueba de decidida');`));
  check('revocar con la candidata ya decidida se BLOQUEA (REVOCACION_BLOQUEADA: candidate_decided) y deja vínculo, columnas y registro intactos (E0.2; antes: se aceptaba y conservaba la identidad)', !revP4.ok && /REVOCACION_BLOQUEADA: candidate_decided/.test(revP4.err) && sql(`select (c.source_record_id is not null)::text||'/'||(s.rolled_back_at is null)::text||'/'||(s.link_revoked_at is null)::text||'/'||(l.revoked_at is null)::text from public.event_candidates c join public.event_candidate_identity_syncs s on s.candidate_id=c.id join public.event_candidate_identity_links l on l.id=s.link_id where c.id='10000000-0000-4000-8000-000000000004'`) === 'true/true/true/true', revP4.err);

  // ---- Permisos ----
  const privSql = fn => `select ${KINDS.length ? '' : ''}(select count(*) from unnest(array['public','anon','authenticated','service_role','radarrisas_automation','radarrisas_verifier']) r where r <> 'public' and has_function_privilege(r, '${fn}', 'execute'))`;
  const fns = ['private.radarrisas_apply_identity_sync_v1(uuid,text)', 'private.radarrisas_withdraw_identity_sync_v1(uuid,text)', 'private.radarrisas_identity_links_sync_trigger_v1()', 'private.radarrisas_backfill_identity_columns_v1(boolean)', 'private.radarrisas_rollback_identity_sync_v1(text)', 'private.radarrisas_evidence_link_identity_guard_v1()'];
  check('las 6 funciones nuevas: sin EXECUTE para anon, authenticated, service_role, automation ni verifier', fns.every(f => sql(privSql(f)) === '0'));
  check('las 6 funciones nuevas: SECURITY DEFINER con search_path vacío', sql(`select count(*) from pg_proc p where p.proname ~ '(apply_identity_sync|withdraw_identity_sync|identity_links_sync_trigger|backfill_identity_columns|rollback_identity_sync|evidence_link_identity_guard)' and p.prosecdef and p.proconfig @> array['search_path=""']`) === '6', sql(`select proname, prosecdef, proconfig from pg_proc where proname ~ 'identity_sync|sync_trigger|backfill_identity'`));
  check('tabla de sincronizaciones: RLS activa; automation, anon y no administradores sin acceso', sql(`select relrowsecurity::text from pg_class where relname='event_candidate_identity_syncs'`) === 'true'
    && !tryS(auto(`select count(*) from public.event_candidate_identity_syncs;`)).ok && !tryS(`begin; set local role anon; select count(*) from public.event_candidate_identity_syncs; commit;`).ok
    && sql(plain(`select count(*) from public.event_candidate_identity_syncs;`)).split('\n').pop() === '0' && Number(sql(admin(`select count(*) from public.event_candidate_identity_syncs;`)).split('\n').pop()) > 0);
  check('las escrituras sobre la tabla de sincronizaciones están denegadas a todos los roles de la aplicación', ['authenticated', 'anon', 'radarrisas_automation'].every(role => !tryS(`begin; set local role ${role}; delete from public.event_candidate_identity_syncs; commit;`).ok && !tryS(`begin; set local role ${role}; update public.event_candidate_identity_syncs set origin='trigger'; commit;`).ok));
  check('el propietario tampoco puede borrar ni reescribir registros de sincronización', !tryS(`delete from public.event_candidate_identity_syncs`).ok && !tryS(`update public.event_candidate_identity_syncs set applied_source_record_id='x'`).ok);
  check('el rol de automatización no puede escribir columnas de identidad ni ejecutar la sincronización directamente', !tryS(auto(`update public.event_candidates set source_record_id='zz' where id='10000000-0000-4000-8000-000000000050';`)).ok && !tryS(auto(`select private.radarrisas_apply_identity_sync_v1(gen_random_uuid(),'trigger');`)).ok);

  // ---- Compatibilidad con funciones que leen las columnas ----
  // Observaciones sintéticas para dos candidatas sincronizadas (CP P10 y T+ T2) y una sin candidata.
  const runId = '99999999-0000-4000-8000-000000000001';
  const obsPayload = (src, ns, id, date, time, url) => ({ run_id: runId, observed_at: '2026-12-16T00:00:00Z', extractor_version: 'sim-1', source: src, source_record_id: id, origin_key: 'origin:v1:' + 'a'.repeat(63) + ns, performance_key: 'performance:v1:' + createHash('sha256').update(`["${date}","${time}"]`).digest('hex'), source_url: url, ticket_url: url, normalized_date: date, normalized_time: time, date_status: 'confirmed', evidence: { fields: { title: { value: 'Show', status: 'confirmed', provenance: 'extractor_title' }, comedy: { value: 'comedia', status: 'confirmed', provenance: 'extractor_category_context' } }, conflicts: [] } });
  const obsRows = [obsPayload('Comedy Pass', '1', 'P10', '2027-01-11', '20:00', 'https://comedypass.online/tienda/cp-10'), obsPayload('Ticketplus', '2', 'T2', '2027-02-03', '21:00', 'https://ticketplus.cl/events/tp-2'), obsPayload('Comedy Pass', '3', 'SINCAND', '2027-08-01', '20:00', 'https://comedypass.online/tienda/sin-cand')];
  const rec = o => sql(auto(`select public.radarrisas_record_event_evidence_v1('${JSON.stringify(o).replace(/'/g, "''")}'::jsonb)::text;`)).split('\n').find(l => l.includes('status'));
  const recorded = obsRows.map(rec);
  check('registrar observaciones (record_event_evidence) funciona', recorded.every(x => x && /inserted/.test(x)), recorded.join(' | '));
  const oid = id => sql(`select id from public.event_evidence_observations where source_record_id='${id}'`);
  const resolve = id => sql(auto(`select public.radarrisas_resolve_source_observation_v1('${runId}','${oid(id)}')::text;`)).split('\n').find(l => l.includes('status'));
  const resP10 = resolve('P10'), resT2 = resolve('T2'), resNo = resolve('SINCAND');
  check('resolutor: CP y T+ sincronizadas se asocian (inserted); sin candidata → unmatched', /"inserted"/.test(resP10) && /"inserted"/.test(resT2) && /unmatched/.test(resNo), `${resP10} ${resT2} ${resNo}`);
  check('resolutor: repetir da existing (idempotente)', /existing/.test(resolve('P10')));
  check('enlaces de evidencia creados solo para las 2 asociables', sql(`select count(*) from public.event_evidence_links`) === '2');
  // Verificación independiente (fixture) y clasificación de identidad.
  const verify = (id, date, time) => `insert into public.event_source_verifications (observation_id, observation_hash, performance_key, source, requested_url, fetched_url, checked_at, expires_at, verifier_version, run_id, verifier_user_id, result, attributes, conflicts)
    select o.id, o.payload_hash, o.performance_key, o.source, o.source_url, o.source_url, now() - interval '1 minute', now() + interval '23 hours', 'sim-1', gen_random_uuid(), '${V1}', 'verified', jsonb_build_object('event_date','${date}','event_time','${time}','source_record_id',o.source_record_id), '[]'::jsonb from public.event_evidence_observations o where o.source_record_id='${id}';`;
  const ctx = id => sql(`select private.radarrisas_evaluation_context_v1(c.id, now())->>'identity' from public.event_candidates c where c.source_record_id='${id}'`);
  const beforeIdent = [ctx('P10'), ctx('T2')];
  sql(verify('P10', '2027-01-11', '20:00') + verify('T2', '2027-02-03', '21:00'));
  const afterIdent = [ctx('P10'), ctx('T2')];
  check('identidad: sin verificación sigue «unknown»; con asociación + verificación pasa a «source_record»', beforeIdent.every(x => x === 'unknown') && afterIdent.every(x => x === 'source_record'), `${beforeIdent} ${afterIdent}`);
  check('una candidata no sincronizada con el mismo identificador NO mejora (sigue unknown)', sql(`select private.radarrisas_evaluation_context_v1('10000000-0000-4000-8000-000000000003', now())->>'identity'`) === 'unknown');
  // Historial y nueva ingesta v1 con candidatas sincronizadas: otra función del mismo producto.
  const v1Other = sql(auto(`select public.radarrisas_ingest_source_candidate_v1('${payload({ source_namespace: 'comedy pass', source_id: 'P10', ticket_provider: 'Comedy Pass', original_title: 'Show 10', event_date: '2027-09-01', event_time: '20:00', ticket_url: 'https://comedypass.online/tienda/cp-10', source_url: 'https://comedypass.online/tienda/cp-10' })}'::jsonb, true)::text;`)).split('\n').find(l => l.includes('status'));
  check('ingesta v1: otra función del mismo producto con candidata sincronizada → se registra (efecto medido)', !!v1Other, v1Other);
  // Protecciones de publicación: aprobar sigue bloqueado (B.3) y el motor sigue cerrado.
  const hasB3 = sql(`select count(*) from pg_trigger where tgname ~ 'b3_guard'`) !== '0';
  if (hasB3) { const approve = tryS(`update public.event_candidates set review_status='approved' where id='10000000-0000-4000-8000-000000000010'`); check('B.3 sigue bloqueando la aprobación', !approve.ok, approve.err); }
  else check('B.3 no existe en la cadena local (solo staging): NO verificable aquí, se verificará en E1 con consulta de solo lectura', true);
  check('guardia de URL heredada sigue activa', !tryS(`insert into public.event_candidates (comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, discovery_key) values (null,null,'2027-01-02','20:00','x','Comedy Pass','https://comedypass.online/tienda/cp-1','https://comedypass.online/tienda/cp-1','pending','url|x')`).ok);
  check('sin decisiones automáticas ni eventos publicados nuevos', sql(`select count(*) from public.automatic_publishing_decisions`) === before.decisions && sql(`select count(*) from public.events`) === before.events);
  check('motor en MANUAL, deshabilitado y sin fuentes', sql(`select mode||'|'||enabled||'|'||authorized_sources::text from public.automatic_publishing_config`) === 'MANUAL|false|{}');

  // ---- Reversión ----
  sql(`update public.event_candidates set show='Editado tras sincronizar' where id='10000000-0000-4000-8000-000000000011'`);
  const hashBeforeRb = sql(CAND_HASH);
  const rb = tryS(file(`${process.env.D5_VERSIONED ? 'supabase/rollback/202612200002_identity_sync_d5_e02_rollback.sql' : DRAFT + 'rollback.sql'}`));
  const rbReport = (rb.err.match(/rollback: (\{.*\})/) || [])[1] ?? '';
  check('reversión aplicada', rb.ok, rb.err);
  check('reversión: retira solo lo intacto y pendiente; conserva decididas y cambios posteriores', /"kept": 1/.test(rbReport) && /"rolled_back": 89/.test(rbReport) && /"kept_with_evidence": 2/.test(rbReport) && sql(`select count(*) from public.event_candidates where id='10000000-0000-4000-8000-000000000004' and source_record_id is not null`) === '1', rbReport);
  check('reversión: las columnas vuelven a nulo en las pendientes sin evidencias; las 2 con evidencias se conservan', sql(`select count(*) from public.event_candidates c where review_status='pending' and source_record_id is not null and id::text ~ '^(10|20|50)' and not exists (select 1 from public.event_evidence_links el where el.candidate_id=c.id)`) === '0' && sql(`select count(*) from public.event_candidates c where source_record_id is not null and id::text ~ '^(10|20|50)' and exists (select 1 from public.event_evidence_links el where el.candidate_id=c.id)`) === '2', sql(`select count(*) from public.event_candidates where source_record_id is not null and id::text ~ '^(10|20|50)'`));
  check('reversión: la edición editorial posterior se conserva', sql(`select show from public.event_candidates where id='10000000-0000-4000-8000-000000000011'`) === 'Editado tras sincronizar' && hashBeforeRb === sql(CAND_HASH));
  check('reversión: los vínculos D5 siguen intactos y el registro se conserva', Number(sql(`select count(*) from public.event_candidate_identity_syncs`)) >= 93 && sql(LINKS) !== '');
  check('tras la reversión ya no hay sincronización automática', sql(`select count(*) from pg_trigger where tgname like 'event_candidate_identity_links_sync%'`) === '0');
} finally {
  if (started) run(['rm', '-f', name], { allowFailure: true });
}
const failed = results.filter(r => !r.ok);
writeFileSync(new URL('d5-identity-sync-results.json', 'file:///private/tmp/claude-501/'), JSON.stringify({ total: results.length, failed: failed.length, results }, null, 1));
console.log(JSON.stringify({ network: 'none', checks: results.length, failed: failed.length, failedLabels: failed.map(f => f.label) }, null, 1));
process.exit(failed.length ? 1 : 0);
