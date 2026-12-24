import { execFileSync } from 'node:child_process';
import { compareObservation, resolveVenue } from './lib/evidence-assessment.mjs';
import { santiagoNow } from './lib/publishing-simulation.mjs';

const query = sql => JSON.parse(execFileSync('supabase', ['db','query','--remote=stckxqupsgcaifpwpshv','--read-only',sql], { encoding: 'utf8', timeout: 30000, stdio: ['ignore','pipe','pipe'] })).rows;
const candidates = query(`select id,comedian,show,event_date,event_time,source_event_date,source_event_time,venue,comuna,source_url,ticket_url,ticket_provider,source_record_id,editorial_notes from public.event_candidates where review_status='pending' and ticket_provider in ('Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar','Ticketplus','PuntoTicket') and created_at < '2026-11-29T23:19:13Z'`);
if (candidates.length !== 178) throw new Error('Cohorte inesperada');
const observations = query(`select id,source,source_record_id,source_url,ticket_url,normalized_date,normalized_time,date_status,evidence from public.event_evidence_observations where run_id='4faaea33-cead-4eb1-a33c-8555199efe7f'`);
const links = query(`select candidate_id,observation_id,relation from public.event_evidence_links`);
const now = santiagoNow();
const results = {};
for (const c of candidates) {
  const r = results[c.ticket_provider] ??= { total: 0, future: 0, associated: 0, potential: 0, potentialInferred: 0, venues: 0, inheritedCommunes: 0, conflicts: 0, possibleDuplicateWarnings: 0, historicalWarnings: 0, explicitDates: 0, inferredUnbacked: 0, missingRequired: 0, completeAndAssociated: 0 };
  r.total++;
  if (/posible (duplicado|coincidencia)|possible_match/i.test(c.editorial_notes ?? '')) r.possibleDuplicateWarnings++;
  if (/histor|archivad|rechazad/i.test(c.editorial_notes ?? '')) r.historicalWarnings++;
  const future = c.event_date && c.event_time && (c.event_date > now.date || (c.event_date === now.date && c.event_time.slice(0,5) > now.time));
  if (future) r.future++;
  const linked = links.filter(l => l.candidate_id === c.id && l.relation === 'same_source_record');
  if (linked.length) r.associated++;
  else {
    const possible = observations.filter(o => { const match = compareObservation(c,o); return match.relation === 'ambiguous' && match.reason === 'url_and_performance_only'; });
    if (possible.length) r.potential++;
    if (possible.some(o => o.date_status === 'inferred')) r.potentialInferred++;
  }
  const venue = resolveVenue(c.venue,c.comuna);
  if (venue.venue) r.venues++;
  if (venue.inherited) r.inheritedCommunes++;
  if (venue.conflicts.length) r.conflicts++;
  const own = linked.map(l => observations.find(o => o.id === l.observation_id)).filter(Boolean);
  if (own.some(o => o.date_status === 'confirmed')) r.explicitDates++;
  if (own.some(o => o.date_status === 'inferred')) r.inferredUnbacked++;
  const missing = ['comedian','show','event_date','event_time','venue','comuna','source_url','ticket_url'].filter(k => !String(c[k] ?? '').trim());
  if (missing.length) r.missingRequired++;
  if (future && !missing.length && linked.length && !venue.conflicts.length) r.completeAndAssociated++;
}
console.log(JSON.stringify({ evaluatedAt: new Date().toISOString(), santiago: now, cohort: candidates.length, observations: observations.length, results, limits: ['No se ha corroborado la identidad entre fuentes.', 'No se ha reevaluado el historial privado.', 'Los enlaces débiles siguen siendo posibles coincidencias.', 'HYBRID y EXTENDED carecen de definición ejecutable; completeAndAssociated es únicamente un recuento preliminar informativo.'] },null,2));
