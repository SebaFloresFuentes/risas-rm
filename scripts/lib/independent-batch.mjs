// Verificador independiente por lotes (modo sombra y futura publicación).
//
// Funciones puras o con dependencias inyectadas; el ejecutor
// (scripts/verify-independent-batch-staging.mjs) aporta la identidad del
// verificador, la red y los archivos. Nada aquí publica, decide elegibilidad
// ni infiere permisos: solo selecciona observaciones de UNA ejecución de
// descubrimiento ya asociadas a candidatas, las verifica una a una con
// límites, deja evidencia individual por función y métricas de cobertura.
//
// Año inferido (AGENTS.md): un año ausente no añade requisitos. La selección
// no excluye ni pospone observaciones con `date_status = inferred`; solo se
// registra el estado para las métricas. El verificador confirma día, mes y
// hora con la fuente; la regla de próxima ocurrencia la aplica el evaluador.
import { randomUUID } from 'node:crypto';
import { santiagoInstant } from '../../lib/performance-schedule.mjs';
import { isExactC2Observation } from './c2-synthetic.mjs';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const VERIFIABLE_SOURCES = Object.freeze(['Ticketplus', 'PuntoTicket', 'Comedy Pass', 'Club San Miguel', 'Ticketealo', 'Palermo Teatro Bar']);
export const LIMITS = Object.freeze({ maxItems: 50, maxPerSource: 20, maxBudgetMs: 30 * 60_000, minSourceIntervalMs: 1000 });
export const DEFAULTS = Object.freeze({ maxItems: 25, maxPerSource: 10, budgetMs: 15 * 60_000, sourceIntervalMs: 3000 });
export const FRESH_MS = 24 * 3600_000; // vigencia de una verificación concluyente
export const UNAVAILABLE_RETRY_MS = 6 * 3600_000; // una fuente no disponible se reintenta más tarde
const FINAL = new Set(['verified', 'mismatch', 'unavailable']);

export function batchOptions(env = {}) {
  const num = (name, fallback) => (env[name] === undefined || env[name] === '' ? fallback : Number(env[name]));
  const o = {
    maxItems: num('RADARRISAS_BATCH_MAX_ITEMS', DEFAULTS.maxItems),
    maxPerSource: num('RADARRISAS_BATCH_MAX_PER_SOURCE', DEFAULTS.maxPerSource),
    budgetMs: num('RADARRISAS_BATCH_BUDGET_MS', DEFAULTS.budgetMs),
    sourceIntervalMs: num('RADARRISAS_BATCH_SOURCE_INTERVAL_MS', DEFAULTS.sourceIntervalMs),
  };
  const ok = Number.isInteger(o.maxItems) && o.maxItems >= 1 && o.maxItems <= LIMITS.maxItems
    && Number.isInteger(o.maxPerSource) && o.maxPerSource >= 1 && o.maxPerSource <= LIMITS.maxPerSource
    && Number.isInteger(o.budgetMs) && o.budgetMs >= 60_000 && o.budgetMs <= LIMITS.maxBudgetMs
    && Number.isInteger(o.sourceIntervalMs) && o.sourceIntervalMs >= LIMITS.minSourceIntervalMs && o.sourceIntervalMs <= 60_000;
  if (!ok) throw new Error('Límites del lote fuera de rango');
  return o;
}

/**
 * Une la salida de la asociación con las observaciones de la MISMA ejecución.
 * Exige coherencia completa (misma ejecución, mismos identificadores, misma
 * fuente por posición); cualquier discrepancia invalida el lote entero.
 */
