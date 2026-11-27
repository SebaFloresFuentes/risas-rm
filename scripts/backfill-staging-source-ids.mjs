// Reconciliación explícita de staging, nunca reutilizar contra producción.
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { normalizeEventUrl, normalizeText, normalizeTime } from './lib/event-normalization.mjs';

const ref = 'stckxqupsgcaifpwpshv';
const feed = JSON.parse(await readFile(new URL('../data/unified-review-feed.json', import.meta.url), 'utf8'));
function query(sql, write = false) {
  const args = ['db', 'query', `--remote=${ref}`, ...(write ? ['--yes'] : ['--read-only']), sql];
  const result = spawnSync('supabase', args, { encoding: 'utf8' });
  if (result.status !== 0) throw new Error('Consulta de staging falló; no se aplicaron cambios parciales.');
  return JSON.parse(result.stdout).rows;
}
const rows = query("select id,ticket_provider,ticket_url,event_date,event_time,comedian,editorial_notes,md5(coalesce(editorial_notes,'')) notes_hash,source_namespace,source_record_id from public.event_candidates where review_status='pending' and ticket_provider in ('Ticketealo','Club San Miguel')");
if (rows.length !== 29) throw new Error(`Esperadas 29 candidatas, encontradas ${rows.length}; revisión manual requerida.`);
const mappings = [];
for (const row of rows) {
  const matches = feed.events.filter(event => event.source === row.ticket_provider && event.sourceId && normalizeEventUrl(event.url) === normalizeEventUrl(row.ticket_url) && event.date === row.event_date && normalizeTime(event.time) === normalizeTime(row.event_time));
  const original = normalizeText(row.editorial_notes?.match(/^T[ií]tulo original:\s*([^;]+)/i)?.[1] ?? row.comedian ?? '');
  const title = normalizeText(matches[0]?.name);
  if (matches.length !== 1 || !original || !(title === original || title.includes(original) || original.includes(title))) throw new Error('Identidad histórica ambigua; no se actualiza ninguna ficha.');
  const namespace = normalizeText(row.ticket_provider);
  const sourceId = String(matches[0].sourceId);
  if (row.source_namespace !== null || row.source_record_id !== null) {
    if (row.source_namespace !== namespace || row.source_record_id !== sourceId) throw new Error('Existe una identidad diferente; requiere revisión.');
    continue;
  }
  mappings.push({ ...row, namespace, sourceId });
}
const keys = mappings.map(row => JSON.stringify([row.namespace, row.sourceId, row.event_date, normalizeTime(row.event_time)]));
if (new Set(keys).size !== keys.length) throw new Error('Colisión de identificadores de origen; revisión requerida.');
console.log(JSON.stringify({ project: ref, analyzed: rows.length, alreadyMapped: rows.length - mappings.length, pending: mappings.length, mode: process.env.RADARRISAS_STAGING_BACKFILL === 'true' ? 'write' : 'dry-run' }));
if (process.env.RADARRISAS_STAGING_BACKFILL !== 'true' || mappings.length === 0) process.exit(0);
const literal = value => value === null ? 'null' : `'${String(value).replaceAll("'", "''")}'`;
const tuples = mappings.map(row => `(${[row.id, row.namespace, row.sourceId, row.ticket_url, row.event_date, row.event_time, row.notes_hash].map(literal).join(',')})`).join(',');
const sql = `begin; do $rr$ declare changed integer; begin
  update public.event_candidates c set source_namespace=v.namespace, source_record_id=v.source_id, source_event_date=v.event_date::date, source_event_time=v.event_time::time
  from (values ${tuples}) as v(id,namespace,source_id,ticket_url,event_date,event_time,notes_hash)
  where c.id=v.id::uuid and c.ticket_url is not distinct from v.ticket_url and c.event_date=v.event_date::date and c.event_time=v.event_time::time
    and c.review_status='pending' and c.source_namespace is null and c.source_record_id is null and md5(coalesce(c.editorial_notes,''))=v.notes_hash;
  get diagnostics changed = row_count;
  if changed <> ${mappings.length} then raise exception 'Datos cambiaron durante reconciliación: abortada'; end if;
end $rr$; commit;`;
query(sql, true);
console.log(JSON.stringify({ mapped: mappings.length, project: ref }));
