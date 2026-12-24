// D7 (etapa D): corroboración de intérpretes entre fuentes competentes e
// independientes. No basta con contar URLs o títulos coincidentes: la regla
// exige, para una misma función,
//   1. identidad de la función: recinto del catálogo verificado (por nombre o
//      dirección), fecha y hora iguales; la URL nunca la establece;
//   2. al menos dos observaciones que cuentan: fuente con competencia sobre el
//      título, publicador oficial de esa fuente, fecha explícita (no inferida)
//      y el elenco completo leído del título con una regla explícita;
//   3. independencia: fuentes y publicadores (dominios) distintos;
//   4. identificación inequívoca: el mismo conjunto exacto de nombres en todas,
//      cada uno de dos o más palabras;
//   4b. funciones simultáneas: si una misma fuente publica elencos distintos
//      en el mismo recinto, fecha y hora, cada elenco se evalúa aparte y solo
//      cuentan las fuentes que apuntan a la misma ficha de compra (la ficha
//      sola nunca basta: además coinciden recinto, fecha, hora y elenco);
//   5. ausencia de contradicciones: ninguna observación de la misma función
//      (aunque tenga fecha inferida o no cuente) nombra otro elenco o trae
//      intérpretes estructurados distintos, y la misma ficha no aparece con
//      otra hora ese día.
// Las observaciones con año inferido pueden apoyar, nunca contar; la
// corroboración confirma el intérprete, no la fecha: el año inferido sigue
// siendo inferido. Nada de esto aprueba ni publica.
import { normalizeEventUrl, normalizeText, normalizeTime } from './event-normalization.mjs';
import { SOURCE_COMPETENCIES, officialSource } from './evidence-assessment.mjs';
import { cleanStructuredPerformers, titlePerformers } from './performer-identification.mjs';
import { matchCatalogueVenue } from './venue-catalogue.mjs';

export function crossSourceCorroborationEnabled(env = process.env) {
  return env.RADARRISAS_CROSS_SOURCE_CORROBORATION === 'true';
}

const host = url => { try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return null; } };
const publisherUrl = event => event?.listingUrl ?? event?.sourceUrl ?? event?.url ?? null;
const nameKey = names => [...new Set(names.map(normalizeText))].sort().join(' + ');

/** Clave de la función: recinto verificado, fecha y hora; null si falta alguno. */
export function performanceKey(event, venues) {
  const { entry } = matchCatalogueVenue({ venue: event?.venue ?? null, address: event?.address ?? null }, venues);
  const time = normalizeTime(event?.time);
  if (!entry || !event?.date || !time) return null;
  return `${entry.id}|${event.date}|${time}`;
}

function observe(event, context) {
  const ctx = { venueTerms: [...(context.venueTerms ?? []), event?.venue].filter(Boolean), communeTerms: context.communeTerms ?? [] };
  const structured = cleanStructuredPerformers(event?.sourceEvidence?.artists ?? event?.evidence?.artists, ctx);
  const title = titlePerformers(event?.name, ctx);
  const url = publisherUrl(event);
  return {
    source: event?.source ?? null,
    publisher: host(url),
    url,
    title: event?.name ?? null,
    official: Boolean(SOURCE_COMPETENCIES[event?.source]?.includes('title') && officialSource(event?.source, url)),
    dateExplicit: !['inferred', 'unknown'].includes(event?.dateStatus ?? 'confirmed'),
    structured,
    names: title?.names ?? [],
    rule: title?.rule ?? null,
  };
}

/**
 * Evalúa todas las funciones de una ejecución.
 * @returns {{ confirmed: Map<string, any>, evaluations: any[] }}
 */
