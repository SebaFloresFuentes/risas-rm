// Línea B: migración 202612190001 (cron + regla de 120 min compartida) y su reversión,
// con pg_cron REAL (imagen de Supabase) en un contenedor SIN red. Nunca conecta con Supabase.
//   node scripts/test-archive-cron-local.mjs
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { santiagoInstant } from '../lib/performance-schedule.mjs';

const root = new URL('../', import.meta.url);
const IMAGE = 'public.ecr.aws/supabase/postgres:17.12.0.000';
const MIG = 'supabase/migrations/202612190001_archive_finished_cron.sql';
const ROLLBACK = 'supabase/rollback/202612190001_archive_finished_cron_rollback.sql';
const V2 = 'supabase/migrations/202612070003_archive_finished_performances.sql';
const name = `radarrisas-cron-test-${randomUUID().slice(0, 8)}`;
const out = [];
const check = (label, cond, detail = '') => { if (!cond) throw new Error(`FALLÓ: ${label} ${detail}`); out.push(label); };
const run = (args, { input, allowFailure = false } = {}) => {
  const r = spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 32 * 1024 * 1024 });
  if (r.status !== 0 && !allowFailure) throw new Error(`docker ${args[0]} falló: ${(r.stderr || r.stdout || '').slice(0, 2500)}`);
  return r;
};
const psql = (user, text, allowFailure = false) => run(['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', user, '-d', 'postgres'], { input: text, allowFailure });
const sql = (text, user = 'postgres') => psql(user, text).stdout.trim();
const file = (p) => readFileSync(new URL(p, root), 'utf8');
// Un rechazo cuenta solo si lo produce el permiso de la función/esquema o la guardia del claim (no un «set role» fallido).
const fails = (text, user = 'postgres') => { const r = psql(user, text, true); if (process.env.DBG && !(r.status !== 0 && /permission denied for (function|schema)|Acceso/.test(r.stderr))) console.error('DBG', JSON.stringify(text.slice(0,200)), r.status, r.stderr.slice(0,200)); return r.status !== 0 && /permission denied for (function|schema)|Acceso de automatización no autorizado/.test(r.stderr) && !/permission denied to set role/.test(r.stderr); };
const FP = `select md5(coalesce(string_agg(p.oid::regprocedure::text || pg_get_functiondef(p.oid) || coalesce(p.proacl::text,'') || p.prosecdef::text || coalesce(p.proconfig::text,'') || pg_get_userbyid(p.proowner), '|' order by p.oid::regprocedure::text), ''))
  from pg_proc p where p.oid in ('public.archive_expired_events()'::regprocedure, 'public.radarrisas_archive_expired_events_v1()'::regprocedure, 'public.radarrisas_archive_finished_performances_v2()'::regprocedure)`;
const JOB = `select coalesce(jsonb_agg(jsonb_build_object('n',jobname,'s',schedule,'c',command,'a',active,'u',username) order by jobid),'[]') from cron.job`;

