import { execFileSync } from 'node:child_process';
import { santiagoNow, simulatePublishing } from './lib/publishing-simulation.mjs';

// Cohort fixed before remote validations; this never invokes a write RPC.
const sql = `select comedian,show,event_date,event_time,venue,comuna,source_url,ticket_url,ticket_provider,editorial_notes from public.event_candidates where review_status='pending' and ticket_provider in ('Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar','Ticketplus','PuntoTicket') and created_at < '2026-11-29T23:19:13Z'::timestamptz`;
const response = execFileSync('supabase', ['db', 'query', '--remote=stckxqupsgcaifpwpshv', '--read-only', sql], { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] });
const rows = JSON.parse(response).rows;
if (!Array.isArray(rows) || rows.length !== 178) throw new Error(`Cohorte inesperada: ${rows?.length ?? 'desconocida'}; no se generó informe.`);
const now = santiagoNow();
const result = {};
for (const mode of ['MANUAL', 'HYBRID', 'EXTENDED']) {
  result[mode] = {};
  for (const candidate of rows) {
    const source = candidate.ticket_provider;
    const entry = result[mode][source] ??= { total: 0, eligible: 0, review: 0, blocked: 0, inferred: 0, possibleDuplicate: 0, missing: {}, reasons: {} };
    const x = simulatePublishing(candidate, mode, now);
    entry.total++; entry[x.classification]++; if (x.inferred) entry.inferred++; if (x.possibleDuplicate) entry.possibleDuplicate++;
    for (const field of x.missing) entry.missing[field] = (entry.missing[field] ?? 0) + 1;
    for (const reason of x.reasons) entry.reasons[reason] = (entry.reasons[reason] ?? 0) + 1;
  }
}
console.log(JSON.stringify({ project: 'stckxqupsgcaifpwpshv', cohort: rows.length, evaluatedAt: new Date().toISOString(), chile: now, policy: 'simulacion_conservadora_no_autoriza_publicacion', modes: result }, null, 2));
