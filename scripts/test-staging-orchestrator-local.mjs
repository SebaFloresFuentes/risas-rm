// Ensayo LOCAL del ORQUESTADOR p0-staging.sh (guardias, compuertas, variables de elegibilidad y evidencia) contra un contenedor local:
// un «docker» simulado redirige psql a un contenedor Supabase sin red; «security» y «gh» están simulados. HOME es temporal.
// No se conecta a staging ni lee credenciales reales.   node scripts/test-staging-orchestrator-local.mjs <production.dump>
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, chmodSync, rmSync, readdirSync, cpSync, existsSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
const root = new URL('../', import.meta.url).pathname;
const IMAGE = 'public.ecr.aws/supabase/postgres:17.12.0.000'; const dump = process.argv[2]; if (!dump) throw new Error('uso: <production.dump>');
const f = (p) => readFileSync(join(root, p), 'utf8'); const C = `radarrisas-orq-${randomUUID().slice(0, 6)}`;
const sh = (a, o = {}) => spawnSync('docker', a, { encoding: 'utf8', maxBuffer: 1 << 29, ...o });
const q = (t, u = 'postgres') => { const r = sh(['exec', '-i', C, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', u, '-d', 'postgres'], { input: t }); if (r.status !== 0) throw new Error(r.stderr.slice(0, 700)); return r.stdout.trim(); };
const res = []; const check = (l, c, d = '') => { if (!c) throw new Error(`FALLÓ: ${l} ${String(d).slice(0, 1200)}`); res.push(l); };
const T = mkdtempSync(join(tmpdir(), 'p0orq-')); const HOME = join(T, 'home'); const REPO = join(T, 'repo'); const BIN = join(T, 'bin');
const realDocker = spawnSync('bash', ['-c', 'command -v docker'], { encoding: 'utf8' }).stdout.trim();
try {
  // Repositorio temporal limpio con la rama y el contenido del procedimiento
  mkdirSync(HOME, { recursive: true }); mkdirSync(BIN);
  mkdirSync(join(REPO, 'supabase/drafts/d5-identity-sync'), { recursive: true }); mkdirSync(join(REPO, 'supabase/migrations'), { recursive: true });
  cpSync(join(root, 'supabase/drafts/staging-application'), join(REPO, 'supabase/drafts/staging-application'), { recursive: true });
  cpSync(join(root, 'supabase/drafts/d5-identity-sync/reconcile'), join(REPO, 'supabase/drafts/d5-identity-sync/reconcile'), { recursive: true });
  for (const m of ['202612190001_archive_finished_cron.sql', '202612200001_engine_lock_v1.sql']) copyFileSync(join(root, 'supabase/migrations', m), join(REPO, 'supabase/migrations', m));
  const git = (...a) => spawnSync('git', ['-C', REPO, ...a], { encoding: 'utf8' });
  git('init', '-q', '-b', 'local/integracion-conjunta'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'test');
  const HASH = git('rev-parse', 'HEAD').stdout.trim();
  const caDir = join(HOME, 'RadarRisas-backups/staging/c3-v1-20261206-160821'); mkdirSync(caDir, { recursive: true });
  copyFileSync(join(homedir(), 'RadarRisas-backups/staging/c3-v1-20261206-160821/supabase-ca.crt'), join(caDir, 'supabase-ca.crt'));
  // Simulaciones
  writeFileSync(join(BIN, 'security'), '#!/bin/bash\necho contrasena-simulada\n'); writeFileSync(join(BIN, 'gh'), '#!/bin/bash\nexit 0\n');
  writeFileSync(join(BIN, 'docker'), `#!/bin/bash
[ "$1" = run ] || exec "${realDocker}" "$@"
args=("$@"); W=""; i=0; while [ $i -lt $# ]; do [ "\${args[$i]}" = "-v" ] && case "\${args[$((i+1))]}" in *:/work) W="\${args[$((i+1))]%:/work}";; esac; i=$((i+1)); done
p=0; for ((i=0;i<$#;i++)); do [ "\${args[$i]}" = psql ] && p=$i && break; done
[ $p -gt 0 ] || { echo "docker simulado: solo psql" >&2; exit 9; }
vars=(); file=""; i=$((p+2)); while [ $i -lt $# ]; do case "\${args[$i]}" in -v) vars+=(-v "\${args[$((i+1))]}"); i=$((i+1));; -f) file="\${args[$((i+1))]}"; i=$((i+1));; esac; i=$((i+1)); done
file="\${file/#\\/work\\//$W/}"
U=postgres; case "$file" in *p0-pgcron-enable.sql) U=supabase_admin;; esac   # en el servidor real postgres puede crear la extensión; en el contenedor local no
exec "${realDocker}" exec -i "$SHIM_CONTAINER" psql -v ON_ERROR_STOP=1 -qAt -U "$U" -d postgres "\${vars[@]}" < "$file"
`); for (const b of ['security', 'gh', 'docker']) chmodSync(join(BIN, b), 0o755);
  // Contenedor tipo staging
  sh(['run', '-d', '--name', C, '--network', 'none', '-e', 'POSTGRES_PASSWORD=probe', IMAGE]);
  for (let i = 0; i < 90; i++) { if (sh(['exec', C, 'pg_isready', '-U', 'postgres']).status === 0) break; spawnSync('sleep', ['2']); } spawnSync('sleep', ['6']);
  q(`do $$ begin if not exists (select 1 from pg_roles where rolname='radarrisas_automation') then create role radarrisas_automation nologin; end if; end $$; grant radarrisas_automation to postgres with admin option; create schema if not exists supabase_migrations;
     create or replace function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$; create or replace function auth.uid() returns uuid language sql stable as $f$ select nullif(auth.jwt()->>'sub','')::uuid $f$; grant usage on schema auth to postgres;`, 'supabase_admin');
  sh(['cp', dump, `${C}:/tmp/p.dump`]); sh(['exec', C, 'pg_restore', '-U', 'postgres', '-d', 'postgres', '--no-owner', '--role=postgres', '/tmp/p.dump']);
  q(`create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text, created_by text, idempotency_key text unique, rollback text[]); grant all on schema supabase_migrations to postgres; grant all on all tables in schema supabase_migrations to postgres;
     insert into supabase_migrations.schema_migrations(version,name) values ('202612070003','x'),('20261213013840','x') on conflict do nothing;`, 'supabase_admin');
  q(f('supabase/consolidated/202612080001_production_consolidation.sql')); q(f('supabase/migrations/202612200002_identity_sync_d5_e02.sql'));
  q(`set session_replication_role = replica; update public.automatic_publishing_config set revision = 54; set session_replication_role = origin;
     insert into public.events (comedian, show, event_date, event_time, venue, comuna, slug, verified, ticket_url) values ('P1','S','2026-12-10','20:00','V','Providencia','o-a',true,'https://t.test/a'),('P2','S','2026-12-11','21:00','V','Providencia','o-b',true,'https://t.test/b'); update public.events set archived_at=null where slug like 'o-%';`, 'supabase_admin');
  const run = (fase, env = {}, user = 'postgres') => spawnSync('bash', [...(process.env.DEBUG_ORQ ? ['-x'] : []), join(REPO, 'supabase/drafts/staging-application/p0-staging.sh'), fase, HASH], { encoding: 'utf8', env: { ...process.env, HOME, PATH: `${BIN}:${process.env.PATH}`, P0_WT: REPO, SHIM_CONTAINER: C, SHIM_USER: user, ...env } });
  const AUT = { P0_AUTORIZADO: 'si-autorizado-por-el-propietario' };
  const out = (r) => r.stdout + (process.env.DEBUG_ORQ ? r.stderr.split('\n').slice(-12).join('\n') : r.stderr);
  const nodir = () => readdirSync(join(HOME, 'RadarRisas-backups/staging')).filter((d) => d.startsWith('p0-'));
  let r = run('a1'); check('sin P0_AUTORIZADO una fase de escritura no hace nada (ni crea evidencia)', r.status === 1 && /Sin autorización/.test(out(r)) && nodir().length === 0);
  r = run('preflight'); check('preflight (solo lectura) funciona y clasifica S0', r.status === 0 && /Estado del archivado: S0/.test(out(r)), out(r));
  r = run('a2a', AUT); check('A2a fuera de orden (S0) rechazada por la compuerta antes de escribir', r.status !== 0 && /COMPUERTA/.test(out(r)) && q(`select to_regclass('cron.job') is null`) === 't', out(r));
  r = run('a1', AUT); check('A1: pg_cron habilitada → S1', r.status === 0 && /A1 OK: estado S1/.test(out(r)), out(r));
  r = run('a1', AUT); check('A1 repetida: rechazada por la compuerta (S1)', r.status !== 0 && /COMPUERTA/.test(out(r)));
  r = run('eligible'); const mN = /P0_ELEGIBLES_N=(\d+) P0_ELEGIBLES_MD5=([0-9a-f]{32})/.exec(out(r)); check('eligible entrega N y md5 para A2b/A3', r.status === 0 && mN && mN[1] === '2' || (mN && Number(mN[1]) >= 2), out(r));
  r = run('a2b', { ...AUT, P0_ELEGIBLES_N: mN[1], P0_ELEGIBLES_MD5: mN[2] }); check('A2b antes de A2a: rechazada por la compuerta (S1)', r.status !== 0 && /COMPUERTA/.test(out(r)));
  r = run('a2a', AUT); check('A2a: migración aplicada, registrada y job inactivo (S2)', r.status === 0 && /A2a OK[^\n]*INACTIVO \(S2\)/.test(out(r)), out(r));
  r = run('a2a', AUT); check('A2a repetida: rechazada por la compuerta (S2)', r.status !== 0 && /COMPUERTA/.test(out(r)));
  r = run('a3', { ...AUT, P0_ELEGIBLES_N: mN[1], P0_ELEGIBLES_MD5: mN[2] }); check('A3 sin A2b validada: rechazada por la compuerta; job sigue inactivo', r.status !== 0 && /COMPUERTA/.test(out(r)) && q('select active::text from cron.job') === 'false');
  r = run('a2b', AUT); check('A2b sin P0_ELEGIBLES_*: rechazada antes de escribir', r.status !== 0 && /Falta P0_ELEGIBLES/.test(out(r)));
  r = run('a2b', { ...AUT, P0_ELEGIBLES_N: '99', P0_ELEGIBLES_MD5: mN[2] }); check('A2b con elegibilidad distinta de la revisada: rechazada antes de escribir', r.status !== 0 && /difiere de la revisada/.test(out(r)));
  q(`select cron.alter_job((select jobid from cron.job), active := true)`, 'supabase_admin');
  r = run('a2b', { ...AUT, P0_ELEGIBLES_N: mN[1], P0_ELEGIBLES_MD5: mN[2] }); check('job activo prematuramente (PREMATURE): A2b rechazada', r.status !== 0 && /PREMATURE/.test(out(r)));
  q(`select cron.alter_job((select jobid from cron.job), active := false)`, 'supabase_admin');
  r = run('a2b', { ...AUT, P0_ELEGIBLES_N: mN[1], P0_ELEGIBLES_MD5: mN[2] }); check('A2b correcta (S3) con evidencia de los ids archivados', r.status === 0 && /A2b OK/.test(out(r)), out(r));
  const ev = nodir().filter((d) => d.startsWith('p0-a2b-') && existsSync(join(HOME, 'RadarRisas-backups/staging', d, 'a2b.txt'))).map((d) => readFileSync(join(HOME, 'RadarRisas-backups/staging', d, 'a2b.txt'), 'utf8')).join('');
  check('la evidencia de A2b lista los ids archivados y la marca', (ev.match(/^a2b_id\|/gm) || []).length === Number(mN[1]) && /a2b_marca\|P0-A2B/.test(ev));
  r = run('a2b', { ...AUT, P0_ELEGIBLES_N: '0', P0_ELEGIBLES_MD5: 'd41d8cd98f00b204e9800998ecf8427e' }); check('A2b repetida: rechazada por la compuerta (S3)', r.status !== 0 && /COMPUERTA/.test(out(r)));
  r = run('lock', AUT); check('cerrojo antes de A3: rechazado por la compuerta (S3)', r.status !== 0 && /COMPUERTA/.test(out(r)));
  r = run('a3', AUT); check('A3 sin P0_ELEGIBLES_*: rechazada', r.status !== 0 && /Falta P0_ELEGIBLES/.test(out(r)));
  const e2 = /P0_ELEGIBLES_N=(\d+) P0_ELEGIBLES_MD5=([0-9a-f]{32})/.exec(out(run('eligible')));
  r = run('a3', { ...AUT, P0_ELEGIBLES_N: e2[1], P0_ELEGIBLES_MD5: e2[2] }); check('A3 correcta: el mismo job queda activo (S4)', r.status === 0 && /A3 OK/.test(out(r)) && q('select count(*)::text||bool_and(active)::text from cron.job') === '1true', out(r));
  r = run('a3', { ...AUT, P0_ELEGIBLES_N: e2[1], P0_ELEGIBLES_MD5: e2[2] }); check('A3 repetida: rechazada por la compuerta (S4)', r.status !== 0 && /COMPUERTA/.test(out(r)));
  r = run('a3-observe'); check('a3-observe sin ejecuciones correctas: sale con código 2 y pide repetir', r.status === 2 && /Aún no hay ejecuciones/.test(out(r)), out(r));
  r = run('lock', AUT); check('cerrojo sin ejecución correcta observada del job: rechazado', r.status !== 0 && /sin ejecuciones correctas|no tiene ejecuciones correctas/.test(out(r)));
  q(`insert into cron.job_run_details (jobid, runid, job_pid, database, username, command, status, return_message, start_time, end_time) select jobid, (select coalesce(max(runid),0)+1 from cron.job_run_details), 1, 'postgres', 'postgres', command, 'succeeded', '1 row', now(), now() from cron.job`, 'supabase_admin');
  r = run('a3-observe'); check('a3-observe con una ejecución correcta: OK y contenido editorial intacto', r.status === 0 && /Observación OK: 1/.test(out(r)), out(r));
  r = run('lock', AUT); check('cerrojo tras observar la ejecución: aplicado con catálogo válido y registrado', r.status === 0 && /Cerrojo aplicado y registrado/.test(out(r)) && q(`select count(*) from supabase_migrations.schema_migrations where version in ('202612190001','202612200001')`) === '2', out(r));
  r = run('revert-a2', AUT); check('revert-a2 (S4) revierte a S1 sin tocar contenido editorial ni desarchivar', r.status === 0 && /Reversión OK: estado S1/.test(out(r)) && q('select count(*) from cron.job') === '0', out(r));
  check('no se escribió ninguna credencial en la evidencia', !nodir().some((d) => readdirSync(join(HOME, 'RadarRisas-backups/staging', d)).some((x) => /contrasena-simulada/.test(readFileSync(join(HOME, 'RadarRisas-backups/staging', d, x), 'utf8')))));
  console.log(`OK: ${res.length} comprobaciones`); for (const x of res) console.log(' -', x);
} catch (e) { console.error(String(e.message).slice(0, 3500)); console.error(`(${res.length} previas correctas)`); process.exitCode = 1; }
finally { sh(['rm', '-f', C]); rmSync(T, { recursive: true, force: true }); }
