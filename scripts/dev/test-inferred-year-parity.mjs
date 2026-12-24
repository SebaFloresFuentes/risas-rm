// Paridad JS↔SQL del año inferido (borrador supabase/drafts/inferred_year_next_occurrence.sql
// frente a hypothesizeDate). PostgreSQL 17 en Docker SIN RED; nunca conecta con Supabase.
//   node scripts/dev/test-inferred-year-parity.mjs
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { hypothesizeDate } from '../lib/date-hypothesis.mjs';

const root = new URL('../../', import.meta.url);
// Instantes UTC que cubren fin de año, bisiestos, medianoche local y cambios de horario de Chile.
const instants = [
  '2026-12-31T02:59:00Z', '2026-12-31T03:00:00Z', '2027-01-01T02:59:59Z', '2027-01-01T03:00:00Z',
  '2026-12-07T17:50:00Z', '2026-02-28T12:00:00Z', '2027-02-28T12:00:00Z', '2028-02-28T12:00:00Z', '2028-03-01T03:30:00Z',
  '2026-04-05T02:59:00Z', '2026-04-05T03:30:00Z', '2026-09-06T03:59:00Z', '2026-09-06T04:30:00Z', '2026-06-15T23:59:00Z',
];
const days = [];
for (let m = 1; m <= 12; m += 1) for (const d of [1, 15, 28, 29, 30, 31]) days.push([d, m]);
days.push([0, 5], [32, 1], [10, 13]);
const cases = [];
for (const at of instants) for (const [d, m] of days) {
  const js = hypothesizeDate({ day: d, month: m, currentListing: true }, new Date(at));
  cases.push({ at, d, m, expected: js.status === 'inferred' ? js.date : null });
}
const name = `radarrisas-year-parity-${randomUUID().slice(0, 8)}`;
const run = (args, input) => spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 16 * 1024 * 1024 });
if (run(['run', '-d', '--name', name, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-e', 'TZ=UTC', 'postgres:17-alpine']).status !== 0) throw new Error('docker');
try {
  for (let i = 0, ok = 0; ok < 3; i += 1) { if (i > 60) throw new Error('sin PostgreSQL'); ok = run(['exec', name, 'pg_isready', '-U', 'postgres']).status === 0 ? ok + 1 : 0; spawnSync('sleep', ['0.5']); }
  const psql = (sql) => { const r = run(['exec', '-i', name, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres'], sql); if (r.status) throw new Error(r.stderr); return r.stdout.trim(); };
  psql('create role anon; create role authenticated; create role service_role;');
  psql(readFileSync(new URL('supabase/drafts/inferred_year_next_occurrence.sql', root), 'utf8'));
  const values = cases.map((c, i) => `(${i}, ${c.d}, ${c.m}, '${c.at}'::timestamptz)`).join(',');
  const out = psql(`select i||'|'||coalesce(public.radarrisas_next_occurrence_date_v1(d, m, at)::text, 'null') from (values ${values}) v(i, d, m, at) order by i;`).split('\n');
  const mismatches = out.map((l) => l.split('|')).filter(([i, got]) => got !== String(cases[Number(i)].expected));
  if (mismatches.length || out.length !== cases.length) {
    console.error(mismatches.slice(0, 10).map(([i, got]) => ({ ...cases[Number(i)], got })));
    throw new Error(`paridad: ${mismatches.length} diferencias de ${cases.length}`);
  }
  // Una función de hoy (Santiago) nunca se mueve al año siguiente.
  const today = psql("select public.radarrisas_next_occurrence_date_v1(7, 12, '2026-12-08T02:30:00Z') = date '2026-12-07'");
  if (today !== 't') throw new Error('una función de hoy se movió de año');
  console.log(JSON.stringify({ network: 'none', cases: cases.length, parity: 'identical', todayStaysToday: true }));
} finally {
  run(['rm', '-f', name]);
}
