// Diseño de enriquecimiento de candidatas pendientes ya existentes (solo
// simulación). La ingesta actual devuelve `existing_candidate` y nunca actualiza
// una candidata; este módulo calcula qué SUGERENCIAS podría recibir el editor si
// una ejecución posterior trae mejor evidencia para la misma identidad.
//
// Restricciones de diseño:
// - La edición administrativa reescribe todos los campos y no deja rastro por
//   campo: un campo vacío puede ser un borrado editorial intencional. Por eso
//   nunca se propone escribir sobre la candidata; solo sugerencias que el
//   editor acepta o descarta.
// - Solo candidatas `pending` y no archivadas; aprobadas, rechazadas,
//   duplicadas y archivadas se omiten siempre.
// - La identidad debe coincidir exactamente: registro de fuente verificado con
//   la misma fecha y hora, o la misma clave de descubrimiento (URL, fecha y
//   hora), que se marca como identidad débil.
// - Un valor distinto del existente es un conflicto informativo, nunca un
//   reemplazo. Un comediante inferido solo se ofrece como pista.

import { createHash } from 'node:crypto';

export const ENRICHABLE_FIELDS = ['comedian', 'show', 'venue', 'venue_address', 'comuna', 'ticket_url'];
const PLACEHOLDER_SHOW = 'Stand-up comedy';
const CLOSED_STATUSES = new Set(['approved', 'rejected', 'duplicate']);

const text = value => (typeof value === 'string' && value.trim() ? value.trim() : null);
const fieldValue = (candidate, field) => {
  const value = text(candidate?.[field]);
  return field === 'show' && value === PLACEHOLDER_SHOW ? null : value;
};
const fold = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es-CL').replace(/\s+/g, ' ');
// Un elenco con los mismos nombres en otro orden no es un conflicto.
const comparable = (field, value) => field === 'comedian' ? value.split(/\s+\+\s+/).map(fold).sort().join('+') : fold(value);

/** Identidad de la candidata tal como la usa la ingesta. */
export function candidateIdentity(candidate, discoveryKey = null) {
  const ns = text(candidate?.source_namespace);
  const id = text(candidate?.source_record_id ?? candidate?.source_id);
  // La base solo guarda source_record_id mediante la RPC que exige ID verificado.
  const verified = candidate?.source_id_verified === true || text(candidate?.source_record_id) != null;
  const date = text(candidate?.source_event_date ?? candidate?.event_date);
  const time = text(candidate?.source_event_time ?? candidate?.event_time)?.slice(0, 5) ?? null;
  if (ns && id && verified) return { strength: 'source', key: `source|${ns}|${id}|${date ?? ''}|${time ?? ''}` };
  const key = text(discoveryKey ?? candidate?.discovery_key);
  return key ? { strength: 'weak', key: `discovery|${key}` } : null;
}

const suggestionId = (identityKey, field, value) =>
  createHash('sha256').update(JSON.stringify([identityKey, field, value])).digest('hex').slice(0, 16);

/**
 * @param {{ existing: Array<{ candidate: any, discoveryKey?: string|null, review_status?: string, archived_at?: string|null }>,
 *           fresh: Array<{ candidate: any, discoveryKey?: string|null, comedianIdentification?: any }> }} input
 */
