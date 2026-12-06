// D0 (etapa D): métricas de solo lectura sobre los artefactos de una ejecución
// de descubrimiento. No conecta con Supabase ni con las fuentes: mide motivos
// de bloqueo, campos vacíos, procedencia y estado de la evidencia para comparar
// ejecuciones antes y después de cada cambio de extracción.

const countBy = (items, key) => {
  const out = {};
  for (const item of items) {
    const k = key(item);
    if (k === undefined) continue;
    out[String(k)] = (out[String(k)] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
};

const empty = value => value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
// El normalizador asigna este nombre provisional a las candidatas listas; no es
// un título real del espectáculo.
export const PLACEHOLDER_SHOW = 'Stand-up comedy';
const emptyField = (candidate, field) => empty(candidate[field]) || (field === 'show' && candidate.show === PLACEHOLDER_SHOW);

/**
 * @param {{ normalized: any, observations?: any, manifest?: any }} input
 */
export function candidateMetrics({ normalized, observations = null, manifest = null }) {
  if (!normalized || !Array.isArray(normalized.candidates) || !Array.isArray(normalized.needsVerification)) {
    throw new Error('normalized-candidates.json no tiene la forma esperada');
  }
  const ready = normalized.candidates;
  const blocked = normalized.needsVerification;
  const all = [...ready, ...blocked];
  const issues = blocked.flatMap(c => Array.isArray(c.issues) ? c.issues : []);
  const fields = ['comedian', 'show', 'event_date', 'event_time', 'venue', 'comuna', 'price_from'];
  const metrics = {
    totals: { candidates: all.length, readyForReview: ready.length, needsVerification: blocked.length, excluded: normalized.excluded?.length ?? 0, duplicates: normalized.duplicates?.length ?? 0 },
    issues: countBy(issues, x => x),
    issueCombinations: countBy(blocked, c => [...(c.issues ?? [])].sort().join('+') || '(ninguno)'),
    blockedByProvider: countBy(blocked, c => c.ticket_provider ?? '(sin proveedor)'),
    readyByProvider: countBy(ready, c => c.ticket_provider ?? '(sin proveedor)'),
    comedianNotConfirmedByProvider: countBy(blocked.filter(c => (c.issues ?? []).includes('comedian_not_confirmed')), c => c.ticket_provider ?? '(sin proveedor)'),
    emptyFields: Object.fromEntries(fields.map(f => [f, all.filter(c => emptyField(c, f)).length])),
    sourceIdVerified: countBy(all, c => Boolean(c.source_id_verified)),
    comedianIdentification: null,
    observations: null,
    sources: null,
  };
  if (Array.isArray(normalized.comedianIdentification)) {
    const ids = normalized.comedianIdentification;
    metrics.comedianIdentification = {
      status: countBy(ids, x => x.status),
      provenance: countBy(ids, x => x.provenance ?? '(ninguna)'),
      inferredWithSuggestion: ids.filter(x => x.status === 'inferred' && Array.isArray(x.names) && x.names.length).length,
    };
  }
  if (observations && Array.isArray(observations.observations)) {
    const obs = observations.observations;
    const fieldStatus = name => countBy(obs, o => o?.evidence?.fields?.[name]?.status ?? 'unknown');
    metrics.observations = {
      total: obs.length,
      dateStatus: countBy(obs, o => `${o.date_status}${o.year_inference_method ? ` (${o.year_inference_method})` : ''}`),
      sourceRecordId: countBy(obs, o => `${o.source}: ${o.source_record_id ? 'con ID' : 'sin ID'}`),
      fieldStatus: Object.fromEntries(['artists', 'venue', 'commune', 'original_time', 'comedy', 'region'].map(f => [f, fieldStatus(f)])),
      conflicts: countBy(obs.flatMap(o => o?.evidence?.conflicts ?? []), x => (typeof x === 'string' ? x : x?.field ?? JSON.stringify(x))),
    };
  }
  if (manifest && Array.isArray(manifest.sources)) {
    metrics.sources = Object.fromEntries(manifest.sources.map(s => [s.name, { status: s.status, found: s.found ?? null, errors: s.errors ?? null }]));
  }
  return metrics;
}

/** Diferencias numéricas entre dos métricas (b − a) de las claves comparables. */
export function compareMetrics(a, b) {
  const out = {};
  const walk = (x, y, path) => {
    const keys = new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})]);
    for (const k of keys) {
      const p = path ? `${path}.${k}` : k;
      const va = x?.[k];
      const vb = y?.[k];
      if ((typeof va === 'number' || va === undefined) && (typeof vb === 'number' || vb === undefined) && (va !== undefined || vb !== undefined)) {
        const d = (vb ?? 0) - (va ?? 0);
        if (d !== 0) out[p] = { before: va ?? 0, after: vb ?? 0, delta: d };
      } else if ((va && typeof va === 'object') || (vb && typeof vb === 'object')) {
        walk(va, vb, p);
      }
    }
  };
  walk(a, b, '');
  return out;
}
