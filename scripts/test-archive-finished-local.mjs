// Ensayo de las migraciones E (202612070003 archivado por hora y 202612070004
// ficha pública archivada) en PostgreSQL aislado (Docker sin red). Nunca
// conecta con Supabase. Ejecuta la cadena productiva (fixture + 202611250001–5)
// y la cadena completa de staging.
//
//   node scripts/test-archive-finished-local.mjs
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { santiagoInstant } from '../lib/performance-schedule.mjs';

const root = new URL('../', import.meta.url);
const TARGETS = ['202612070003_archive_finished_performances.sql', '202612070004_public_archived_event_page.sql'];
const all = readdirSync(new URL('supabase/migrations/', root)).filter((f) => f.endsWith('.sql')).sort();
const production = JSON.parse(readFileSync(new URL('supabase/production-migrations.json', root), 'utf8')).applied
  .filter((f) => f !== '202611240000_production_public_schema.sql');
const CHAINS = {
  production,
  staging: all.filter((f) => f >= '202611250001' && f < TARGETS[0]),
};

// Instantes locales de prueba en torno a los cambios de horario de Chile 2026
// (retroceso el 05-04 a las 00:00 y salto el 06-09 a las 00:00).
const DST = [['2026-04-04', '22:30'], ['2026-04-04', '23:30'], ['2026-04-05', '00:30'], ['2026-04-05', '23:00'],
  ['2026-09-05', '23:30'], ['2026-09-06', '00:00'], ['2026-09-06', '00:30'], ['2026-09-06', '01:00'], ['2026-12-31', '23:00']];

function runChain(label, chain) {
  const name = `radarrisas-archive-test-${randomUUID().slice(0, 8)}`;
  const run = (args, { input, allowFailure = false } = {}) => {
    const r = spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 16 * 1024 * 1024 });
    if (r.status !== 0 && !allowFailure) throw new Error(`[${label}] docker ${args[0]} falló: ${(r.stderr || r.stdout || '').slice(0, 3000)}`);
    return r;
  };
  const psql = ['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres'];
  const sql = (text, opts) => run(psql, { input: text, ...opts }).stdout.trim();
  const apply = (path) => sql(readFileSync(new URL(path, root), 'utf8'));
  let started = false;
  try {
    run(['run', '--detach', '--name', name, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-e', 'TZ=UTC', 'postgres:17-alpine']);
    started = true;
    let ok = 0;
    for (let i = 0; i < 60 && ok < 3; i++) {
      ok = run(['exec', name, 'pg_isready', '-U', 'postgres'], { allowFailure: true }).status === 0 ? ok + 1 : 0;
      spawnSync('sleep', ['0.5']);
    }
    if (ok < 3) throw new Error('PostgreSQL local no disponible');
    apply('supabase/tests/fixtures/production-base.sql');
    for (const file of chain) apply(`supabase/migrations/${file}`);
    const before = sql("select md5(string_agg(p.oid::regprocedure::text || pg_get_functiondef(p.oid), '' order by 1)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')");
    for (const file of TARGETS) apply(`supabase/migrations/${file}`);
    // Aditivas: las funciones previas no cambian.
    const after = sql(`select md5(string_agg(p.oid::regprocedure::text || pg_get_functiondef(p.oid), '' order by 1)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.proname not in ('radarrisas_archive_finished_performances_v2', 'radarrisas_public_event_v1')`);
    if (before !== after) throw new Error(`[${label}] las migraciones modificaron funciones existentes`);
    const out = apply('supabase/tests/database/archive-finished-performances.sql');
    if (!out.includes('archive-finished: ok')) throw new Error(`[${label}] pruebas SQL incompletas: ${out}`);
    // Cambio de horario: la conversión de la base coincide con el helper del sitio.
    const rows = sql(DST.map(([d, t]) => `select extract(epoch from (('${d}'::date + '${t}'::time) at time zone 'America/Santiago'))::bigint;`).join('\n')).split('\n');
    const dst = DST.map(([d, t], i) => ({ local: `${d} ${t}`, db: Number(rows[i]) * 1000, js: santiagoInstant(d, t).getTime() }));
    const mismatch = dst.filter((r) => r.db !== r.js);
    if (mismatch.length) throw new Error(`[${label}] DST distinto entre PostgreSQL y el helper: ${JSON.stringify(mismatch)}`);
    // Ninguna migración se reaplica (falla cerrada).
    for (const file of TARGETS) {
      if (run(psql, { input: readFileSync(new URL(`supabase/migrations/${file}`, root), 'utf8'), allowFailure: true }).status === 0) {
        throw new Error(`[${label}] ${file} se reaplicó sin error`);
      }
    }
    return { chain: label, baseMigrations: chain.length, sqlTests: 'ok', additive: true, dstCases: dst.length, rerunRejected: true };
  } finally {
    if (started) run(['rm', '-f', name], { allowFailure: true });
  }
}

const results = Object.entries(CHAINS).map(([label, chain]) => runChain(label, chain));
console.log(JSON.stringify({ network: 'none', targets: TARGETS, results }, null, 2));