export function buildPairs({ runId, observations, persisted, association }) {
  if (!UUID.test(runId ?? '')) throw new Error('Ejecución inválida');
  if (observations?.runId !== runId || persisted?.runId !== runId || association?.runId !== runId) throw new Error('Archivos de otra ejecución');
  if (persisted.complete !== true || association.complete !== true || association.dryRun !== false || association.errors !== 0) throw new Error('Asociación incompleta o en simulación');
  const obs = observations.observations, rec = persisted.observations, res = association.results;
  if (!Array.isArray(obs) || !Array.isArray(rec) || !Array.isArray(res) || obs.length !== rec.length || rec.length !== res.length) throw new Error('Recuentos incoherentes');
  const byId = new Map();
  rec.forEach((r, i) => {
    if (!UUID.test(r.id ?? '') || byId.has(r.id) || r.source !== obs[i].source || obs[i].run_id !== runId) throw new Error('Observación persistida incoherente');
    byId.set(r.id, obs[i]);
  });
  const pairs = [];
  const candidates = new Set();
  for (const r of res) {
    const o = byId.get(r.observationId);
    if (!o) throw new Error('Asociación con observación desconocida');
    if (!['inserted', 'existing'].includes(r.status)) continue; // sin candidata: no se verifica
    if (!UUID.test(r.candidateId ?? '') || candidates.has(r.candidateId)) throw new Error('Candidata ausente o repetida');
    candidates.add(r.candidateId);
    pairs.push({ observationId: r.observationId, candidateId: r.candidateId, source: o.source,
      sourceRecordId: o.source_record_id ?? null, eventDate: o.normalized_date ?? null,
      eventTime: o.normalized_time ? String(o.normalized_time).slice(0, 5) : null,
      dateStatus: o.date_status ?? 'unknown', synthetic: isExactC2Observation(o) });
  }
  return pairs;
}

/** Selección segura y determinista; devuelve también los motivos de exclusión. */
export function selectBatch({ pairs, checkpoint, verifierVersion, now = new Date(), options = DEFAULTS, allowSynthetic = false, allowedSources = null, coverageSources = null }) {
  const skipped = {};
  const skip = (reason) => { skipped[reason] = (skipped[reason] ?? 0) + 1; };
  const eligible = [];
  for (const p of pairs) {
    if (p.synthetic && !allowSynthetic) { skip('synthetic'); continue; }
    // Recuperación de una corrida con fuentes incompletas: solo las fuentes del alcance.
    if (allowedSources && !allowedSources.includes(p.source)) { skip('source_not_in_scope'); continue; }
    // Cobertura por fuente (propuesta C): una fuente incompleta en ESTA corrida no se verifica; jamás se sustituye por observaciones antiguas.
    if (coverageSources && !coverageSources.includes(p.source)) { skip('source_incomplete_coverage'); continue; }
    if (!VERIFIABLE_SOURCES.includes(p.source)) { skip('source_not_verifiable'); continue; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.eventDate ?? '') || !/^\d{2}:\d{2}$/.test(p.eventTime ?? '')) { skip('date_or_time_unknown'); continue; }
    const start = santiagoInstant(p.eventDate, p.eventTime);
    if (!Number.isFinite(start?.getTime()) || start.getTime() <= now.getTime()) { skip('performance_started_or_past'); continue; }
    const entry = checkpoint?.entries?.[p.observationId];
    if (entry) {
      if (['in_flight', 'outcome_unknown'].includes(entry.status)) { skip('pending_reconciliation'); continue; }
      const age = now.getTime() - Date.parse(entry.completedAt ?? '');
      const sameVersion = entry.verifierVersion === verifierVersion;
      if (sameVersion && ['verified', 'mismatch'].includes(entry.result) && age >= 0 && age < FRESH_MS) { skip('fresh_verification'); continue; }
      if (sameVersion && entry.result === 'unavailable' && age >= 0 && age < UNAVAILABLE_RETRY_MS) { skip('unavailable_backoff'); continue; }
    }
    eligible.push({ ...p, startMs: start.getTime() });
  }
  // Primero las funciones más próximas: son las que antes pierden valor.
  eligible.sort((a, b) => a.startMs - b.startMs || a.observationId.localeCompare(b.observationId));
  const perSource = {};
  const selected = [];
  for (const p of eligible) {
    if (selected.length >= options.maxItems) { skip('batch_limit'); continue; }
    if ((perSource[p.source] ?? 0) >= options.maxPerSource) { skip('source_limit'); continue; }
    perSource[p.source] = (perSource[p.source] ?? 0) + 1;
    const rest = { ...p };
    delete rest.startMs;
    selected.push(rest);
  }
  return { selected, skipped, considered: pairs.length };
}

