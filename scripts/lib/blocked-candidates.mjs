// D7 (etapa D): clasificación de solo lectura de las candidatas bloqueadas en
// «resoluble automáticamente» (catálogo de recintos, corroboración entre
// fuentes), «requiere corroboración» (nombre leído de una sola fuente) y
// «duda real». No cambia el estado de
// ninguna candidata ni las reglas de confirmación: una categoría «resoluble»
// indica dónde invertir (D1–D5), no autoriza a resolverla.
import { normalizeText } from './event-normalization.mjs';
import { applyVenueCatalogue, communesMentioned } from './venue-catalogue.mjs';

const slot = x => `${x.source_url ?? ''}|${x.event_date ?? ''}|${String(x.event_time ?? '').slice(0, 5)}`;

/**
 * @param {any} normalized salida de normalize-candidates.mjs
 * @param {{ catalogue?: any[], geography?: any }} options catálogo (verificado o hipotético con la propuesta D4)
 */
export function classifyBlockedCandidates(normalized, { catalogue = [], geography = null } = {}) {
  const ids = new Map((normalized?.comedianIdentification ?? []).map(x => [slot(x), x]));
  // Misma función (fecha y hora) nombrada por varias fuentes con el mismo nombre inferido.
  const inferredSources = new Map();
  for (const x of normalized?.comedianIdentification ?? []) {
    if (x.status !== 'inferred') continue;
    for (const name of x.names ?? []) {
      const key = `${x.event_date}|${String(x.event_time ?? '').slice(0, 5)}|${normalizeText(name)}`;
      inferredSources.set(key, new Set([...(inferredSources.get(key) ?? []), x.source]));
    }
  }
  const rows = (normalized?.needsVerification ?? []).map(c => {
    const ident = ids.get(slot(c));
    const reasons = (c.issues ?? []).map(issue => {
      if (issue === 'comedian_not_confirmed') {
        if (ident?.status === 'inferred') {
          const sources = Math.max(...ident.names.map(n => inferredSources.get(`${c.event_date}|${String(c.event_time ?? '').slice(0, 5)}|${normalizeText(n)}`)?.size ?? 1));
          return { issue, category: sources > 1 ? 'resoluble_corroboracion_entre_fuentes' : 'requiere_corroboracion_nombre_de_una_fuente', detail: ident.names.join(' + ') };
        }
        return { issue, category: 'duda_real_elenco_no_publicado', detail: c.original_title ?? null };
      }
      if (issue === 'venue_not_confirmed' || issue === 'commune_not_confirmed') {
        const r = applyVenueCatalogue({ venue: c.venue, address: c.venue_address, commune: c.comuna, mentionedCommunes: communesMentioned(c.venue_address, geography) }, catalogue);
        const solved = issue === 'venue_not_confirmed' ? r.venue : r.commune;
        if (r.conflicts.length) return { issue, category: 'duda_real_geografia_contradictoria', detail: r.conflicts.join(',') };
        return { issue, category: solved ? 'resoluble_catalogo_de_recintos' : 'duda_real_recinto_sin_identificar', detail: r.provenance ?? c.venue_address ?? null };
      }
      if (issue === 'ticket_options_price_incomplete') return { issue, category: 'duda_real_precio_incompleto', detail: null };
      if (issue === 'possible_duplicate') return { issue, category: 'duda_real_posible_duplicado', detail: null };
      return { issue, category: 'duda_real_otro', detail: null };
    });
    // Resoluble automáticamente solo si todos los motivos lo son; un nombre leído
    // de una sola fuente necesita corroboración; cualquier duda real prevalece.
    const classification = !reasons.length || reasons.some(r => r.category.startsWith('duda_real')) ? 'duda_real'
      : reasons.every(r => r.category.startsWith('resoluble_')) ? 'resoluble_automaticamente' : 'requiere_corroboracion';
    return { provider: c.ticket_provider, title: c.original_title ?? null, event_date: c.event_date, event_time: c.event_time, classification, reasons };
  });
  const count = f => rows.reduce((acc, r) => { for (const k of f(r)) acc[k] = (acc[k] ?? 0) + 1; return acc; }, {});
  return {
    mode: 'read_only',
    summary: {
      blocked: rows.length,
      classification: count(r => [r.classification]),
      byReason: count(r => r.reasons.map(x => x.category)),
      resolvableByProvider: count(r => (r.classification === 'resoluble_automaticamente' ? [r.provider] : [])),
    },
    rows,
  };
}
