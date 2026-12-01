import { assessField, assessTemporal, officialSource, resolveVenue } from './evidence-assessment.mjs';
import { normalizeEventUrl, normalizeText, normalizeTime } from './event-normalization.mjs';
import { santiagoNow } from './publishing-simulation.mjs';
import { hypothesizeDate } from './date-hypothesis.mjs';

// Diagnostic only. This module has no database or publication capability.
// `history` and `identity` are results of the caller's complete comparisons,
// not user-supplied approval flags or a substitute for server-side protection.
export function evaluateInformational({ candidate: c, observation: o, corroborations = [], verification = null, identity = 'unknown', history = 'unknown', now = new Date(), mode }) {
  if (!['MANUAL','HYBRID','EXTENDED'].includes(mode)) throw new Error('Modo inválido');
  const satisfied = [], missing = [], blocked = [], evidence = {};
  const requireFact = (name, condition, detail) => (condition ? satisfied : missing).push({ requirement: name, ...(detail ? { detail } : {}) });
  const f = o?.evidence?.fields ?? {};
  const assertion = key => o ? assessField(o.source, key, f[key], o.source_url) : { level: 'E4' };
  const field = key => ['E1','E2'].includes(assertion(key).level);
  const current = santiagoNow(now);
  const date = c.event_date, time = normalizeTime(c.event_time);
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? new Date(`${date}T12:00:00Z`) : new Date(NaN);
  const validDate = Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === date;
  const future = validDate && time && (date > current.date || (date === current.date && time > current.time));
  const source = !!o && officialSource(o.source, o.source_url);
  const identityMatches = !!o && ['source_record','corroborated'].includes(identity) && o.normalized_date === date && normalizeTime(o.normalized_time) === time;
  const venue = resolveVenue(c.venue, c.comuna);
  const statedVenue = field('venue') && normalizeText(f.venue.value) === normalizeText(c.venue);
  const identifiedVenue = !!c.venue && (statedVenue || (!!venue.venue && normalizeText(f.venue?.value) === normalizeText(c.venue)));
  const geo = venue.inherited || (field('commune') && normalizeText(f.commune.value) === normalizeText(c.comuna) && normalizeText(f.region?.value) === 'rm' ? { commune: c.comuna, region: 'rm', provenance: 'source_assertion' } : null);
  const category = field('comedy') && /stand.?up|comedia|comedy|humor/i.test(String(f.comedy.value));
  const name = field('title') && normalizeText(f.title.value).length >= 3;
  const originalTitle=normalizeText(f.title?.value);
  const editorialIdentity=[c.comedian,c.show].map(normalizeText).some(value=>value && originalTitle.includes(value));
  let temporal = o ? assessTemporal(o, corroborations) : { level:'E4', state:'unknown' };
  // New independent source evidence may back an inferred year without
  // changing the original observation to "confirmed". Informational only;
  // the server must independently enforce principal, hash and expiry.
  if (o?.date_status==='inferred' && temporal.state!=='weekday_conflict' && verification?.result==='verified' && verification.yearEvidence==='explicit_year_from_source' && o.id && verification.observation_id===o.id && typeof o.payload_hash==='string' && o.payload_hash.length>0 && verification.observation_hash===o.payload_hash && verification.attributes?.event_date===date && normalizeTime(verification.attributes?.event_time)===time && Date.parse(verification.checked_at)<=now.getTime() && Date.parse(verification.expires_at)>now.getTime() && Array.isArray(verification.conflicts) && verification.conflicts.length===0) temporal={level:'E3',state:'inferred_supported',provenance:'independent_verification'};
  const officialUrl = o ? normalizeEventUrl(o.ticket_url || o.source_url) : null;
  const contradiction = !!venue.conflicts.length || (o?.evidence?.conflicts ?? []).some(x => /conflict|contradic|mismatch|discrepan/i.test(x)) || temporal.state === 'weekday_conflict' || (field('original_time') && !!normalizeTime(f.original_time.value) && normalizeTime(f.original_time.value) !== time);
  let yearAcceptable = temporal.state === 'explicit';
  if (['HYBRID','EXTENDED'].includes(mode) && temporal.state === 'inferred_supported') yearAcceptable = true;
  // No generic accessible product or purchase button establishes an active
  // upcoming listing. Explicit, recent, per-performance evidence is required.
  if (['HYBRID','EXTENDED'].includes(mode) && ['inferred_unbacked','inferred_weekday_supported'].includes(temporal.state)) {
    const original = f.original_date?.value;
    let dayMonth = false;
    try { const x = JSON.parse(original); dayMonth = Number(x.day) === Number(date?.slice(8,10)) && Number(x.month) === Number(date?.slice(5,7)) && !x.year; } catch { /* no structured day/month */ }
    const active = f.active_upcoming_listing;
    const hypothesis = validDate ? hypothesizeDate({day:Number(date.slice(8,10)),month:Number(date.slice(5,7)),currentListing:true},now) : null;
    yearAcceptable = field('original_date') && dayMonth && !!active && active.status === 'confirmed' && active.value === 'specific_upcoming_performance' && typeof active.evidence === 'string' && active.evidence.trim().length >= 8 && !!active.provenance && hypothesis?.date === date && hypothesis.status === 'inferred' && future;
  }
  requireFact('fuente_competente',source);
  requireFact('categoria_comedia',category);
  requireFact('artista_o_titulo',name);
  requireFact('identidad_editorial',editorialIdentity);
  requireFact('fecha_hora_validas',!!validDate && !!time);
  requireFact('funcion_futura',!!future);
  requireFact('recinto_identificado',identifiedVenue);
  requireFact('ubicacion_rm',!!geo && geo.region === 'rm');
  requireFact('enlace_oficial',!!officialUrl && !!source);
  requireFact('identidad_de_funcion',identityMatches);
  requireFact('sin_contradicciones',!contradiction);
  requireFact('identidad_sin_ambiguedad',identity === 'source_record' || identity === 'corroborated');
  requireFact('historial_despejado',history === 'clear');
  requireFact('anio_admisible',!!yearAcceptable,temporal.state);
  if (validDate && time && !future) blocked.push({ requirement:'funcion_iniciada_o_finalizada' });
  if (history === 'historical_confirmed') blocked.push({ requirement:'historico_confirmado' });
  if (identity === 'duplicate_confirmed') blocked.push({ requirement:'duplicado_confirmado' });
  if (mode === 'MANUAL') missing.push({ requirement:'modo_manual' });
  evidence.source = o?.source ?? null; evidence.observationId = o?.id ?? null; evidence.venue = geo?.provenance ?? null; evidence.year = temporal;
  evidence.attributes = Object.fromEntries(['title','comedy','venue','commune','region','original_date','original_time'].map(key=>[key,assertion(key)]));
  return { classification: blocked.length ? 'blocked' : missing.length ? 'review' : 'eligible', reasons: [...blocked,...missing], evidence, satisfied, unmet: missing, identity: { candidateId:c.id ?? null, status:identity }, temporal: { state:temporal.state, date:date ?? null, time:time ?? null, future:!!future }, conflicts: { history, identity, contradictions:contradiction } };
}