export function planEnrichment({ existing, fresh }) {
  if (!Array.isArray(existing) || !Array.isArray(fresh)) throw new Error('Entradas de enriquecimiento inválidas');
  const freshByKey = new Map();
  const ambiguous = new Set();
  for (const item of fresh) {
    const identity = candidateIdentity(item.candidate, item.discoveryKey);
    if (!identity) continue;
    if (freshByKey.has(identity.key)) ambiguous.add(identity.key);
    else freshByKey.set(identity.key, { ...item, identity });
  }

  const skipped = {};
  const skip = reason => { skipped[reason] = (skipped[reason] ?? 0) + 1; };
  const suggestions = [];
  const conflicts = [];
  const hints = [];

  for (const row of existing) {
    const status = row.review_status ?? 'pending';
    if (CLOSED_STATUSES.has(status)) { skip(`estado_${status}`); continue; }
    if (status !== 'pending') { skip('estado_desconocido'); continue; }
    if (row.archived_at) { skip('archivada'); continue; }
    const identity = candidateIdentity(row.candidate, row.discoveryKey);
    if (!identity) { skip('sin_identidad'); continue; }
    if (ambiguous.has(identity.key)) { skip('identidad_ambigua'); continue; }
    const match = freshByKey.get(identity.key);
    if (!match) { skip('sin_observacion_nueva'); continue; }

    const base = { identity: identity.key, identityStrength: identity.strength, candidateId: row.id ?? null };
    for (const field of ENRICHABLE_FIELDS) {
      const current = fieldValue(row.candidate, field);
      let proposed = fieldValue(match.candidate, field);
      let provenance = 'normalized_candidate';
      if (field === 'comedian') {
        const ident = match.comedianIdentification;
        if (ident?.status === 'inferred' && Array.isArray(ident.names) && ident.names.length && !current) {
          hints.push({ ...base, field, value: ident.names.join(' + '), provenance: ident.provenance, note: 'inferido del título: no se propone como valor' });
        }
        // Solo un comediante confirmado por la ejecución nueva cuenta.
        if (ident && ident.status !== 'confirmed') proposed = null;
        if (ident?.status === 'confirmed') provenance = ident.provenance;
      }
      if (!proposed) continue;
      if (!current) {
        suggestions.push({ ...base, id: suggestionId(identity.key, field, proposed), field, value: proposed, provenance, review: identity.strength === 'weak' ? 'identidad_debil_revisar' : 'revisar' });
      } else if (comparable(field, current) !== comparable(field, proposed)) {
        conflicts.push({ ...base, field, current, observed: proposed, provenance, action: 'ninguna: se conserva el valor existente' });
      }
    }
  }

  return {
    mode: 'simulation',
    writesPerformed: false,
    summary: {
      existing: existing.length,
      fresh: fresh.length,
      suggestions: suggestions.length,
      conflicts: conflicts.length,
      hints: hints.length,
      candidatesWithSuggestions: new Set(suggestions.map(s => s.identity)).size,
      byField: suggestions.reduce((acc, s) => ({ ...acc, [s.field]: (acc[s.field] ?? 0) + 1 }), {}),
      skipped,
    },
    suggestions,
    conflicts,
    hints,
  };
}

// Procedencias del espectáculo que son afirmaciones explícitas de la fuente.
// Las derivaciones (texto tras el intérprete, título sin nombres) quedan solo
// en las notas editoriales: no se convierten en sugerencias confirmadas.
export const EXPLICIT_SHOW_PROVENANCE = new Set(['source_show_field', 'title_quoted']);

/**
 * Cargas para radarrisas_suggest_candidate_enrichment_v1 a partir de una
 * salida normalizada. Solo comediante confirmado y espectáculo explícito; la
 * identidad es la misma que usa la ingesta. No llama a ninguna RPC.
 * @param {{ candidateActions: any[] }} plan
 * @param {any} normalized
 */
