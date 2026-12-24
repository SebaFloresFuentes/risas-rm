// Ensayo LOCAL (contenedores Supabase sin red) de los SQL y la máquina de estados del procedimiento P0 de staging
// (supabase/drafts/staging-application): A1 (pg_cron), A2a, A2b, A3, reversión, interrupciones, repeticiones y compuertas.
//   node scripts/test-staging-procedure-local.mjs <production.dump>
import { spawnSync, spawn } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const SAD = new URL('supabase/drafts/staging-application/', root).pathname;
const IMAGE = 'public.ecr.aws/supabase/postgres:17.12.0.000';
const dump = process.argv[2]; if (!dump) throw new Error('uso: <production.dump>');
const f = (p) => readFileSync(new URL(p, root), 'utf8');
const SA = (n) => f(`supabase/drafts/staging-application/${n}`);
const A = `radarrisas-p0a-${randomUUID().slice(0, 6)}`, B = `radarrisas-p0b-${randomUUID().slice(0, 6)}`;
const sh = (a, input) => spawnSync('docker', a, { encoding: 'utf8', input, maxBuffer: 1 << 29 });
const psql = (c, u, t, vars = {}) => sh(['exec', '-i', c, 'psql', '-v', 'ON_ERROR_STOP=1', ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`]), '-qAt', '-U', u, '-d', 'postgres'], t);
const ok = (c, t, u = 'postgres', vars = {}) => { const r = psql(c, u, t, vars); if (r.status !== 0) throw new Error(`SQL falló (${c}): ${r.stderr.slice(0, 900)}`); return r.stdout.trim(); };
const res = []; const check = (l, c, d = '') => { if (!c) throw new Error(`FALLÓ: ${l} ${String(d).slice(0, 900)}`); res.push(l); };
const wait = (c) => { for (let i = 0; i < 90; i++) { if (psql(c, 'postgres', 'select 1').status === 0) break; spawnSync('sleep', ['2']); } spawnSync('sleep', ['6']); };
const kv = (out) => Object.fromEntries(out.split('\n').filter(Boolean).map((l) => [l.split('|')[0], l.split('|').slice(1).join('|')]));
const lib = (fn, ...args) => spawnSync('bash', ['-c', `source "${SAD}p0-lib.sh"; ${fn} "$@"`, '_', ...args], { encoding: 'utf8' });
const jobState = (out) => lib('job_state', out).stdout.trim();
const archState = (out) => lib('archive_state', out).stdout.trim();
const gate = (fase, st) => lib('phase_gate', fase, st).status === 0;
const buildA2a = (mig = 'supabase/migrations/202612190001_archive_finished_cron.sql') => { const r = lib('build_a2a', new URL(mig, root).pathname, SAD.replace(/\/$/, '')); if (r.status !== 0) throw new Error(r.stderr); return r.stdout; };
const md5 = (s) => createHash('md5').update(s).digest('hex');
const pre = () => ok(A, SA('p0-preflight.sql'));
const st = () => archState(pre());
const eleg = () => { const k = kv(pre()); return { expected_n: k.archive_eligible_now, expected_md5: k.archive_eligible_md5 }; };
const a2b = (v = eleg()) => psql(A, 'postgres', SA('p0-a2b-run.sql'), v);
const a3 = (v = eleg()) => psql(A, 'postgres', SA('p0-a3-activate.sql'), v);
const same = (x, y, keys) => keys.every((k) => x[k] === y[k]);
const EDIT = ['fp_events_editorial', 'fp_candidates', 'fp_identity_links', 'fp_identity_syncs', 'fp_decisions', 'fp_config', 'fp_config_history'];
try {
  const L = (a) => `archive_job|7|*/15 * * * *|active=${a}|SELECT private.radarrisas_archive_finished_v1();`;
  check('job_state: active=false → paused; active=true → active', jobState(L('false')) === 'paused' && jobState(L('true')) === 'active');
  check('job_state: ausente, vacío, texto o valores inválidos → invalid', ['', '\n', 'error: x', L('maybe'), L(''), L('t'), L('falsey'), L('truex'), L('true').replace('*/15', '* *'), L('false').replace('v1()', 'v2()'), `${L('false')}\n${L('false')}`].every((o) => jobState(o) === 'invalid'));
  check('job_state: ignora líneas ajenas', jobState(`${L('true')}\ncron_jobs|1`) === 'active');
  // ---- compuertas por fase y estado (tabla completa) ----
  const need = { a1: ['S0'], a2a: ['S1'], a2b: ['S2'], a3: ['S3'], 'a3-observe': ['S4'], lock: ['S4'], register: ['S4'], 'revert-a2': ['S2', 'S3', 'S4', 'PREMATURE'] };
  const states = ['S0', 'S1', 'S2', 'S3', 'S4', 'PREMATURE', 'INCONSISTENT'];
  const bad = []; for (const [fase, okSt] of Object.entries(need)) for (const s of states) if (gate(fase, s) !== okSt.includes(s)) bad.push(`${fase}/${s}`);
  check('compuertas: cada fase solo se ejecuta en su estado (repetición y orden alterado rechazados; PREMATURE/INCONSISTENT nunca avanzan)', bad.length === 0, bad.join(','));
  // ---- clasificador de estados con sondas sintéticas ----
  const P = (o) => `archive_probe|cron=${o.cron ?? '1.6.4'}|jobs=${o.jobs ?? 1}|named=${o.named ?? 1}|registered=${o.reg ?? true}|fn=${o.fn ?? true}|marker=${o.marker ?? false}|runs_ok=0\n${o.job ?? L('false')}`;
  check('archive_state: S0..S4, PREMATURE e INCONSISTENT (migración aplicada pero no registrada, 2 jobs, sin job, sonda ausente)',
    archState(P({ cron: 'no', jobs: 'na', named: 'na', reg: false, fn: false, job: '' })) === 'S0' && archState(P({ jobs: 0, named: 0, reg: false, fn: false, job: '' })) === 'S1' && archState(P({})) === 'S2' && archState(P({ marker: true })) === 'S3'
    && archState(P({ marker: true, job: L('true') })) === 'S4' && archState(P({ job: L('true') })) === 'PREMATURE'
    && archState(P({ reg: false })) === 'INCONSISTENT' && archState(P({ jobs: 2 })) === 'INCONSISTENT' && archState(P({ jobs: 0, named: 0, job: '' })) === 'INCONSISTENT' && archState('') === 'INCONSISTENT' && archState(P({ marker: true, reg: false })) === 'INCONSISTENT');

  // ---- B: instancia SIN pg_cron instalado (como staging): A1 y reversión ----
  sh(['run', '-d', '--name', B, '--network', 'none', '-e', 'POSTGRES_PASSWORD=probe', IMAGE]); wait(B);
  check('A1: pg_cron 1.6.4 disponible y no instalada (estado de staging)', ok(B, `select (select default_version from pg_available_extensions where name='pg_cron')||'|'||(select count(*) from pg_extension where extname='pg_cron')`) === '1.6.4|0');
  ok(B, SA('p0-pgcron-enable.sql'));
  check('A1: habilitación correcta (esquema cron, 0 jobs, permisos)', ok(B, `select (to_regnamespace('cron') is not null)||'|'||(select count(*) from cron.job)||'|'||has_schema_privilege('postgres','cron','usage')`) === 'true|0|true');
  const again = psql(B, 'postgres', SA('p0-pgcron-enable.sql'));
  check('A1: repetir la fase se rechaza sin cambios', again.status !== 0 && /ya está instalada/.test(again.stderr));
  ok(B, SA('p0-pgcron-disable.sql'));
  check('A1: reversión elimina pg_cron', ok(B, `select (to_regnamespace('cron') is null)||'|'||(select count(*) from pg_extension where extname='pg_cron')`) === 'true|0');
  ok(B, SA('p0-pgcron-enable.sql')); ok(B, `select cron.schedule('otro','* * * * *','select 1')`);
  const dis = psql(B, 'postgres', SA('p0-pgcron-disable.sql'));
  check('A1: la reversión se niega si hay otros jobs', dis.status !== 0 && /otros jobs|Revertir antes/.test(dis.stderr));

  // ---- A: copia de producción + consolidada + D5-sync, pg_cron habilitado vía A1 ----
  sh(['run', '-d', '--name', A, '--network', 'none', '-e', 'POSTGRES_PASSWORD=probe', IMAGE]); wait(A);
  ok(A, `do $$ begin if not exists (select 1 from pg_roles where rolname='radarrisas_automation') then create role radarrisas_automation nologin; end if; end $$;
     grant radarrisas_automation to postgres with admin option; create schema if not exists supabase_migrations;
     create or replace function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
     create or replace function auth.uid() returns uuid language sql stable as $f$ select nullif(auth.jwt()->>'sub','')::uuid $f$;
     grant usage on schema auth to postgres;`, 'supabase_admin');
  sh(['cp', dump, `${A}:/tmp/p.dump`]); sh(['exec', A, 'pg_restore', '-U', 'postgres', '-d', 'postgres', '--no-owner', '--role=postgres', '/tmp/p.dump']);
  ok(A, `create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text, created_by text, idempotency_key text unique, rollback text[]); insert into supabase_migrations.schema_migrations(version,name) values ('202611240000','base'),('202611250001','x') on conflict do nothing; grant all on schema supabase_migrations to postgres; grant all on all tables in schema supabase_migrations to postgres;`, 'supabase_admin');
  ok(A, f('supabase/consolidated/202612080001_production_consolidation.sql'));
  ok(A, f('supabase/migrations/202612200002_identity_sync_d5_e02.sql'));
  ok(A, f('supabase/migrations/202612200001_engine_lock_v1.sql')); // solo para que el catálogo pueda evaluarse en todos los estados; el orden real lo fija la compuerta
  ok(A, `insert into public.events (comedian, show, event_date, event_time, venue, comuna, slug, verified, ticket_url) values
    ('P1','S','2026-12-10','20:00','V','Providencia','p0-a',true,'https://t.test/a'),('P2','S','2026-12-11','21:00','V','Providencia','p0-b',true,'https://t.test/b'),
    ('P3','S','2026-12-12','23:30','V','Providencia','p0-c',true,'https://t.test/c'),('P4','S','2999-01-01','20:00','V','Providencia','p0-d',true,'https://t.test/d');
    update public.events set archived_at = null where slug like 'p0-%';`);
  const base = pre(); const baseK = kv(base);
  check('estado S0 sin pg_cron (como staging hoy) y huella D5-sync 36 líneas', archState(base) === 'S0' && baseK.d5sync_fingerprint === '36|3d60a6666e5efcdedecae3124b07c65e', base.slice(0, 500));
  ok(A, `create extension if not exists pg_cron with schema pg_catalog; grant usage on schema cron to postgres; grant all privileges on all tables in schema cron to postgres;`, 'supabase_admin');
  check('estado S1 tras A1', st() === 'S1');
  const k0 = kv(pre()); const legacy0 = k0.fp_archive_legacy_defs; const N0 = Number(k0.archive_eligible_now);
  check('hay elegibles sintéticos para el primer ciclo (3)', N0 === 3);

  // ---- A2a: aplicación + job inactivo + registro, una transacción ----
  const a2aSql = buildA2a();
  check('A2a: el SQL generado contiene un único begin;/commit; con guardias, huellas, pausa, validación y registro dentro', (a2aSql.match(/^begin;$/gm) || []).length === 1 && (a2aSql.match(/^commit;$/gm) || []).length === 1 && /p0_snap_a/.test(a2aSql) && /p0_snap_b/.test(a2aSql) && /insert into supabase_migrations\.schema_migrations/.test(a2aSql) && a2aSql.indexOf('alter_job') < a2aSql.indexOf('insert into supabase_migrations') && a2aSql.trimEnd().endsWith('commit;'));
  // Interrupción/fallo ANTES del commit: nada queda
  const inj = a2aSql.replace(/\ncommit;\s*$/, "\ndo $$ begin raise exception 'interrupción simulada'; end $$;\ncommit;\n");
  const intr = psql(A, 'postgres', inj);
  check('A2a interrumpida antes del commit: no queda job, objetos ni registro (sigue S1)', intr.status !== 0 && st() === 'S1' && ok(A, 'select count(*) from cron.job') === '0');
  // Fallo de validación (cambia contenido durante la transacción) → todo revertido
  const tamper = a2aSql.replace(/(\n-- Registro SOLO aquí)/, "\n$1").replace('create temp table p0_snap_b', "update public.events set comedian = comedian || 'x' where slug = 'p0-a';\ncreate temp table p0_snap_b");
  const tr = psql(A, 'postgres', tamper);
  check('A2a: un cambio editorial dentro de la transacción la revierte (sin job, sin registro)', tr.status !== 0 && /cambió contenido/.test(tr.stderr) && st() === 'S1' && ok(A, `select comedian from public.events where slug='p0-a'`) === 'P1', tr.stderr);
  const a2aRun = ok(A, a2aSql);
  const k1 = kv(pre());
  check('A2a: aplicada ⇒ registrada ⇒ job único INACTIVO, sin ejecuciones, huellas de contenido y de archivado idénticas (estado S2)', st() === 'S2' && jobState(a2aRun) === 'paused' && ok(A, 'select count(*) from cron.job_run_details') === '0' && same(k1, k0, [...EDIT, 'fp_events_archive_state', 'fp_events_archive_table']));
  const rep = psql(A, 'postgres', a2aSql);
  check('A2a repetida por error: rechazada por el SQL (55000) y por la compuerta; el job sigue inactivo', rep.status !== 0 && /NO se repite/.test(rep.stderr) && st() === 'S2' && !gate('a2a', 'S2') && ok(A, 'select active::text from cron.job') === 'false');
  // Interrupción entre A2a y A2b = sesión nueva en S2; reanudable
  check('interrupción entre A2a y A2b: el estado es S2 en una sesión nueva; A2b y revert son las únicas fases admitidas', st() === 'S2' && gate('a2b', 'S2') && gate('revert-a2', 'S2') && !gate('a3', 'S2') && !gate('lock', 'S2'));

  // ---- job activo prematuramente ----
  ok(A, `select cron.alter_job((select jobid from cron.job), active := true)`);
  check('job activo sin A2b validada → estado PREMATURE; ninguna fase avanza salvo revert; el catálogo lo detecta', st() === 'PREMATURE' && !gate('a2b', 'PREMATURE') && !gate('a3', 'PREMATURE') && !gate('lock', 'PREMATURE') && /job activo solo con A2b validada[^\n]*\|ok\|false/.test(ok(A, SA('p0-catalogue-check.sql'))));
  const pa3 = a3(); check('A3 (SQL) también se niega con el job activo prematuramente/sin marca', pa3.status !== 0 && /A2b NO está validada/.test(pa3.stderr));
  ok(A, `select cron.alter_job((select jobid from cron.job), active := false)`);
  check('al pausar de nuevo vuelve a S2', st() === 'S2');

  // ---- A3 sin A2b validada ----
  const noA2b = a3(); check('intento de activar sin A2b validada: rechazado y el job sigue inactivo', noA2b.status !== 0 && /A2b NO está validada/.test(noA2b.stderr) && ok(A, 'select active::text from cron.job') === 'false' && st() === 'S2');

  // ---- A2b: verificaciones de seguridad ----
  const ev = eleg();
  check('A2b: n y md5 de elegibles coinciden con la fase «eligible»', ev.expected_n === '3' && /^[0-9a-f]{32}$/.test(ev.expected_md5));
  const w1 = a2b({ expected_n: '2', expected_md5: ev.expected_md5 }); const w2 = a2b({ expected_n: ev.expected_n, expected_md5: md5('otros') });
  check('A2b con n o md5 distintos de los revisados se detiene sin cambios', w1.status !== 0 && w2.status !== 0 && /elegibilidad cambió/.test(w1.stderr + w2.stderr) && st() === 'S2' && kv(pre()).fp_events_archive_state === k0.fp_events_archive_state);
  ok(A, `insert into public.events (comedian, show, event_date, event_time, venue, comuna, slug, verified, ticket_url) values ('P5','S','2026-12-01','20:00','V','Providencia','p0-e',true,'https://t.test/e'); update public.events set archived_at=null where slug='p0-e'`);
  const kE = kv(pre());
  const drift = a2b(ev);
  check('cambio de elegibilidad entre la revisión y A2b (nuevo evento elegible): se detiene sin archivar', drift.status !== 0 && /elegibilidad cambió/.test(drift.stderr) && kv(pre()).fp_events_archive_state === kE.fp_events_archive_state);
  const ev2 = eleg(); check('la nueva revisión incluye el evento adicional (4)', ev2.expected_n === '4');
  // Fallo del primer ciclo: trigger que rechaza archivar
  ok(A, `create function public.p0_fail() returns trigger language plpgsql as $f$ begin raise exception 'fallo simulado del primer ciclo'; end $f$; create trigger p0_fail_t before update on public.events for each row execute function public.p0_fail();`, 'supabase_admin');
  const fail = a2b(ev2);
  check('fallo del primer ciclo: transacción revertida, sin archivados, sin marca; sigue S2', fail.status !== 0 && /fallo simulado/.test(fail.stderr) && st() === 'S2' && kv(pre()).archive_marker === 'none' && kv(pre()).fp_events_archive_state === kE.fp_events_archive_state);
  ok(A, `drop trigger p0_fail_t on public.events; drop function public.p0_fail();`, 'supabase_admin');
  // Cambio editorial no autorizado durante el ciclo (trigger que toca candidatas)
  ok(A, `create function public.p0_touch() returns trigger language plpgsql as $f$ begin update public.event_candidates set editorial_notes = coalesce(editorial_notes,'') || 'x' where id = (select id from public.event_candidates limit 1); return new; end $f$; create trigger p0_touch_t after update on public.events for each row execute function public.p0_touch();`, 'supabase_admin');
  const touch = a2b(ev2);
  check('cambio no autorizado de candidatas durante el ciclo: A2b lo detecta y revierte', touch.status !== 0 && /cambió contenido[^\n]*candidates/.test(touch.stderr) && st() === 'S2' && same(kv(pre()), kE, EDIT), touch.stderr);
  ok(A, `drop trigger p0_touch_t on public.events; drop function public.p0_touch();`, 'supabase_admin');
  // Concurrencia: otra sesión escribe en events mientras A2b intenta bloquear -> falla por lock_timeout, sin cambios
  const hold = spawn('docker', ['exec', '-i', A, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres', '-d', 'postgres']);
  let holdErr = ''; hold.stderr.on('data', (d) => { holdErr += d; });
  hold.stdin.write(`begin;\nupdate public.events set updated_at = updated_at where id = (select id from public.events limit 1);\nselect pg_sleep(16);\nrollback;\n`); hold.stdin.end();
  for (let i = 0; i < 20 && ok(A, `select count(*) from pg_stat_activity where query like '%pg_sleep(16)%' and pid <> pg_backend_pid()`) === '0'; i++) spawnSync('sleep', ['1']);
  const contended = a2b(ev2);
  check('A2b con escritura concurrente sobre events: no obtiene el bloqueo (lock_timeout 5 s), falla sin cambios y sigue S2', contended.status !== 0 && /lock timeout|55P03/i.test(contended.stderr) && st() === 'S2' && same(kv(pre()), kE, EDIT) && kv(pre()).fp_events_archive_state === kE.fp_events_archive_state, JSON.stringify([holdErr, hold.exitCode, contended.status, contended.stderr, contended.stdout.slice(0,200), st()]));
  await new Promise((r) => (hold.exitCode !== null ? r() : hold.on('close', r)));
  const bodyBefore = ok(A, `select md5(prosrc)||'|'||proowner::regrole||'|'||coalesce(proacl::text,'-') from pg_proc where oid = 'private.radarrisas_archive_finished_v1(timestamptz)'::regprocedure`);
  const unarchBefore = Number(ok(A, `select count(*) from public.events where archived_at is null`));
  const good = a2b(ev2);
  const k3 = kv(pre());
  check('A2b correcta: archiva exactamente los 4 revisados, escribe la marca y deja el estado S3 con el job inactivo', good.status === 0 && /a2b\|archivados\|4/.test(good.stdout) && (good.stdout.match(/^a2b_id\|/gm) || []).length === 4 && st() === 'S3' && /^P0-A2B\|n=4\|ids_md5=/.test(k3.archive_marker) && ok(A, 'select active::text from cron.job') === 'false', good.stdout + good.stderr);
  check('A2b: solo cambió el estado de archivado; contenido editorial, candidatas, decisiones, vínculos, sincronizaciones, configuración e historial idénticos; no elegibles intactos', same(k3, kE, EDIT) && k3.fp_events_archive_state !== kE.fp_events_archive_state && Number(ok(A, `select count(*) from public.events where archived_at is null`)) === unarchBefore - 4);
  const bodyAfter = ok(A, `select md5(prosrc)||'|'||proowner::regrole||'|'||coalesce(proacl::text,'-') from pg_proc where oid = 'private.radarrisas_archive_finished_v1(timestamptz)'::regprocedure`);
  check('la marca P0-A2B solo es metadato: cuerpo, propietario y permisos de la función idénticos antes y después', bodyBefore === bodyAfter);
  const appRoles = ['anon', 'authenticated', 'service_role', 'radarrisas_automation'];
  const forged = appRoles.map((r) => psql(A, 'postgres', `set role ${r}; comment on function private.radarrisas_archive_finished_v1(timestamptz) is 'P0-A2B|n=0|ids_md5=x|utc=x';`));
  const forgedPrev = appRoles.map((r) => psql(A, 'postgres', `set role ${r}; select private.radarrisas_archive_finished_v1();`));
  check('ningún rol de aplicación puede escribir ni borrar la marca ni ejecutar la función', forged.every((x) => x.status !== 0) && forgedPrev.every((x) => x.status !== 0) && /^P0-A2B\|n=4/.test(kv(pre()).archive_marker), forged.map((x) => x.stderr).join(' ').slice(0, 300));
  const rep2 = a2b(); check('A2b repetida por error: rechazada (marca presente) y por la compuerta', rep2.status !== 0 && /ya fue ejecutada/.test(rep2.stderr) && !gate('a2b', 'S3') && st() === 'S3');

  // ---- A3 ----
  ok(A, `insert into public.events (comedian, show, event_date, event_time, venue, comuna, slug, verified, ticket_url) values ('P6','S','2026-12-02','20:00','V','Providencia','p0-f',true,'https://t.test/f'); update public.events set archived_at=null where slug='p0-f'`);
  const kF = kv(pre());
  const evStale = ev2; const a3drift = a3(evStale);
  check('A3 con elegibilidad distinta de la revisada (cambió tras A2b): rechazada sin activar', a3drift.status !== 0 && /elegibilidad cambió/.test(a3drift.stderr) && st() === 'S3');
  const a3ok = a3(); check('A3 correcta con la elegibilidad revisada: mismo job activo (estado S4)', a3ok.status === 0 && jobState(a3ok.stdout) === 'active' && st() === 'S4' && ok(A, 'select count(*) from cron.job') === '1', a3ok.stderr);
  const a3rep = a3(); check('A3 repetida: rechazada (job no inactivo / estado S4)', a3rep.status !== 0 && !gate('a3', 'S4'));
  check('catálogo real válido en S4 y el lock exige además una ejecución correcta observada (runs_ok)', /catalogue_ok\|true/.test(ok(A, SA('p0-catalogue-check.sql'))) && kv(pre()).archive_probe.includes('runs_ok='));

  // ---- Reversión segura ----
  const rbRaw = f('supabase/rollback/202612190001_archive_finished_cron_rollback.sql'); const mid = rbRaw.slice(rbRaw.indexOf('-- 2. Funciones como estaban'), rbRaw.indexOf('do $$ begin\n  if not exists (select 1 from cron.job where jobname'));
  check('reversión de staging: pasos 2–4 idénticos byte a byte al rollback de producción', f('supabase/drafts/staging-application/p0-a2-revert.sql').includes(mid) && mid.length > 1000);
  const archivedBefore = ok(A, `select count(*) from public.events where archived_at is not null`);
  const fpBefore = kv(pre());
  ok(A, SA('p0-a2-revert.sql'));
  const k4 = kv(pre());
  const dbg = JSON.stringify({ st: st(), same: k4.fp_archive_legacy_defs === legacy0 && k4.archive_legacy_acl === 'archive_expired_events={postgres=X/postgres,service_role=X/postgres};radarrisas_archive_expired_events_v1={postgres=X/postgres,radarrisas_automation=X/postgres};radarrisas_archive_finished_performances_v2={postgres=X/postgres,radarrisas_automation=X/postgres}', marker: k4.archive_marker, reg: ok(A, `select string_agg(version, ',') from supabase_migrations.schema_migrations`).includes('202612190001'), jobs: ok(A, 'select count(*) from cron.job') });
  check('revert-a2 desde S4: vuelve a S1, definiciones heredadas idénticas a las originales y ACL documentada (postgres+service_role / automatización), registro y marca eliminados, 0 jobs', st() === 'S1' && k4.fp_archive_legacy_defs === legacy0 && k4.archive_legacy_acl === 'archive_expired_events={postgres=X/postgres,service_role=X/postgres};radarrisas_archive_expired_events_v1={postgres=X/postgres,radarrisas_automation=X/postgres};radarrisas_archive_finished_performances_v2={postgres=X/postgres,radarrisas_automation=X/postgres}' && k4.archive_marker === 'none' && !ok(A, `select string_agg(version, ',') from supabase_migrations.schema_migrations`).includes('202612190001') && ok(A, 'select count(*) from cron.job') === '0', dbg);
  check('revert-a2 no desarchiva ni toca contenido editorial', ok(A, `select count(*) from public.events where archived_at is not null`) === archivedBefore && same(k4, fpBefore, [...EDIT, 'fp_events_archive_state']));
  const revTwice = psql(A, 'postgres', SA('p0-a2-revert.sql')); check('revert-a2 repetida: rechazada (no está registrada)', revTwice.status !== 0 && /no está registrada/.test(revTwice.stderr) && st() === 'S1');
  // Re-aplicación tras revertir y reversión desde S2 y S3
  ok(A, buildA2a()); check('tras revertir, A2a puede repetirse limpiamente (S2)', st() === 'S2');
  ok(A, SA('p0-a2-revert.sql')); check('revert-a2 desde S2 → S1', st() === 'S1');
  ok(A, buildA2a()); const e3 = eleg(); check('A2b tras reversión (elegibles actuales) → S3', a2b(e3).status === 0 && st() === 'S3');
  ok(A, SA('p0-a2-revert.sql')); check('revert-a2 desde S3 → S1 (la marca desaparece con la función)', st() === 'S1' && kv(pre()).archive_marker === 'none');
  // Secuencia limpia final: sin cambios editoriales en todo el recorrido
  ok(A, buildA2a()); ok(A, SA('p0-a2-revert.sql'));
  check('tras toda la secuencia y reversiones: contenido editorial, candidatas, decisiones, vínculos, sincronizaciones y motor intactos', same(kv(pre()), kF, EDIT) && kv(pre()).engine.startsWith('MANUAL|false|{}'));
  console.log(`OK: ${res.length} comprobaciones`); for (const r of res) console.log(' -', r);
} catch (e) { console.error(String(e.message).slice(0, 3000)); console.error(`(${res.length} previas correctas)`); process.exitCode = 1; }
finally { sh(['rm', '-f', A]); sh(['rm', '-f', B]); }
