// Simulación de solo lectura: qué sugerencias de enriquecimiento recibirían las
// candidatas pendientes existentes con los datos de una ejecución nueva. No
// conecta con Supabase ni escribe en la base.
//
//   node scripts/simulate-candidate-enrichment.mjs <carpeta existente> <carpeta nueva> [--json]
//
// <carpeta existente> es un artefacto anterior (supabase-sync-plan.json) usado
// como aproximación de lo ya ingerido, o contiene pending-candidates.json: una
// exportación de solo lectura con filas {id, review_status, archived_at,
// discovery_key, source_namespace, source_record_id, source_event_date,
// source_event_time, comedian, show, venue, venue_address, comuna, ticket_url}.
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { planEnrichment } from './lib/candidate-enrichment.mjs';
import { eventIdentity } from './lib/event-normalization.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const dirs = args.filter(a => a !== '--json').map(d => resolve(d));
if (dirs.length !== 2) {
  console.error('Uso: node scripts/simulate-candidate-enrichment.mjs <carpeta existente> <carpeta nueva> [--json]');
  process.exit(2);
}
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const slot = c => `${c.source_url ?? ''}|${c.event_date ?? ''}|${String(c.event_time ?? '').slice(0, 5)}`;

async function existingRows(dir) {
  const exported = join(dir, 'pending-candidates.json');
  if (existsSync(exported)) {
    const rows = await readJson(exported);
    if (!Array.isArray(rows)) throw new Error('pending-candidates.json debe ser una lista');
    return rows.map(row => ({ id: row.id, review_status: row.review_status, archived_at: row.archived_at ?? null, discoveryKey: row.discovery_key ?? null, candidate: row }));
  }
  const plan = await readJson(join(dir, 'supabase-sync-plan.json'));
  return (plan.candidateActions ?? []).map(a => ({ review_status: 'pending', discoveryKey: a.action.startsWith('source_') ? null : a.idempotencyKey, candidate: a.candidate }));
}

// Misma clave que plan-supabase-sync.mjs para candidatas sin ID de fuente.
const discoveryKeyOf = (candidate, incomplete) => eventIdentity(candidate)
  ?? (incomplete ? `incomplete|${createHash('sha256').update([candidate.source_url, candidate.event_date ?? '', candidate.event_time ?? ''].join('|')).digest('hex')}` : null);

async function freshRows(dir) {
  const normalized = await readJson(join(dir, 'normalized-candidates.json'));
  // Sin plan (por ejemplo, un reproceso local sin acceso a Supabase) se derivan
  // las mismas acciones desde las candidatas normalizadas.
  const plan = existsSync(join(dir, 'supabase-sync-plan.json')) ? await readJson(join(dir, 'supabase-sync-plan.json')) : {
    candidateActions: [
      ...(normalized.needsVerification ?? []).filter(c => c.region_status === 'rm' && c.source_url && c.original_title)
        .map(c => ({ action: c.source_id_verified ? 'source_incomplete' : 'incomplete', idempotencyKey: c.source_id_verified ? null : discoveryKeyOf(c, true), candidate: c })),
      ...(normalized.candidates ?? []).map(c => ({ action: c.source_id_verified ? 'source_ready' : 'ready', idempotencyKey: c.source_id_verified ? null : discoveryKeyOf(c, false), candidate: c })),
    ],
  };
  const ids = new Map((normalized.comedianIdentification ?? []).map(x => [slot({ source_url: x.source_url, event_date: x.event_date, event_time: x.event_time }), x]));
  return (plan.candidateActions ?? []).map(a => ({ discoveryKey: a.action.startsWith('source_') ? null : a.idempotencyKey, candidate: a.candidate, comedianIdentification: ids.get(slot(a.candidate)) ?? null }));
}

try {
  const result = planEnrichment({ existing: await existingRows(dirs[0]), fresh: await freshRows(dirs[1]) });
  if (json) console.log(JSON.stringify(result, null, 2));
  else {
    console.log('\n=== RADARRISAS — SIMULACIÓN DE ENRIQUECIMIENTO (sin escrituras) ===\n');
    console.log(JSON.stringify(result.summary, null, 2));
    for (const s of result.suggestions) console.log(`SUGERENCIA ${s.field} [${s.identityStrength}/${s.provenance}] ${s.value}`);
    for (const c of result.conflicts) console.log(`CONFLICTO ${c.field}: existente «${c.current}» / observado «${c.observed}» (se conserva)`);
  }
} catch (error) {
  console.error(`ERROR: ${error.message}`);
  process.exit(1);
}