export function buildSuggestionPayloads(plan, normalized, { runId = null } = {}) {
  const slot = x => `${x.source_url ?? ''}|${x.event_date ?? ''}|${String(x.event_time ?? '').slice(0, 5)}`;
  const comedians = new Map((normalized?.comedianIdentification ?? []).map(x => [slot(x), x]));
  const shows = new Map((normalized?.showIdentification ?? []).map(x => [slot(x), x]));
  const payloads = [];
  for (const action of plan?.candidateActions ?? []) {
    const c = action.candidate;
    if (!c) continue;
    const identity = c.source_id_verified === true && text(c.source_namespace) && text(c.source_id)
      ? { source_namespace: c.source_namespace, source_id: c.source_id, event_date: c.event_date, event_time: c.event_time?.slice(0, 5) }
      : !String(action.action).startsWith('source_') && text(action.idempotencyKey)
        ? { discovery_key: action.idempotencyKey, event_date: c.event_date, event_time: c.event_time?.slice(0, 5) }
        : null;
    if (!identity) continue;
    const base = { ...identity, evidence_status: 'confirmed', run_id: runId, ...(text(c.source_url)?.startsWith('https://') ? { source_url: c.source_url } : {}) };
    const who = comedians.get(slot(c));
    if (who?.status === 'confirmed' && who.names?.length) payloads.push({ ...base, field: 'comedian', value: who.names.join(' + '), provenance: who.provenance });
    const show = shows.get(slot(c));
    if (show?.show && EXPLICIT_SHOW_PROVENANCE.has(show.provenance)) payloads.push({ ...base, field: 'show', value: show.show, provenance: show.provenance });
  }
  return payloads;
}

// --- Aplicación de sugerencias (etapa D, bloque B) ---------------------------
// El envío de sugerencias a la base está desactivado por defecto y nunca se
// dirige a producción: la migración 202612070001 solo está autorizada en
// staging y el procesamiento masivo de candidatas reales no está autorizado.
// Requiere, a la vez: la bandera propia, escrituras habilitadas, el proyecto
// esperado explícito (no productivo) y un límite explícito por ejecución.
export const PRODUCTION_PROJECT_REF = 'jfvvawackvodlvhrcndl';
export const MAX_SUGGESTION_BATCH = 25;
export const SUGGESTION_OUTCOMES = new Set(['recorded', 'existing_suggestion', 'field_not_empty', 'candidate_not_pending', 'candidate_not_found', 'ambiguous_identity', 'identity_mismatch']);

/**
 * @param {Record<string, string | undefined>} env
 * @param {boolean} writesEnabled
 * @returns {{ write: boolean, limit: number, reason: string }}
 */
export function suggestionWriteGate(env, writesEnabled) {
  if (env.RADARRISAS_CANDIDATE_SUGGESTIONS !== 'true') return { write: false, limit: 0, reason: 'flag_off' };
  if (!writesEnabled) return { write: false, limit: 0, reason: 'writes_disabled' };
  const project = text(env.RADARRISAS_EXPECTED_SUPABASE_PROJECT);
  if (!project) return { write: false, limit: 0, reason: 'project_unknown' };
  if (project === PRODUCTION_PROJECT_REF) return { write: false, limit: 0, reason: 'production_not_authorized' };
  const limit = Number(env.RADARRISAS_CANDIDATE_SUGGESTIONS_MAX);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SUGGESTION_BATCH) return { write: false, limit: 0, reason: 'limit_required' };
  return { write: true, limit, reason: 'enabled' };
}

/** Misma validación de forma que la RPC; lo inválido nunca se envía. */
export function validSuggestionPayload(p) {
  if (!p || typeof p !== 'object' || !ENRICHABLE_FIELDS.includes(p.field) || p.evidence_status !== 'confirmed') return false;
  const value = text(p.value), provenance = text(p.provenance);
  if (!value || value !== p.value || value.length > 300 || !provenance || provenance.length > 200) return false;
  if (p.field === 'show' && value === PLACEHOLDER_SHOW) return false;
  if (p.field === 'ticket_url' && !/^https:\/\/\S+$/i.test(value)) return false;
  if (p.source_url !== undefined && !/^https:\/\/\S+$/i.test(p.source_url)) return false;
  const bySource = text(p.source_namespace) && text(p.source_id) && text(p.event_date) && text(p.event_time) && !p.discovery_key;
  const byKey = text(p.discovery_key) && !p.source_namespace && !p.source_id;
  return Boolean(bySource || byKey);
}
