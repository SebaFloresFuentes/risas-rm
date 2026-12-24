// Ensayo LOCAL de p0-backup-verify.sh y p0-backup-rehearse.sh con un respaldo sintético "tipo staging" (copia de producción + consolidada + D5-sync).
// p0-backup.sh (remoto, solo lectura) NO se ejecuta aquí: solo se prueban sus guardias de no-op.
//   node scripts/test-staging-backup-local.mjs <production.dump>
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, chmodSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const root = new URL('../', import.meta.url); const SA = new URL('supabase/drafts/staging-application/', root).pathname;
const IMAGE = 'public.ecr.aws/supabase/postgres:17.12.0.000'; const dump = process.argv[2]; if (!dump) throw new Error('uso: <production.dump>');
const f = (p) => readFileSync(new URL(p, root), 'utf8'); const C = `radarrisas-bk-${randomUUID().slice(0, 6)}`;
const sh = (a, o = {}) => spawnSync('docker', a, { encoding: 'utf8', maxBuffer: 1 << 29, ...o });
const q = (t, u = 'postgres') => { const r = sh(['exec', '-i', C, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', u, '-d', 'postgres'], { input: t }); if (r.status !== 0) throw new Error(r.stderr.slice(0, 600)); return r.stdout.trim(); };
const res = []; const check = (l, c, d = '') => { if (!c) throw new Error(`FALLÓ: ${l} ${String(d).slice(0, 800)}`); res.push(l); };
const bash = (a, env = {}) => spawnSync('bash', a, { encoding: 'utf8', env: { ...process.env, ...env } });
const D = mkdtempSync(join(tmpdir(), 'p0bk-'));
try {
  sh(['run', '-d', '--name', C, '--network', 'none', '-e', 'POSTGRES_PASSWORD=probe', IMAGE]);
  for (let i = 0; i < 90; i++) { if (sh(['exec', C, 'pg_isready', '-U', 'postgres']).status === 0) break; spawnSync('sleep', ['2']); } spawnSync('sleep', ['6']);
  q(`do $$ begin if not exists (select 1 from pg_roles where rolname='radarrisas_automation') then create role radarrisas_automation nologin; end if; end $$;
     grant radarrisas_automation to postgres with admin option; create schema if not exists supabase_migrations; grant all on schema supabase_migrations to postgres;
     create or replace function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
     create or replace function auth.uid() returns uuid language sql stable as $f$ select nullif(auth.jwt()->>'sub','')::uuid $f$; grant usage on schema auth to postgres;`, 'supabase_admin');
  sh(['cp', dump, `${C}:/tmp/p.dump`]); sh(['exec', C, 'pg_restore', '-U', 'postgres', '-d', 'postgres', '--no-owner', '--role=postgres', '/tmp/p.dump']);
  q(`create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text, created_by text, idempotency_key text unique, rollback text[]); insert into supabase_migrations.schema_migrations(version,name) values ('202611240000','base') on conflict do nothing; grant all on all tables in schema supabase_migrations to postgres;`, 'supabase_admin');
  q(f('supabase/consolidated/202612080001_production_consolidation.sql')); q(f('supabase/migrations/202612200002_identity_sync_d5_e02.sql'));
  q(`insert into auth.users (id, aud, role) values (gen_random_uuid(),'authenticated','authenticated')`, 'supabase_admin');
  // Respaldo sintético con el MISMO contrato que p0-backup.sh (mismos argumentos de volcado y archivos)
  const lib = readFileSync(join(SA, 'p0-lib.sh'), 'utf8'); const args = lib.match(/P0_DUMP_ARGS=\((.*)\)/)[1].split(/\s+/);
  const dr = sh(['exec', C, 'pg_dump', '-U', 'postgres', '-d', 'postgres', ...args, '-f', '/tmp/staging.dump']); check('volcado con los argumentos del contrato', dr.status === 0, dr.stderr);
  sh(['cp', `${C}:/tmp/staging.dump`, join(D, 'staging.dump')]);
  writeFileSync(join(D, 'auth-user-ids.csv'), q('copy (select id from auth.users order by id) to stdout csv', 'supabase_admin') + '\n');
  writeFileSync(join(D, 'roles.txt'), q("select rolname||'|login='||rolcanlogin from pg_roles where rolname !~ '^pg_' order by 1") + '\n');
  copyFileSync(join(SA, 'p0-preflight.sql'), join(D, 'p0-preflight.sql'));
  const pre = q(f('supabase/drafts/staging-application/p0-preflight.sql')); writeFileSync(join(D, 'preflight-before.txt'), pre + '\n'); writeFileSync(join(D, 'preflight-after.txt'), pre + '\n');
  writeFileSync(join(D, 'toc.txt'), sh(['exec', C, 'pg_restore', '--list', '/tmp/staging.dump']).stdout); writeFileSync(join(D, 'MANIFEST.txt'), 'commit=prueba\nproyecto=local\n');
  const sums = () => spawnSync('bash', ['-c', `cd "${D}" && shasum -a 256 staging.dump auth-user-ids.csv roles.txt preflight-before.txt preflight-after.txt toc.txt MANIFEST.txt p0-preflight.sql > SHA256SUMS`]); sums(); chmodSync(D, 0o700);
  const v = bash([join(SA, 'p0-backup-verify.sh'), D], { P0_NO_DOCKER: '1', P0_ENGINE_REV: '1' });
  check('verify: respaldo íntegro → INTEGRIDAD OK', v.status === 0 && /INTEGRIDAD OK/.test(v.stdout), v.stdout + v.stderr);
  const bad = join(D, 'copia-corrupta'); spawnSync('bash', ['-c', `cp -R "${D}" "${bad}"; chmod 700 "${bad}"; printf 'x' >> "${bad}/staging.dump"`]);
  const v2 = bash([join(SA, 'p0-backup-verify.sh'), bad], { P0_NO_DOCKER: '1', P0_ENGINE_REV: '1' });
  check('verify: volcado alterado → SHA-256 no coincide y falla', v2.status !== 0 && /SHA-256 no coincide/.test(v2.stdout), v2.stdout);
  const bad2 = join(D, 'copia-motor'); spawnSync('bash', ['-c', `cp -R "${D}" "${bad2}"; chmod 700 "${bad2}"; sed -i '' 's/rev1$/rev55/' "${bad2}/preflight-before.txt" "${bad2}/preflight-after.txt"; cd "${bad2}" && shasum -a 256 staging.dump auth-user-ids.csv roles.txt preflight-before.txt preflight-after.txt toc.txt MANIFEST.txt p0-preflight.sql > SHA256SUMS`]);
  const v3 = bash([join(SA, 'p0-backup-verify.sh'), bad2], { P0_NO_DOCKER: '1', P0_ENGINE_REV: '1' });
  check('verify: motor distinto de rev54 → falla', v3.status !== 0 && /motor distinto/.test(v3.stdout), v3.stdout);
  const bad3 = join(D, 'copia-csv'); spawnSync('bash', ['-c', `cp -R "${D}" "${bad3}"; chmod 700 "${bad3}"; echo 'x@y.z,hash' >> "${bad3}/auth-user-ids.csv"; cd "${bad3}" && shasum -a 256 staging.dump auth-user-ids.csv roles.txt preflight-before.txt preflight-after.txt toc.txt MANIFEST.txt p0-preflight.sql > SHA256SUMS`]);
  const v4 = bash([join(SA, 'p0-backup-verify.sh'), bad3], { P0_NO_DOCKER: '1', P0_ENGINE_REV: '1' });
  check('verify: un CSV con columnas extra (p. ej. correo/hash) se rechaza', v4.status !== 0 && /distinto de UUID/.test(v4.stdout), v4.stdout);
  check('verify: confirma funciones heredadas en el volcado y ausencia de datos de auth', /función heredada archive_expired_events en el volcado/.test(v.stdout) && /NO contiene datos del esquema auth/.test(v.stdout), v.stdout);
  const r = bash([join(SA, 'p0-backup-rehearse.sh'), D, '--ensayar-cadena'], { P0_NO_DOCKER: '1', P0_ENGINE_REV: '1' });
  check('rehearse: restauración local con huellas idénticas + cadena P0 completa', r.status === 0 && /ENSAYO DE RESTAURACIÓN OK/.test(r.stdout) && /OK catálogo real válido/.test(r.stdout) && /OK registro de 202612200002/.test(r.stdout), r.stdout + r.stderr);
  const noauth = bash([join(SA, 'p0-backup.sh'), 'abc1234']); check('p0-backup.sh sin autorización no hace nada', noauth.status === 1 && /Sin autorización/.test(noauth.stdout));
  console.log(`OK: ${res.length} comprobaciones`); for (const x of res) console.log(' -', x); console.log(r.stdout);
} catch (e) { console.error(String(e.message).slice(0, 3000)); console.error(`(${res.length} previas correctas)`); process.exitCode = 1; }
finally { sh(['rm', '-f', C]); rmSync(D, { recursive: true, force: true }); }