/**
 * Ejecuta el lote en serie. Antes de cada solicitud con escritura persiste la
 * intención (`in_flight`) con su identificador de verificación; si el proceso
 * muere, la reanudación solo reconcilia en modo lectura y nunca reenvía.
 */
export async function runBatch({ selected, state, writeEnabled, verifierVersion, verify, claim, save, writeEvidence,
  now = () => new Date(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), options = DEFAULTS }) {
  const startedAt = now().getTime();
  const lastBySource = {};
  const outcomes = [];
  for (const pair of selected) {
    // El presupuesto incluye la espera de ritmo: nunca se inicia una solicitud
    // que empezaría fuera de plazo, y nunca se corta una en curso.
    const wait = Math.max(0, (lastBySource[pair.source] ?? -Infinity) + options.sourceIntervalMs - now().getTime());
    if (now().getTime() + wait - startedAt >= options.budgetMs) { outcomes.push({ ...pair, status: 'deferred_budget' }); continue; }
    if (wait > 0) await sleep(wait);
    if (writeEnabled) {
      let claimed;
      try { claimed = await claim(pair); } catch { claimed = { status: 'unknown' }; }
      if (claimed?.status !== 'claimed') {
        const status = claimed?.status === 'already_claimed' ? 'already_claimed' : claimed?.status === 'binding_conflict' ? 'claim_rejected' : 'claim_outcome_unknown';
        outcomes.push({ ...pair, status });
        continue;
      }
    }
    const verificationRunId = randomUUID();
    if (writeEnabled) {
      state.entries[pair.observationId] = { status: 'in_flight', verificationRunId, candidateId: pair.candidateId, verifierVersion, startedAt: now().toISOString() };
      await save(state);
    }
    let result;
    try { result = await verify({ ...pair, verificationRunId }); }
    catch { result = null; }
    lastBySource[pair.source] = now().getTime();
    const valid = result && result.observationId === pair.observationId && result.dryRun === !writeEnabled && FINAL.has(result.result)
      && (!writeEnabled || UUID.test(result.verificationId ?? ''));
    if (!valid) {
      // Con escritura, un error o una respuesta inválida puede haber persistido
      // igualmente: queda pendiente de reconciliación, nunca se reintenta.
      if (writeEnabled) { state.entries[pair.observationId] = { ...state.entries[pair.observationId], status: 'outcome_unknown' }; await save(state); }
      outcomes.push({ ...pair, status: writeEnabled ? 'outcome_unknown' : 'verification_error' });
      continue;
    }
    const completedAt = now().toISOString();
    state.entries[pair.observationId] = { status: 'completed', result: result.result, verificationRunId, verificationId: result.verificationId ?? null,
      candidateId: pair.candidateId, verifierVersion, dryRun: !writeEnabled, completedAt };
    await save(state);
    const evidence = evidenceRecord({ pair, result, verificationRunId, verifierVersion, completedAt });
    await writeEvidence(evidence);
    outcomes.push({ ...pair, status: 'completed', result: result.result, conflicts: result.conflicts ?? [] });
  }
  return outcomes;
}