try {
  run(['run', '-d', '--name', name, '--network', 'none', '-e', 'POSTGRES_PASSWORD=probe', IMAGE]);
  for (let i = 0; i < 90; i++) { if (run(['exec', name, 'pg_isready', '-U', 'postgres'], { allowFailure: true }).status === 0 && psql('postgres', 'select 1', true).status === 0) break; spawnSync('sleep', ['2']); }
  spawnSync('sleep', ['6']);
  // Entorno equivalente al de producción (diagnóstico de solo lectura 2026-12-19).
  sql(`do $$ begin if not exists (select 1 from pg_roles where rolname='radarrisas_automation') then create role radarrisas_automation nologin; end if; end $$; grant radarrisas_automation to postgres;`, 'supabase_admin');
  // La imagen no trae auth.jwt() hasta que GoTrue migra: se crea como en producción.
  sql(`create or replace function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$; grant usage on schema auth to postgres;`, 'supabase_admin');
  sql(`create extension if not exists pg_cron; grant usage on schema public to radarrisas_automation;
    create schema if not exists private; revoke all on schema private from public, anon, authenticated, service_role, radarrisas_automation;
    create table public.events (id uuid primary key default gen_random_uuid(), comedian text, show text, event_date date not null, event_time time, venue text, slug text unique, verified boolean default true, sold_out boolean default false, price_from integer, ticket_url text, organizer text, archived_at timestamptz, updated_at timestamptz not null default now());
    create function public.archive_expired_events()
returns integer
language plpgsql
set search_path = ''
as $f$
declare
  v_count integer;
begin
  update public.events
  set archived_at = now(), updated_at = now()
  where archived_at is null
    and event_date < (now() at time zone 'America/Santiago')::date;

  get diagnostics v_count = row_count;
  return v_count;
end
$f$;
    revoke all on function public.archive_expired_events() from public, anon, authenticated, radarrisas_automation; grant execute on function public.archive_expired_events() to service_role;
    create function public.radarrisas_archive_expired_events_v1()
returns integer
language plpgsql
security definer
set search_path = ''
as $f$
declare
  v_count integer;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then
    raise exception 'Acceso de automatización no autorizado' using errcode = '42501';
  end if;

  update public.events
  set archived_at = now(), updated_at = now()
  where archived_at is null
    and event_date < (now() at time zone 'America/Santiago')::date;

  get diagnostics v_count = row_count;
  return v_count;
end
$f$;
    revoke all on function public.radarrisas_archive_expired_events_v1() from public, anon, authenticated, service_role; grant execute on function public.radarrisas_archive_expired_events_v1() to radarrisas_automation;
    select cron.schedule('radarrisas-archive-expired-events', '5 * * * *', 'SELECT public.archive_expired_events();');`);
  psql('postgres', file(V2));
  const DETAIL = FP.replace(/select md5\(coalesce\(string_agg\(/, 'select string_agg(').replace(/, '\|' order by p.oid::regprocedure::text\), ''\)\)/, ", E'\\n----\\n' order by p.oid::regprocedure::text)"); const baseDetail = sql(DETAIL); const baseFp = sql(FP); const baseJob = sql(JOB);
  check('estado previo: un trabajo, 5 * * * *, comando antiguo', JSON.parse(baseJob).length === 1 && JSON.parse(baseJob)[0].s === '5 * * * *');

  // ---- Comportamiento antiguo (justifica la migración): 23:30 se archiva a las 00:05 con la v1 ----
  const old = sql(`begin; insert into public.events (comedian, show, event_date, event_time, slug) values ('N','S', '2026-12-19', '23:30', 'old-night'); select public.archive_expired_events() ; rollback;`).split('\n');
  void old; // (el instante real es «ahora»; el contraste fino con p_now se hace más abajo con la función nueva)

  const state = (slug) => sql(`select archived_at is not null from public.events where slug='${slug}'`) === 't';
  // ---- Aplicación ----
  // Un evento vencido (por la regla de 120 min) existe ANTES de aplicar: la aplicación no debe archivarlo.
  sql(`insert into public.events (comedian, show, event_date, event_time, venue, slug) values ('V','S','2026-01-05','20:00','Sala','vencido-previo');`);
  const FN_CONTRACT = `select jsonb_agg(jsonb_build_object('sig',p.oid::regprocedure::text,'ret',pg_get_function_result(p.oid),'owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text,'cfg',p.proconfig,'lang',l.lanname) order by p.proname) from pg_proc p join pg_language l on l.oid=p.prolang where p.oid in ('public.archive_expired_events()'::regprocedure,'public.radarrisas_archive_expired_events_v1()'::regprocedure,'public.radarrisas_archive_finished_performances_v2()'::regprocedure)`;
  const contractBefore = sql(FN_CONTRACT);
  check('dependencias: sin 202612070003 la migración falla cerrada y no deja nada', (() => { sql('begin; alter function public.radarrisas_archive_finished_performances_v2() rename to v2_tmp; commit;'); const f = psql('postgres', file(MIG), true).status !== 0 && sql(`select count(*) from pg_proc where proname='radarrisas_archive_finished_v1'`) === '0'; sql('begin; alter function public.v2_tmp() rename to radarrisas_archive_finished_performances_v2; commit;'); return f; })());
  psql('postgres', file(MIG));
  check('aplicar la migración no archiva nada por sí misma', state('vencido-previo') === false && sql('select count(*) from public.events where archived_at is not null') === '0');
  sql(`delete from public.events where slug='vencido-previo'`);
  check('contratos de las 3 funciones intactos (firma, retorno, propietario, ACL, search_path, lenguaje)', sql(FN_CONTRACT) === contractBefore);
  const job = JSON.parse(sql(JOB));
  check('un solo trabajo, mismo nombre, */15, activo, postgres', job.length === 1 && job[0].n === 'radarrisas-archive-expired-events' && job[0].s === '*/15 * * * *' && job[0].a && job[0].u === 'postgres');
  check('comando sin credenciales ni tokens', job[0].c === 'SELECT private.radarrisas_archive_finished_v1();' && !/key|token|secret|password|bearer|eyJ/i.test(job[0].c));
  // Reprogramar de nuevo no duplica.
  sql(`select cron.schedule('radarrisas-archive-expired-events', '*/15 * * * *', 'SELECT private.radarrisas_archive_finished_v1();')`);
  check('reprogramar no duplica trabajos', Number(sql('select count(*) from cron.job')) === 1);
  // Permisos y superficie.
  const priv = (role, fn) => sql(`select has_function_privilege('${role}', '${fn}', 'execute')`) === 't';
  const core = 'private.radarrisas_archive_finished_v1(timestamptz)';
  check('core: sin EXECUTE para anon/authenticated/service_role/radarrisas_automation/public', ['anon', 'authenticated', 'service_role', 'radarrisas_automation'].every((r) => !priv(r, core)));
  check('core: sin acceso al esquema private para roles de la API', ['anon', 'authenticated', 'service_role', 'radarrisas_automation'].every((r) => sql(`select has_schema_privilege('${r}', 'private', 'usage')`) === 'f'));
  check('v2/v1: solo radarrisas_automation', priv('radarrisas_automation', 'public.radarrisas_archive_finished_performances_v2()') && priv('radarrisas_automation', 'public.radarrisas_archive_expired_events_v1()') && ['anon', 'authenticated', 'service_role'].every((r) => !priv(r, 'public.radarrisas_archive_finished_performances_v2()') && !priv(r, 'public.radarrisas_archive_expired_events_v1()')));
  check('archive_expired_events(): solo service_role (como en producción)', priv('service_role', 'public.archive_expired_events()') && ['anon', 'authenticated', 'radarrisas_automation'].every((r) => !priv(r, 'public.archive_expired_events()')));
  const attrs = JSON.parse(sql(`select jsonb_agg(jsonb_build_object('f',p.proname,'o',pg_get_userbyid(p.proowner),'d',p.prosecdef,'c',p.proconfig) order by p.proname) from pg_proc p where p.proname in ('archive_expired_events','radarrisas_archive_expired_events_v1','radarrisas_archive_finished_performances_v2','radarrisas_archive_finished_v1')`));
  check('propietario postgres y search_path vacío en las 4 funciones', attrs.length === 4 && attrs.every((a) => a.o === 'postgres' && (a.c ?? []).some((x) => x === 'search_path=""')));
  check('core es SECURITY INVOKER; las 3 públicas SECURITY DEFINER', attrs.filter((a) => a.d).length === 3 && attrs.find((a) => a.f === 'radarrisas_archive_finished_v1').d === false);
  const asRole = (role, claims, call) => `begin; set local role ${role}; select set_config('request.jwt.claims', '${claims}', true) \\g /dev/null\n${call}; commit;`;
  check('anon y authenticated no pueden llamar a nada de archivado', ['anon', 'authenticated'].every((r) => ['public.radarrisas_archive_finished_performances_v2()', 'public.radarrisas_archive_expired_events_v1()', 'public.archive_expired_events()', 'private.radarrisas_archive_finished_v1()'].every((f) => fails(asRole(r, '{"role":"' + r + '"}', `select ${f}`)))));
  check('service_role no puede llamar al core ni a las RPC de automatización', ['private.radarrisas_archive_finished_v1()', 'public.radarrisas_archive_finished_performances_v2()'].every((f) => fails(asRole('service_role', '{"role":"service_role"}', `select ${f}`))));
  check('radarrisas_automation sin claim es rechazado; no puede llamar al core', fails(asRole('radarrisas_automation', '{"role":"authenticated"}', 'select public.radarrisas_archive_finished_performances_v2()')) && fails(asRole('radarrisas_automation', '{"role":"radarrisas_automation"}', 'select private.radarrisas_archive_finished_v1()')));
  check('service_role sí puede llamar a archive_expired_events()', !fails(asRole('service_role', '{"role":"service_role"}', 'select public.archive_expired_events()')));
  { const r = psql('postgres', asRole('radarrisas_automation', '{"role":"radarrisas_automation"}', 'select public.radarrisas_archive_finished_performances_v2(); select public.radarrisas_archive_expired_events_v1()'), true); check('radarrisas_automation sí puede llamar a la v2 y a la v1 con el claim', r.status === 0, r.stderr.slice(0, 300)); }

  // ---- Umbrales con instante controlado (core) ----
  const T = (d, t) => santiagoInstant(d, t).getTime();
  const fix = (slug, d, t) => `insert into public.events (comedian, show, event_date, event_time, venue, slug, ticket_url, organizer, price_from, sold_out) values ('C-${slug}','Show','${d}',${t ? `'${t}'` : 'null'},'Sala','${slug}','https://t.example/${slug}','Org',9000,true);`;
  const iso = (ms) => new Date(ms).toISOString();
  const caseRun = (d, t, deltaSec) => {
    const slug = `c-${d}-${t ?? 'null'}-${deltaSec}`;
    const base = t ? T(d, t) + 120 * 60000 : T(d, '00:00') + 86400000; // sin hora: 00:00 del día siguiente (referencia aproximada fuera de DST)
    const when = iso(base + deltaSec * 1000);
    sql(fix(slug, d, t));
    sql(`select private.radarrisas_archive_finished_v1('${when}'::timestamptz)`);
    const r = state(slug); sql(`delete from public.events where slug='${slug}'`); return r;
  };
  // Cambios de horario de Chile 2026: retroceso (04-05 00:00) y salto (09-06 00:00); horas repetidas, inexistentes y límites.
  const DST = [['2026-01-15', '21:00'], ['2026-04-04', '22:30'], ['2026-04-04', '23:30'], ['2026-04-05', '00:30'], ['2026-04-05', '23:00'], ['2026-07-10', '20:00'], ['2026-09-05', '22:00'], ['2026-09-05', '23:30'], ['2026-09-06', '01:00'], ['2026-12-31', '23:00']];
  for (const [d, t] of DST) {
    check(`umbral ${d} ${t}: −1 s no archiva, +0 s archiva (inicio+120 min absolutos)`, caseRun(d, t, -1) === false && caseRun(d, t, 0) === true && caseRun(d, t, 60) === true);
  }
  // Sin hora (defensivo): la tabla de prueba permite NULL.
  check('sin hora: archiva al terminar el día civil, no antes', (() => { sql(fix('nulo-a', '2026-07-10', null)); const a = (iso) => { sql(`select private.radarrisas_archive_finished_v1('${iso}'::timestamptz)`); return state('nulo-a'); }; const before = a(new Date(T('2026-07-11', '00:00') - 1000).toISOString()); const after = a(new Date(T('2026-07-11', '00:00')).toISOString()); sql(`delete from public.events where slug='nulo-a'`); return before === false && after === true; })());

  // ---- Conservación e idempotencia con la función real (ahora) ----
  sql(`insert into public.events (comedian, show, event_date, event_time, venue, slug, ticket_url, organizer, price_from, sold_out, archived_at, updated_at) values ('P','S','2026-01-10','21:00','Sala','prev','u','O',1,false,'2026-01-11 12:00:00+00','2026-01-11 12:00:00+00');`);
  sql(`insert into public.events (comedian, show, event_date, event_time, venue, slug, ticket_url, organizer, price_from, sold_out) select 'K'||g,'S',date '2026-02-01' + (g % 100), time '20:00','Sala','k-'||g,'u','O',9000,true from generate_series(1,300) g;
       insert into public.events (comedian, show, event_date, event_time, venue, slug, ticket_url, organizer, price_from, sold_out) values ('F','S',(now() at time zone 'America/Santiago')::date + 5, '21:00','Sala','futura','u','O',9000,false);`);
  const HASH = `select md5(string_agg(md5((to_jsonb(e) - 'archived_at' - 'updated_at')::text), '' order by id)) || '|' || count(*) from public.events e`;
  const hBefore = sql(HASH);
  // Concurrencia: comando del cron + v2 + v1 + función heredada a la vez.
  const calls = [
    { user: 'postgres', text: 'select private.radarrisas_archive_finished_v1();' },
    { user: 'postgres', text: asRole('radarrisas_automation', '{"role":"radarrisas_automation"}', 'select public.radarrisas_archive_finished_performances_v2()') },
    { user: 'postgres', text: asRole('radarrisas_automation', '{"role":"radarrisas_automation"}', 'select public.radarrisas_archive_expired_events_v1()') },
    { user: 'postgres', text: asRole('service_role', '{"role":"service_role"}', 'select public.archive_expired_events()') },
  ];
  const { spawn } = await import('node:child_process');
  const res = await Promise.all(calls.map((c) => new Promise((resolve) => { const p = spawn('docker', ['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', c.user, '-d', 'postgres'], { stdio: ['pipe', 'pipe', 'pipe'] }); let o = '', e = ''; p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { e += d; }); p.on('close', (code) => resolve({ code, o, e })); p.stdin.end(c.text); })));
  check('concurrencia: cuatro vías a la vez sin errores', res.every((r) => r.code === 0), res.map((r) => r.e).join(' ').slice(0, 300));
  const total = res.reduce((s, r) => s + Number(r.o.split('\n').filter((l) => /^\d+$/.test(l)).pop()), 0);
  check('concurrencia: 300 funciones archivadas exactamente una vez (suma)', total === 300, `suma=${total}`);
  check('idempotente: segunda pasada archiva 0', Number(sql('select private.radarrisas_archive_finished_v1()')) === 0);
  check('futura no archivada; ya archivada intacta', state('futura') === false && sql(`select archived_at = '2026-01-11 12:00:00+00' and updated_at = '2026-01-11 12:00:00+00' from public.events where slug='prev'`) === 't');
  check('0 borrados y campos ajenos intactos', sql(HASH) === hBefore);
  check('ticket_url, sold_out y editoriales conservados', sql(`select count(*) from public.events where slug like 'k-%' and ticket_url = 'u' and sold_out is true and organizer = 'O' and price_from = 9000`) === '300');
  check('no desarchiva: reprogramar una archivada al futuro la deja archivada', (() => { sql(`update public.events set event_date = '2027-06-01' where slug = 'k-1'`); sql('select private.radarrisas_archive_finished_v1()'); return state('k-1'); })());

  // ---- Ejecución real por pg_cron ----
  sql(`insert into public.events (comedian, show, event_date, event_time, venue, slug) values ('R','S',(now() at time zone 'America/Santiago')::date - 2,'20:00','Sala','cron-real');`);
  sql(`select cron.alter_job((select jobid from cron.job where jobname='radarrisas-archive-expired-events'), schedule := '* * * * *')`);
  let ran = false; for (let i = 0; i < 40 && !ran; i++) { spawnSync('sleep', ['3']); ran = sql(`select count(*) from cron.job_run_details where status='succeeded'`) !== '0'; }
  check('pg_cron real ejecutó el comando nuevo con éxito', ran && state('cron-real'));
  sql(`select cron.alter_job((select jobid from cron.job where jobname='radarrisas-archive-expired-events'), schedule := '*/15 * * * *')`);
  check('frecuencia restaurada a */15 tras la prueba', JSON.parse(sql(JOB))[0].s === '*/15 * * * *');

  // ---- Reversión ----
  const dataBefore = sql(HASH); const archivedBefore = sql('select count(*) from public.events where archived_at is not null');
  psql('postgres', file(ROLLBACK));
  check('reversión: funciones, ACL, propietario y configuración idénticos a producción', sql(FP) === baseFp, process.env.DBG ? '\nBASE:\n' + baseDetail + '\nAHORA:\n' + sql(DETAIL) : '');
  check('reversión: trabajo original restaurado, uno solo', JSON.stringify(JSON.parse(sql(JOB))) === JSON.stringify(JSON.parse(baseJob)).replace(/"jobid":\d+,?/, ''), sql(JOB));
  check('reversión: función interna retirada', sql(`select count(*) from pg_proc where proname='radarrisas_archive_finished_v1'`) === '0');
  check('reversión: datos y archivados intactos', sql(HASH) === dataBefore && sql('select count(*) from public.events where archived_at is not null') === archivedBefore);
  // Reaplicar tras revertir funciona; reaplicar dos veces seguidas falla cerrado.
  psql('postgres', file(MIG));
  check('se puede reaplicar tras revertir', JSON.parse(sql(JOB))[0].s === '*/15 * * * *');
  check('reaplicar sin revertir falla cerrado (y no cambia el trabajo)', psql('postgres', file(MIG), true).status !== 0 && JSON.parse(sql(JOB)).length === 1);
  console.log(JSON.stringify({ network: 'none', pgCron: sql('select extversion from pg_extension where extname=\'pg_cron\''), checks: out.length, passed: out }, null, 1));
} finally { run(['rm', '-f', name], { allowFailure: true }); }