export function corroboratePerformers(events, { venues = [], venueTerms = [], communeTerms = [] } = {}) {
  const groups = new Map();
  const slots = new Map();
  for (const event of events ?? []) {
    const key = performanceKey(event, venues);
    const url = normalizeEventUrl(event?.url);
    if (url && event?.date) {
      const slot = `${url}|${event.date}`;
      slots.set(slot, new Set([...(slots.get(slot) ?? []), normalizeTime(event.time)]));
    }
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), event]);
  }
  const confirmed = new Map();
  const evaluations = [];
  for (const [key, members] of groups) {
    const observations = members.map(e => ({ ...observe(e, { venueTerms, communeTerms }), listing: normalizeEventUrl(e?.url) }));
    const named = observations.filter(o => o.names.length);
    if (!named.length) continue;
    const timeConflict = members.some(e => {
      const url = normalizeEventUrl(e?.url);
      return url && e?.date && (slots.get(`${url}|${e.date}`)?.size ?? 0) > 1;
    });
    // ¿Funciones simultáneas? Solo si una misma fuente publica elencos
    // distintos en el mismo recinto, fecha y hora. Entonces cada elenco se
    // evalúa aparte y exige una ficha de compra común entre fuentes.
    const setsBySource = new Map();
    for (const o of named) setsBySource.set(o.source, new Set([...(setsBySource.get(o.source) ?? []), nameKey(o.names)]));
    const simultaneous = [...setsBySource.values()].some(set => set.size > 1);
    const setsByListing = new Map();
    for (const o of named) if (o.listing) setsByListing.set(o.listing, new Set([...(setsByListing.get(o.listing) ?? []), nameKey(o.names)]));
    const listingConflict = [...setsByListing.values()].some(set => set.size > 1);
    const clusters = simultaneous
      ? [...new Set(named.map(o => nameKey(o.names)))].map(k => observations.filter(o => !o.names.length ? false : nameKey(o.names) === k))
      : [observations];
    for (const cluster of clusters) {
      const reasons = [];
      const clusterNamed = cluster.filter(o => o.names.length);
      const nameSets = new Set(clusterNamed.map(o => nameKey(o.names)));
      const structuredSets = new Set(cluster.filter(o => o.structured.length).map(o => nameKey(o.structured)));
      if (nameSets.size > 1) reasons.push('conflicting_title_names');
      if (listingConflict) reasons.push('conflicting_names_for_same_listing');
      if (structuredSets.size > 1 || (structuredSets.size === 1 && [...structuredSets][0] !== [...nameSets][0])) reasons.push('conflicting_structured_performers');
      if (timeConflict) reasons.push('conflicting_time_for_same_listing');
      let counted = cluster.filter(o => o.official && o.dateExplicit && o.names.length && o.rule);
      if (simultaneous) {
        // Solo cuentan las observaciones que comparten la ficha de compra con
        // otra fuente independiente; la ficha por sí sola nunca basta.
        const sharedListing = [...new Set(counted.map(o => o.listing).filter(Boolean))]
          .find(l => new Set(counted.filter(o => o.listing === l).map(o => o.source)).size >= 2);
        counted = sharedListing ? counted.filter(o => o.listing === sharedListing) : [];
        if (!sharedListing) reasons.push('simultaneous_performances_without_shared_listing');
      }
      const bySource = new Map();
      for (const o of counted) if (!bySource.has(o.source)) bySource.set(o.source, o);
      counted = [...bySource.values()];
      if (counted.some(o => o.names.some(n => normalizeText(n).split(' ').length < 2))) reasons.push('single_word_name');
      const publishers = new Set(counted.map(o => o.publisher).filter(Boolean));
      if (counted.length < 2 || publishers.size < 2) reasons.push('fewer_than_two_independent_explicit_sources');
      const names = (counted[0] ?? clusterNamed[0]).names;
      const id = `${key}|${nameKey(names)}`;
      const evaluation = {
        performance: key,
        simultaneous,
        names,
        status: reasons.length ? 'not_corroborated' : 'confirmed',
        reasons: [...new Set(reasons)],
        provenance: reasons.length ? null : `cross_source_title_corroboration:${counted.map(o => o.source).sort().join(', ')}`,
        counted: counted.map(o => ({ source: o.source, publisher: o.publisher, rule: o.rule, title: o.title, listing: o.listing })),
        supporting: cluster.filter(o => !counted.includes(o)).map(o => ({ source: o.source, publisher: o.publisher, title: o.title, dateExplicit: o.dateExplicit, official: o.official, names: o.names })),
      };
      evaluations.push(evaluation);
      if (!reasons.length) confirmed.set(id, evaluation);
    }
  }
  return { confirmed, evaluations };
}

/**
 * Sube un intérprete inferido a confirmado solo si su función está
 * corroborada y el elenco leído de su propio título es el mismo.
 */
export function applyCorroboration(identification, event, { confirmed, venues }) {
  if (identification?.status !== 'inferred') return identification;
  const key = performanceKey(event, venues);
  const result = key && confirmed.get(`${key}|${nameKey(identification.names)}`);
  if (!result) return identification;
  return { ...identification, status: 'confirmed', names: result.names, provenance: result.provenance, corroboration: { performance: key, sources: result.counted.map(c => c.source) } };
}