/** Reconciliación de solo lectura de intenciones previas sin resultado. */
export async function reconcilePending({ state, lookup, save, now = () => new Date() }) {
  const out = [];
  for (const [observationId, entry] of Object.entries(state.entries)) {
    if (!['in_flight', 'outcome_unknown'].includes(entry.status)) continue;
    let found;
    try { found = await lookup({ observationId, verificationRunId: entry.verificationRunId }); } catch { found = { status: 'unknown' }; }
    if (found?.status === 'confirmed' && FINAL.has(found.result) && UUID.test(found.verification_id ?? '')) {
      state.entries[observationId] = { ...entry, status: 'completed', result: found.result, verificationId: found.verification_id, completedAt: found.checked_at ?? now().toISOString(), reconciled: true };
      out.push({ observationId, status: 'reconciled', result: found.result });
    } else {
      state.entries[observationId] = { ...entry, status: 'outcome_unknown', lastReconcileAt: now().toISOString() };
      out.push({ observationId, status: 'outcome_unknown' });
    }
    await save(state);
  }
  return out;
}

/** Evidencia individual por función: solo datos públicos de la fuente. */
export function evidenceRecord({ pair, result, verificationRunId, verifierVersion, completedAt }) {
  let fetchedHost = null;
  try { fetchedHost = result.fetchedUrl ? new URL(result.fetchedUrl).hostname : null; } catch { fetchedHost = null; }
  const attrs = result.attributes && typeof result.attributes === 'object' ? result.attributes : {};
  const keep = ['title', 'event_date', 'event_time', 'venue', 'commune', 'region', 'category', 'source_record_id', 'evidence_excerpt'];
  return {
    kind: 'radarrisas-independent-verification-evidence', version: 1,
    observationId: pair.observationId, candidateId: pair.candidateId, source: pair.source,
    performance: { date: pair.eventDate, time: pair.eventTime, dateStatus: pair.dateStatus },
    result: result.result, conflicts: Array.isArray(result.conflicts) ? result.conflicts : [],
    attributes: Object.fromEntries(keep.filter((k) => attrs[k] !== undefined).map((k) => [k, attrs[k]])),
    fetchedHost, verificationId: result.verificationId ?? null, verificationRunId, verifierVersion,
    dryRun: result.dryRun, completedAt,
    // Una verificación nunca es por sí sola autorización de publicación.
    publicationAuthority: false,
  };
}

export function batchMetrics({ runId, considered, selection, outcomes, writeEnabled, verifierVersion, startedAt, finishedAt }) {
  const count = (pred) => outcomes.filter(pred).length;
  const byResult = (r) => count((o) => o.result === r);
  const groups = (key) => {
    const g = {};
    for (const o of outcomes) {
      const k = o[key] ?? 'unknown';
      g[k] ??= { selected: 0, verified: 0, mismatch: 0, unavailable: 0, notCompleted: 0 };
      g[k].selected++;
      if (o.status === 'completed') g[k][o.result]++; else g[k].notCompleted++;
    }
    return g;
  };
  const verified = byResult('verified');
  const completed = count((o) => o.status === 'completed');
  return {
    kind: 'radarrisas-independent-batch-summary', version: 1, runId, writeEnabled, verifierVersion, startedAt, finishedAt,
    coverage: {
      pairs: considered, selected: selection.selected.length, completed,
      verified, mismatch: byResult('mismatch'), unavailable: byResult('unavailable'),
      notCompleted: outcomes.length - completed,
      completionRate: selection.selected.length ? completed / selection.selected.length : null,
      verifiedRate: completed ? verified / completed : null,
    },
    skipped: selection.skipped,
    statuses: Object.fromEntries([...new Set(outcomes.map((o) => o.status))].map((s) => [s, count((o) => o.status === s)])),
    bySource: groups('source'),
    byDateStatus: groups('dateStatus'),
    // Elegibilidad: la decide después el evaluador compartido con la ficha
    // completa (modo sombra). Aquí solo se cuenta la entrada que necesita.
    readyForEligibility: count((o) => o.status === 'completed' && o.result === 'verified' && !(o.conflicts ?? []).length),
    publicationAuthority: false,
  };
}
