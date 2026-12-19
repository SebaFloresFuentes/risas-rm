// Ensayo LOCAL (contenedores Supabase sin red) de los SQL del procedimiento P0 de staging (supabase/drafts/staging-application).
//   node scripts/test-staging-procedure-local.mjs <production.dump>
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const IMAGE = 'public.ecr.aws/supabase/postgres:17.12.0.000';
const dump = process.argv[2]; if (!dump) throw new Error('uso: <production.dump>');
const f = (p) => readFileSync(new URL(p, root), 'utf8');
const SA = (n) => f(`supabase/drafts/staging-application/${n}`);
const A = `radarrisas-p0a-${randomUUID().slice(0, 6)}`, B = `radarrisas-p0b-${randomUUID().slice(0, 6)}`;
const sh = (a, input) => spawnSync('docker', a, { encoding: 'utf8', input, maxBuffer: 1 << 29 });
const psql = (c, u, t, extra = []) => sh(['exec', '-i', c, 'psql', '-v', 'ON_ERROR_STOP=1', ...extra, '-qAt', '-U', u, '-d', 'postgres'], t);
const ok = (c, t, u = 'postgres', extra = []) => { const r = psql(c, u, t, extra); if (r.status !== 0) throw new Error(`SQL falló (${c}): ${r.stderr.slice(0, 900)}`); return r.stdout.trim(); };
const res = []; const check = (l, c, d = '') => { if (!c) throw new Error(`FALLÓ: ${l} ${String(d).slice(0, 700)}`); res.push(l); };
const wait = (c) => { for (let i = 0; i < 90; i++) { if (psql(c, 'postgres', 'select 1').status === 0) break; spawnSync('sleep', ['2']); } spawnSync('sleep', ['6']); };
const jobState = (out) => spawnSync('bash', ['-c', 'source "$1"; job_state "$2"', '_', new URL('supabase/drafts/staging-application/p0-lib.sh', root).pathname, out], { encoding: 'utf8' }).stdout.trim();
const kv = (out) => Object.fromEntries(out.split('\n').filter(Boolean).map((l) => [l.split('|')[0], l.split('|').slice(1).join('|')]));
try {
  const L = (a) => `archive_job|7|*/15 * * * *|active=${a}|SELECT private.radarrisas_archive_finished_v1();`;
  check('job_state: active=false → paused', jobState(L('false')) === 'paused');
  check('job_state: active=true → active (no se confunde con false)', jobState(L('true')) === 'active');
  check('job_state: respuesta ausente o vacía → invalid', jobState('') === 'invalid' && jobState('\n\n') === 'invalid');
  check('job_state: respuesta inválida (valor, texto, cronograma o comando distintos) → invalid', ['active=maybe', 'active=', 'active=t', 'active=falsey', 'active=truex'].every((a) => jobState(L(a)) === 'invalid') && jobState('error: algo') === 'invalid' && jobState(L('true').replace('*/15', '* *')) === 'invalid' && jobState(L('false').replace('v1()', 'v2()')) === 'invalid');
  check('job_state: dos jobs o líneas duplicadas → invalid', jobState(`${L('false')}\n${L('false')}`) === 'invalid');
  check('job_state: ignora líneas ajenas (cron_jobs, últimas ejecuciones)', jobState(`${L('true')}\ncron_jobs|1\ncron_last_runs|ninguna`) === 'active');
  // ---- B: instancia SIN pg_cron instalado (como staging): habilitar y revertir ----
  sh(['run', '-d', '--name', B, '--network', 'none', '-e', 'POSTGRES_PASSWORD=probe', IMAGE]); wait(B);
  check('B: pg_cron disponible 1.6.4 y no instalado (estado de staging)', ok(B, `select (select default_version from pg_available_extensions where name='pg_cron')||'|'||(select count(*) from pg_extension where extname='pg_cron')`) === '1.6.4|0');
  ok(B, SA('p0-pgcron-enable.sql'));
  check('B: habilitación correcta: esquema cron, 0 jobs, permisos del propietario', ok(B, `select (to_regnamespace('cron') is not null)||'|'||(select count(*) from cron.job)||'|'||has_schema_privilege('postgres','cron','usage')`) === 'true|0|true');
  const again = psql(B, 'postgres', SA('p0-pgcron-enable.sql'));
  check('B: repetir la habilitación se rechaza (55000) sin cambios', again.status !== 0 && /ya está instalada/.test(again.stderr));
  ok(B, SA('p0-pgcron-disable.sql'));
  check('B: reversión: pg_cron eliminada y sin esquema cron', ok(B, `select (to_regnamespace('cron') is null)||'|'||(select count(*) from pg_extension where extname='pg_cron')`) === 'true|0');
  ok(B, SA('p0-pgcron-enable.sql')); ok(B, `select cron.schedule('otro','* * * * *','select 1')`);
  const dis = psql(B, 'postgres', SA('p0-pgcron-disable.sql'));
  check('B: la reversión se detiene si hay otros jobs', dis.status !== 0 && /otros jobs|Revertir antes/.test(dis.stderr) === true);

  // ---- A: copia de producción + cadena; ensayo del archivado controlado ----
  sh(['run', '-d', '--name', A, '--network', 'none', '-e', 'POSTGRES_PASSWORD=probe', IMAGE]); wait(A);
  ok(A, `do $$ begin if not exists (select 1 from pg_roles where rolname='radarrisas_automation') then create role radarrisas_automation nologin; end if; end $$;
     grant radarrisas_automation to postgres with admin option; create schema if not exists supabase_migrations;
     create or replace function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
     create or replace function auth.uid() returns uuid language sql stable as $f$ select nullif(auth.jwt()->>'sub','')::uuid $f$;
     grant usage on schema auth to postgres; create extension if not exists pg_cron;`, 'supabase_admin');
  sh(['cp', dump, `${A}:/tmp/p.dump`]); sh(['exec', A, 'pg_restore', '-U', 'postgres', '-d', 'postgres', '--no-owner', '--role=postgres', '/tmp/p.dump']);
  ok(A, `create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text, created_by text, idempotency_key text unique, rollback text[]); insert into supabase_migrations.schema_migrations(version,name) values ('202611240000','base'),('202611250001','x') on conflict do nothing; grant all on schema supabase_migrations to postgres; grant all on all tables in schema supabase_migrations to postgres;`, 'supabase_admin');
  ok(A, f('supabase/consolidated/202612080001_production_consolidation.sql'));
  ok(A, f('supabase/migrations/202612200002_identity_sync_d5_e02.sql')); // staging ya tiene D5-sync/E0.2
  // eventos sintéticos: 3 terminados hace más de 120 min y 1 futuro
  ok(A, `insert into public.events (comedian, show, event_date, event_time, venue, comuna, slug, verified, ticket_url) values
    ('P1','S','2026-12-10','20:00','V','Providencia','p0-a',true,'https://t.test/a'),('P2','S','2026-12-11','21:00','V','Providencia','p0-b',true,'https://t.test/b'),
    ('P3','S','2026-12-12','23:30','V','Providencia','p0-c',true,'https://t.test/c'),('P4','S','2999-01-01','20:00','V','Providencia','p0-d',true,'https://t.test/d');
    update public.events set archived_at = null where slug like 'p0-%';`);
  const pre = kv(ok(A, SA('p0-preflight.sql')));
  const expected = Number(pre.archive_eligible_now);
  check('A: la huella D5-sync/E0.2 del preflight == 36 líneas / 3d60a666… (la que exige p0-staging.sh)', pre.d5sync_fingerprint === '36|3d60a6666e5efcdedecae3124b07c65e', pre.d5sync_fingerprint);
  check('A: preflight de solo lectura entrega las huellas y el estado de pg_cron', ['fp_events_editorial', 'fp_events_archive_state', 'fp_candidates', 'fp_decisions', 'fp_config', 'd5sync_fingerprint', 'cron_schema', 'archive_eligible_now'].every((k) => k in pre) && pre.pg_cron_installed !== 'no' && pre.engine.startsWith('MANUAL|false|{}'), JSON.stringify(pre).slice(0, 400));
  check('A: la consulta de elegibles coincide con el conteo del preflight', ok(A, SA('p0-eligible-events.sql')).split('\n').filter(Boolean).length === expected);
  // La migración y la pausa van en UNA transacción (como p0-staging.sh): el job se confirma ya inactivo.
  const mig = f('supabase/migrations/202612190001_archive_finished_cron.sql').trimEnd().split('\n');
  check('A: la migración termina en un único commit; final', mig.at(-1) === 'commit;' && mig.filter((l) => l === 'commit;').length === 1);
  const applyPaused = [...mig.slice(0, -1), SA('p0-archive-pause.sql'), 'commit;'].join('\n');
  const applyOut = ok(A, applyPaused);
  check('A: tras el commit el job existe una sola vez, ya inactivo y sin ejecuciones previas', ok(A, `select count(*)||'|'||bool_or(active)::text from cron.job`) === '1|false' && ok(A, 'select count(*) from cron.job_run_details') === '0');
  check('A: job_state(salida de la aplicación) = paused', jobState(applyOut) === 'paused', applyOut.slice(-300));
  // Fallo antes del commit: no queda ningún job (transacción única)
  const failTxn = psql(A, 'postgres', [...mig.slice(0, -1), "do $$ begin raise exception 'simulado'; end $$;", 'commit;'].join('\n'));
  check('A: un fallo dentro de la transacción no deja job creado ni cambiado', failTxn.status !== 0 && ok(A, 'select count(*) from cron.job') === '1');
  const post1 = kv(ok(A, SA('p0-preflight.sql')));
  check('A: aplicar 202612190001 no archiva nada (huellas de contenido y de archivado idénticas)', post1.fp_events_editorial === pre.fp_events_editorial && post1.fp_events_archive_state === pre.fp_events_archive_state);
  const bad = psql(A, 'postgres', SA('p0-archive-first-run.sql'), ['-v', `expected=${expected + 1}`]);
  check('A: con un esperado distinto el primer ciclo aborta y no archiva nada', bad.status !== 0 && /se esperaban/.test(bad.stderr) && kv(ok(A, SA('p0-preflight.sql'))).fp_events_archive_state === pre.fp_events_archive_state, bad.stderr.slice(0, 200));
  ok(A, SA('p0-archive-first-run.sql'), 'postgres', ['-v', `expected=${expected}`]);
  const post2 = kv(ok(A, SA('p0-preflight.sql')));
  check(`A: primer ciclo manual archiva exactamente ${expected}; el contenido editorial no cambia; cambia solo el estado de archivado`, post2.fp_events_editorial === pre.fp_events_editorial && post2.fp_events_archive_state !== pre.fp_events_archive_state && post2.archive_eligible_now === '0');
  check('A: candidatas, decisiones, vínculos, sincronizaciones, configuración e historial idénticos', ['fp_candidates', 'fp_decisions', 'fp_identity_links', 'fp_identity_syncs', 'fp_config', 'fp_config_history'].every((k) => post2[k] === pre[k]));
  const act = ok(A, SA('p0-archive-activate.sql'));
  check('A: el mismo job se reactiva; sigue habiendo 1 job; job_state = active', jobState(act) === 'active' && /cron_jobs\|1/.test(act));
  ok(A, f('supabase/migrations/202612200001_engine_lock_v1.sql'));
  ok(A, `insert into supabase_migrations.schema_migrations(version,name) select '202612190001','archive_finished_cron' where false`);
  ok(A, SA('p0-register-version.sql'), 'postgres', ['-v', 'ver=202612190001', '-v', 'nm=archive_finished_cron']);
  check('A: registro de versión correcto y repetirlo se rechaza', ok(A, `select count(*) from supabase_migrations.schema_migrations where version='202612190001'`) === '1' && psql(A, 'postgres', SA('p0-register-version.sql'), ['-v', 'ver=202612190001', '-v', 'nm=x']).status !== 0);
  const cat = ok(A, SA('p0-catalogue-check.sql'));
  check('A: comprobación del catálogo real: todas las comprobaciones correctas tras la secuencia completa', /catalogue_ok\|true/.test(cat), cat);
  const catBad = ok(A, `begin; alter table public.automatic_publishing_config disable trigger radarrisas_engine_lock_config_row_v1; ${f('supabase/drafts/staging-application/p0-catalogue-check.sql')} rollback`, 'supabase_admin');
  check('A: el catálogo detecta un disparador del cerrojo desactivado', /catalogue_ok\|false/.test(catBad) && /cerrojo: 6 disparadores ENABLE ALWAYS\|ok\|false/.test(catBad), catBad.slice(0, 300));
  const catJob = ok(A, `begin; select cron.schedule('radarrisas-otro','* * * * *','select 1'); ${f('supabase/drafts/staging-application/p0-catalogue-check.sql')} rollback`, 'postgres');
  check('A: el catálogo detecta un job extra o duplicado de pg_cron', /catalogue_ok\|false/.test(catJob) && /exactamente 1 job[^\n]*\|ok\|false/.test(catJob), catJob.slice(0, 300));
  check('A: motor MANUAL|false|{} y cerrojo ok tras la secuencia', kv(ok(A, SA('p0-preflight.sql'))).engine.startsWith('MANUAL|false|{}') && ok(A, `select (select released from private.radarrisas_engine_lock_v1)::text`) === 'false');
  console.log(`OK: ${res.length} comprobaciones`); for (const r of res) console.log(' -', r);
} catch (e) { console.error(String(e.message).slice(0, 2500)); console.error(`(${res.length} previas correctas)`); process.exitCode = 1; }
finally { sh(['rm', '-f', A]); sh(['rm', '-f', B]); }
