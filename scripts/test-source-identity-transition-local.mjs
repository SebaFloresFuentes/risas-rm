// Prueba local de la transición de identidades D5 en un PostgreSQL aislado
// (Docker sin red). Nunca conecta con Supabase.
//
//   node scripts/test-source-identity-transition-local.mjs
//   RADARRISAS_IDENTITY_FULL_CHAIN=true node scripts/test-source-identity-transition-local.mjs
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const name = `radarrisas-identity-test-${randomUUID().slice(0, 8)}`;
const run = (args, { input, allowFailure = false } = {}) => {
  const r = spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0 && !allowFailure) throw new Error(`docker ${args[0]} falló: ${(r.stderr || r.stdout || '').slice(0, 3000)}`);
  return r;
};
const psqlArgs = ['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres'];
const sql = (text, opts) => run(psqlArgs, { input: text, ...opts }).stdout.trim();
const apply = path => sql(readFileSync(new URL(path, root), 'utf8'));
const sqlAsync = text => new Promise((resolve, reject) => {
  const child = spawn('docker', psqlArgs);
  let out = '', err = '';
  child.stdout.on('data', d => { out += d; });
  child.stderr.on('data', d => { err += d; });
  child.on('close', code => code === 0 ? resolve(out.trim()) : reject(new Error(err.slice(0, 2000))));
  child.stdin.end(text);
});
const automation = body => `begin;
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation","sub":"00000000-0000-4000-8000-0000000000a1"}', true);
${body}
commit;`;
const ingest = (payload, sleep = 0) => automation(`select public.radarrisas_ingest_source_candidate_v2('${JSON.stringify(payload)}'::jsonb, true)::text; select pg_sleep(${sleep});`);

const chain = readdirSync(new URL('supabase/migrations/', root))
  .filter(f => f >= '202611250001' && f <= (process.env.RADARRISAS_IDENTITY_FULL_CHAIN === 'true' ? '202612019999' : '202612010001_automatic_publication_engine.sql')).sort();
const target = 'supabase/migrations/202612070002_source_identity_transition.sql';
let started = false;
try {
  run(['run', '--detach', '--name', name, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17-alpine']);
  started = true;
  let ok = 0;
  for (let i = 0; i < 60 && ok < 3; i++) {
    ok = run(['exec', name, 'pg_isready', '-U', 'postgres'], { allowFailure: true }).status === 0 ? ok + 1 : 0;
    await new Promise(r => setTimeout(r, 500));
  }
  if (ok < 3) throw new Error('PostgreSQL local no disponible');
  apply('supabase/tests/fixtures/production-base.sql');
  for (const file of chain) apply(`supabase/migrations/${file}`);
  apply(target);
  const output = apply('supabase/tests/database/source-identity-transition.sql');
  if (!output.includes('source-identity-transition: ok')) throw new Error('Las pruebas SQL no terminaron');

  // Concurrencia 1: dos ejecuciones vinculan a la vez la misma candidata heredada.
  sql(`insert into public.event_candidates (id, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key)
    values ('00000000-0000-4000-8000-0000000000f1', '2027-02-01', '21:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/c-1', 'https://comedypass.online/tienda/c-1', 'pending', 'Concurrencia', 'url|https://comedypass.online/tienda/c-1|2027-02-01|21:00');`);
  const linkPayload = { source_namespace: 'comedy pass', source_id: 'C1', source_id_verified: true, ticket_provider: 'Comedy Pass', event_date: '2027-02-01', event_time: '21:00', ticket_url: 'https://comedypass.online/tienda/c-1', source_url: 'https://comedypass.online/tienda/c-1', legacy_key: 'url|https://comedypass.online/tienda/c-1|2027-02-01|21:00', region_status: 'rm', original_title: 'C1' };
  const linked = await Promise.all([sqlAsync(ingest(linkPayload, 1.5)), sqlAsync(ingest(linkPayload, 0))]);
  const linkedIds = linked.map(o => JSON.parse(o.split('\n').find(l => l.includes('"status"'))).id);
  if (new Set(linkedIds).size !== 1 || linkedIds[0] !== '00000000-0000-4000-8000-0000000000f1') throw new Error(`Concurrencia de vínculo: ${linked}`);
  if (sql(`select count(*) from public.event_candidate_identity_links where source_record_id = 'C1'`) !== '1') throw new Error('Concurrencia: vínculos duplicados');

  // Concurrencia 2: dos ejecuciones insertan a la vez una función nueva.
  const freshPayload = { ...linkPayload, source_id: 'C2', event_date: '2027-02-08', ticket_url: 'https://comedypass.online/tienda/c-2', source_url: 'https://comedypass.online/tienda/c-2', legacy_key: 'url|https://comedypass.online/tienda/c-2|2027-02-08|21:00' };
  const fresh = await Promise.all([sqlAsync(ingest(freshPayload, 1.5)), sqlAsync(ingest(freshPayload, 0))]);
  const statuses = fresh.map(o => JSON.parse(o.split('\n').find(l => l.includes('"status"'))).status).sort();
  if (JSON.stringify(statuses) !== JSON.stringify(['existing_candidate', 'inserted'])) throw new Error(`Concurrencia de inserción: ${statuses}`);
  if (sql(`select count(*) from public.event_candidates where private.radarrisas_legacy_url_v1(ticket_url) = 'https://comedypass.online/tienda/c-2'`) !== '1') throw new Error('Concurrencia: candidata duplicada');

  // Concurrencia 3: la ingesta heredada por URL compite con la transición.
  sql(`insert into public.event_candidates (id, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, discovery_key)
    values ('00000000-0000-4000-8000-0000000000f3', '2027-02-15', '21:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/c-3', 'https://comedypass.online/tienda/c-3', 'pending', 'url|https://comedypass.online/tienda/c-3|2027-02-15|21:00');`);
  const c3 = { ...linkPayload, source_id: 'C3', event_date: '2027-02-15', ticket_url: 'https://comedypass.online/tienda/c-3', source_url: 'https://comedypass.online/tienda/c-3', legacy_key: 'url|https://comedypass.online/tienda/c-3|2027-02-15|21:00' };
  await Promise.all([sqlAsync(ingest(c3, 1)), sqlAsync(ingest(c3, 0)), sqlAsync(ingest(c3, 0.5))]);
  if (sql(`select count(*) from public.event_candidates where ticket_url = 'https://comedypass.online/tienda/c-3'`) !== '1') throw new Error('Concurrencia 3: duplicado');

  // La migración no es reaplicable sobre sí misma (falla cerrada).
  const rerun = run(psqlArgs, { input: readFileSync(new URL(target, root), 'utf8'), allowFailure: true });
  if (rerun.status === 0) throw new Error('La migración se reaplicó sin error');
  console.log(JSON.stringify({ network: 'none', baseMigrations: chain.length, migration: target, sqlTests: 'ok', concurrency: { link: 'single', insert: statuses, mixed: 'single' }, rerunRejected: true }));
} finally {
  if (started) run(['rm', '-f', name], { allowFailure: true });
}
