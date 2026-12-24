// D5: transición hacia identificadores estables de origen (Comedy Pass y
// Ticketplus). Apagada por defecto: requiere RADARRISAS_SOURCE_ID_TRANSITION=true
// y la migración 202612070002 (radarrisas_ingest_source_candidate_v2), que no
// está aplicada en ningún entorno. Con la transición activada, la candidata
// lleva su clave heredada para que la base reconozca (y vincule sin
// modificarla) la candidata ya existente en lugar de duplicarla.
import { createHash } from 'node:crypto';
import { eventIdentity, normalizeText } from './event-normalization.mjs';
import { sourceRecordIdentity } from './source-record-identity.mjs';

export const TRANSITION_SOURCES = Object.freeze(['Comedy Pass', 'Ticketplus']);

export function sourceIdTransitionEnabled(env = process.env) {
  return env.RADARRISAS_SOURCE_ID_TRANSITION === 'true';
}

/** Clave heredada exactamente como la calcula el plan de ingesta por URL. */
export function legacyDiscoveryKey(candidate, { incomplete = false } = {}) {
  const identity = eventIdentity(candidate);
  if (identity || !incomplete) return identity;
  return `incomplete|${createHash('sha256').update([candidate.source_url, candidate.event_date ?? '', candidate.event_time ?? ''].join('|')).digest('hex')}`;
}

/**
 * Acción de ingesta por identidad estable, o null si no aplica (fuente fuera
 * de la transición, sin ID verificado o ya con identidad de origen).
 */
export function transitionAction(candidate, { incomplete = false, env = process.env } = {}) {
  if (!sourceIdTransitionEnabled(env)) return null;
  if (candidate?.source_id_verified || !TRANSITION_SOURCES.includes(candidate?.ticket_provider)) return null;
  const productId = typeof candidate.source_product_id === 'string' ? candidate.source_product_id.trim() : '';
  if (!/^[A-Za-z0-9-]{1,64}$/.test(productId)) return null;
  const legacyKey = legacyDiscoveryKey(candidate, { incomplete });
  const transitioned = {
    ...candidate,
    source_namespace: normalizeText(candidate.ticket_provider),
    source_id: productId,
    source_id_verified: true,
    legacy_key: legacyKey,
  };
  const source = sourceRecordIdentity(transitioned);
  if (!source) return null;
  return {
    action: incomplete ? 'source_incomplete_history_check_required' : 'source_history_check_required',
    rpc: 'radarrisas_ingest_source_candidate_v2',
    idempotencyKey: `${source.originKey}|${source.performanceKey ?? 'incomplete'}`,
    candidate: transitioned,
  };
}
