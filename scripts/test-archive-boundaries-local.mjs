// Línea B: límites del archivado por hora, hora nula, cambios de fecha, concurrencia y contraste con el sitio.
// PostgreSQL aislado en Docker SIN red; nunca conecta con Supabase.
//   node scripts/test-archive-boundaries-local.mjs
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { isPerformanceFinished } from '../lib/performance-schedule.mjs';

const root = new URL('../', import.meta.url);
const TARGETS = ['202612070003_archive_finished_performances.sql', '202612070004_public_archived_event_page.sql'];
const production = JSON.parse(readFileSync(new URL('supabase/production-migrations.json', root), 'utf8')).applied.filter((f) => f !== '202611240000_production_public_schema.sql');
const all = readdirSync(new URL('supabase/migrations/', root)).filter((f) => f.endsWith('.sql')).sort();
const CHAINS = { production, staging: all.filter((f) => f >= '202611250001' && f < TARGETS[0]) };

function runChain(label, chain, tz) {
  const name = `radarrisas-archive-b-${randomUUID().slice(0, 8)}`;
  const run = (args, { input, allowFailure = false } = {}) => {
    const r = spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 32 * 1024 * 1024 });
    if (r.status !== 0 && !allowFailure) throw new Error(`[${label}] docker ${args[0]} falló: ${(r.stderr || r.stdout || '').slice(0, 3000)}`);
    return r;
  };
  const psqlArgs = ['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres'];
  const sql = (text) => run(psqlArgs, { input: text }).stdout.trim();
  const apply = (path) => sql(readFileSync(new URL(path, root), 'utf8'));
  let started = false;
  return (async () => {
    try {
      run(['run', '--detach', '--name', name, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-e', `TZ=${tz}`, '-e', `PGTZ=${tz}`, 'postgres:17-alpine']);
      started = true;
      let ok = 0;
      for (let i = 0; i < 60 && ok < 3; i++) { ok = run(['exec', name, 'pg_isready', '-U', 'postgres'], { allowFailure: true }).status === 0 ? ok + 1 : 0; spawnSync('sleep', ['0.5']); }
      if (ok < 3) throw new Error('PostgreSQL local no disponible');
      apply('supabase/tests/fixtures/production-base.sql');
      for (const f of [...chain, ...TARGETS]) apply(`supabase/migrations/${f}`);
      const out = apply('supabase/tests/database/archive-finished-boundaries.sql');
      if (!out.includes('archive-boundaries: ok')) throw new Error(`[${label}] pruebas SQL incompletas: ${out.slice(0, 500)}`);
      // Contraste con el sitio: mismo instante de la base, misma decisión.
      const now = new Date(out.split('\n').find((l) => l.startsWith('NOW|')).slice(4));
      const rows = out.split('\n').filter((l) => l.startsWith('ROW|')).map((l) => l.slice(4).split('|'));
      // El sitio trabaja a precisión de minuto (las horas reales son HH:MM); los casos con segundos o microsegundos solo prueban a la base.
      const minuteRows = rows.filter(([, , time]) => !time || /^\d{2}:\d{2}(:00(\.0+)?)?$/.test(time));
      const diffs = minuteRows.filter(([, date, time, archived]) => isPerformanceFinished({ event_date: date, event_time: time || null }, now) !== (archived === 'true')).map((r) => r[0]);
      if (diffs.length) throw new Error(`[${label}] el sitio y la base discrepan en: ${diffs.join(', ')}`);

      // Coexistencia con la v1 heredada (pg_cron horario en producción [I]): comparación de predicados a las 00:05 (Santiago).
      // v1 archiva toda función con fecha anterior a hoy; v2 espera 120 min tras el inicio.
      const pred = sql(`select (event_date < (ts at time zone 'America/Santiago')::date)::text || '|' ||
                          ((((event_date + event_time) at time zone 'America/Santiago') + interval '120 minutes') <= ts)::text
                        from (values (date '2026-12-19', time '23:30', timestamptz '2026-12-20 00:05:00-03')) v(event_date, event_time, ts)`);
      if (pred !== 'true|false') throw new Error(`[${label}] predicados v1/v2 inesperados: ${pred}`);
      // Concurrencia: 4 sesiones simultáneas sobre 400 funciones finalizadas.
      sql(`insert into public.events (id, comedian, show, event_date, event_time, venue, comuna, slug, verified, ticket_url)
           select gen_random_uuid(), 'K' || g, 'Show K', date '2026-01-01' + (g % 200), time '20:00', 'Sala K' || g, 'Providencia', 'k-' || g, true, 'u' from generate_series(1, 400) g;`);
      const before = sql(`select count(*) || '|' || md5(string_agg(md5((to_jsonb(e) - 'archived_at' - 'updated_at')::text), '' order by id)) from public.events e`);
      const call = `begin; set local role radarrisas_automation; select set_config('request.jwt.claims','{"role":"radarrisas_automation","sub":"00000000-0000-4000-8000-0000000000b2"}',true) \\g /dev/null
        select public.radarrisas_archive_finished_performances_v2(); commit;`;
      const results = await Promise.all([1, 2, 3, 4].map(() => new Promise((resolve) => {
        const p = spawn('docker', psqlArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
        let stdout = '', stderr = '';
        p.stdout.on('data', (d) => { stdout += d; }); p.stderr.on('data', (d) => { stderr += d; });
        p.on('close', (code) => resolve({ code, stdout: stdout.trim(), stderr }));
        p.stdin.end(call);
      })));
      if (results.some((r) => r.code !== 0)) throw new Error(`[${label}] error en una sesión concurrente: ${results.map((r) => r.stderr).join(' ').slice(0, 600)}`);
      const total = results.reduce((s, r) => s + Number(r.stdout.split('\n').filter((l) => /^\d+$/.test(l)).pop()), 0);
      const after = sql(`select count(*) || '|' || md5(string_agg(md5((to_jsonb(e) - 'archived_at' - 'updated_at')::text), '' order by id)) from public.events e`);
      const pending = Number(sql(`select count(*) from public.events where archived_at is null`));
      if (pending !== 0) throw new Error(`[${label}] quedaron ${pending} sin archivar`);
      if (before !== after) throw new Error(`[${label}] la concurrencia alteró datos ajenos al archivado`);
      const stamps = Number(sql(`select count(distinct archived_at) from public.events where slug like 'k-%'`));
      // Cada fila se archiva una sola vez: la suma de las 4 sesiones es exactamente 400 (sin doble conteo ni pérdidas).
      if (total !== 400) throw new Error(`[${label}] suma concurrente ${total} ≠ 400`);
      return { chain: label, tz, boundaries: 'ok', legacyV1VsV2At0005: pred, siteDbAgree: minuteRows.length, subMinuteDbOnly: rows.length - minuteRows.length, concurrent: { sessions: 4, archivedTotal: total, distinctArchiveInstants: stamps } };
    } finally { if (started) run(['rm', '-f', name], { allowFailure: true }); }
  })();
}

const results = [];
for (const [label, chain] of Object.entries(CHAINS)) for (const tz of ['UTC', 'America/Santiago']) results.push(await runChain(label, chain, tz));
console.log(JSON.stringify({ network: 'none', results }, null, 2));
