// Prueba local de la migración de sugerencias de enriquecimiento en un
// PostgreSQL aislado (Docker sin red). Nunca conecta con Supabase.
//
//   node scripts/test-candidate-enrichment-local.mjs
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const name = `radarrisas-enrichment-test-${randomUUID().slice(0, 8)}`;
const run = (args, { input, allowFailure = false } = {}) => {
  const r = spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0 && !allowFailure) throw new Error(`docker ${args[0]} falló: ${(r.stderr || r.stdout || '').slice(0, 2000)}`);
  return r;
};
const apply = (path) => run(['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres'], { input: readFileSync(new URL(path, root), 'utf8') }).stdout.trim();

// Base de producción reducida y la cadena de migraciones validada en local
// hasta el motor de publicación; luego la migración nueva y sus pruebas.
const chain = readdirSync(new URL('supabase/migrations/', root)).filter(f => f >= '202611250001' && f <= (process.env.RADARRISAS_ENRICHMENT_FULL_CHAIN === 'true' ? '202612019999' : '202612010001_automatic_publication_engine.sql')).sort();
const target = 'supabase/migrations/202612070001_candidate_enrichment_suggestions.sql';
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
  const output = apply('supabase/tests/database/candidate-enrichment.sql');
  if (!output.includes('candidate-enrichment: ok')) throw new Error('Las pruebas SQL no terminaron');
  // La migración no es reaplicable sobre sí misma (falla cerrada).
  const rerun = run(['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres'], { input: readFileSync(new URL(target, root), 'utf8'), allowFailure: true });
  if (rerun.status === 0) throw new Error('La migración se reaplicó sin error');
  console.log(JSON.stringify({ network: 'none', baseMigrations: chain.length, migration: target, sqlTests: 'ok', rerunRejected: true }));
} finally {
  if (started) run(['rm', '-f', name], { allowFailure: true });
}
