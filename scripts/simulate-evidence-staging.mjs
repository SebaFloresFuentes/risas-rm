import { execFileSync } from 'node:child_process';
import { evaluateInformational } from './lib/informational-eligibility.mjs';
import { compareObservation, resolveVenue } from './lib/evidence-assessment.mjs';
import { normalizeEventUrl, normalizeText, normalizeTime } from './lib/event-normalization.mjs';

const query = sql => JSON.parse(execFileSync('supabase',['db','query','--remote=stckxqupsgcaifpwpshv','--read-only',sql],{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']})).rows;
const candidates = query(`select id,comedian,show,event_date,event_time,source_event_date,source_event_time,venue,comuna,source_url,ticket_url,ticket_provider,source_namespace,source_record_id,editorial_notes from public.event_candidates where review_status='pending' and ticket_provider in ('Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar','Ticketplus','PuntoTicket') and created_at < '2026-11-29T23:19:13Z'`);
if (candidates.length !== 178) throw new Error('Cohorte inesperada');
const observations = query(`select id,source,source_record_id,source_url,ticket_url,normalized_date,normalized_time,date_status,observed_at,evidence from public.event_evidence_observations where run_id='4faaea33-cead-4eb1-a33c-8555199efe7f'`);
const links = query(`select candidate_id,observation_id,relation from public.event_evidence_links where relation='same_source_record'`);
const historical = query(`select id,comedian,show,venue,event_date,event_time,source_url,ticket_url,source_namespace,source_record_id,source_event_date,source_event_time,review_status,editorial_notes from public.event_candidates where review_status in ('rejected','duplicate','approved')`);
const published = query(`select id,comedian,show,venue,event_date,event_time,source_url,ticket_url,archived_at from public.events`);
const archived = query(`select id,comedian,show,venue,event_date,event_time,source_url,ticket_url from public.events_archive`);
const now = process.env.RADARRISAS_EVALUATED_AT ? new Date(process.env.RADARRISAS_EVALUATED_AT) : new Date();
if (!Number.isFinite(now.getTime())) throw new Error('Instante inválido');
const text = v => normalizeText(v);
const venueKey = v => resolveVenue(v).venue?.id ?? text(v);
function compare(a,b) {
  const urls = [a.source_url,a.ticket_url].map(normalizeEventUrl).filter(Boolean);
  const sharedUrl = [b.source_url,b.ticket_url].map(normalizeEventUrl).some(u=>u && urls.includes(u));
  if (!a.event_date || !b.event_date || !a.event_time || !b.event_time) return sharedUrl ? 'ambiguous' : 'unknown';
  const inferred = /año inferido|fecha inferida/i.test(a.editorial_notes ?? '') || /año inferido|fecha inferida/i.test(b.editorial_notes ?? '');
  if (a.event_date !== b.event_date && !(inferred && a.event_date.slice(5) === b.event_date.slice(5))) return 'independent';
  if (normalizeTime(a.event_time)!==normalizeTime(b.event_time)) return 'independent';
  const artist = text(a.comedian) && text(a.comedian)===text(b.comedian);
  const title = text(a.show) && text(a.show)===text(b.show);
  const av=venueKey(a.venue), bv=venueKey(b.venue);
  if (!artist && !title) return sharedUrl ? 'ambiguous' : 'unknown';
  if (av && bv && av!==bv) return 'ambiguous';
  return !inferred && artist && title && av && av===bv ? 'exact' : 'ambiguous';
}
const results = {}, totals = Object.fromEntries(['MANUAL','HYBRID','EXTENDED'].map(m=>[m,{eligible:0,review:0,blocked:0,reasons:{},inferredAcceptable:0,unresolvedIdentities:0}]));
for (const c of candidates) {
  const linked = links.filter(l=>l.candidate_id===c.id).map(l=>observations.find(o=>o.id===l.observation_id)).filter(Boolean);
  const weak = observations.filter(o=>compareObservation(c,o).relation==='ambiguous' && compareObservation(c,o).reason==='url_and_performance_only');
  const o = linked[0] ?? weak[0] ?? null;
  let identity = linked.length === 1 ? 'source_record' : 'unknown';
  if (weak.length || linked.length > 1 || /posible (duplicado|coincidencia)|possible_match/i.test(c.editorial_notes ?? '')) identity='ambiguous';
  if (candidates.some(other=>other.id!==c.id && ['exact','ambiguous'].includes(compare(c,other)))) identity='ambiguous';
  let history='clear';
  for (const h of historical) {
    const sameRecord = c.source_record_id && h.source_record_id && c.source_namespace===h.source_namespace && c.source_record_id===h.source_record_id;
    const sameId = c.source_record_id && h.source_record_id && c.source_event_date && normalizeTime(c.source_event_time) && c.source_namespace===h.source_namespace && c.source_record_id===h.source_record_id && c.source_event_date===h.source_event_date && normalizeTime(c.source_event_time)===normalizeTime(h.source_event_time);
    const match=compare(c,h);
    if (sameId && ['rejected','duplicate'].includes(h.review_status)) { history='historical_confirmed'; break; }
    if (sameId || (sameRecord && (!c.source_event_date || !h.source_event_date || !normalizeTime(c.source_event_time) || !normalizeTime(h.source_event_time))) || ['exact','ambiguous'].includes(match)) history='ambiguous';
  }
  for (const h of [...published,...archived]) {
    const match=compare(c,h);
    if (match==='exact') { history=h.archived_at || archived.includes(h) ? 'historical_confirmed' : 'duplicate_confirmed'; break; }
    if (match==='ambiguous') history='ambiguous';
  }
  if (history==='duplicate_confirmed') identity='duplicate_confirmed';
  const sourceResults = results[c.ticket_provider] ??= {};
  for (const mode of ['MANUAL','HYBRID','EXTENDED']) {
    const x=evaluateInformational({ candidate:c,observation:o,corroborations:observations.filter(item=>item.source!==o?.source),identity,history,now,mode });
    const r=sourceResults[mode] ??= {eligible:0,review:0,blocked:0,reasons:{},inferredAcceptable:0,unresolvedIdentities:0};
    for (const entry of [r,totals[mode]]) {
      entry[x.classification]++;
      if (['ambiguous','unknown'].includes(identity)) entry.unresolvedIdentities++;
      if (mode==='EXTENDED' && x.temporal.state.startsWith('inferred_') && x.satisfied.some(v=>v.requirement==='anio_admisible')) entry.inferredAcceptable++;
      for (const reason of x.reasons) entry.reasons[reason.requirement]=(entry.reasons[reason.requirement]??0)+1;
    }
  }
}
console.log(JSON.stringify({evaluatedAt:now.toISOString(),project:'stckxqupsgcaifpwpshv',cohort:candidates.length,observations:observations.length,results,totals,uniquePerformances:'no_determinables_hasta_resolver_identidades',note:'Simulación informativa; no evalúa producción ni autoriza publicar.'},null,2));
