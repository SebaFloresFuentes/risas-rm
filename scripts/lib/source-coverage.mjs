// D6 (etapa D): alerta de cobertura. Compara el número de funciones halladas
// por fuente con la ejecución anterior. Solo informa: no detiene ni cambia la
// ingesta, y una fuente con fallo sigue tratándose como evidencia ausente.

/**
 * @param {{ sources?: Array<{ name: string, status?: string, found?: number }> }} previous
 * @param {{ sources?: Array<{ name: string, status?: string, found?: number }> }} current
 * @param {{ minRatio?: number, minPrevious?: number }} options caída relativa y mínimo previo para alertar
 */
export function compareSourceCoverage(previous, current, { minRatio = 0.5, minPrevious = 5 } = {}) {
  const before = new Map((previous?.sources ?? []).map(s => [s.name, s]));
  const after = new Map((current?.sources ?? []).map(s => [s.name, s]));
  const alerts = [];
  for (const [name, prev] of before) {
    const now = after.get(name);
    const was = Number.isFinite(prev.found) ? prev.found : null;
    const is = Number.isFinite(now?.found) ? now.found : null;
    if (!now) { alerts.push({ source: name, kind: 'source_missing', before: was, after: null }); continue; }
    if (now.status && now.status !== 'success') { alerts.push({ source: name, kind: 'source_not_successful', status: now.status, before: was, after: is }); continue; }
    if (was !== null && is !== null && was >= minPrevious && is < was * minRatio) alerts.push({ source: name, kind: is === 0 ? 'coverage_zero' : 'coverage_drop', before: was, after: is });
  }
  for (const name of after.keys()) if (!before.has(name)) alerts.push({ source: name, kind: 'source_new', before: null, after: after.get(name).found ?? null });
  return { status: alerts.some(a => a.kind !== 'source_new') ? 'attention' : 'ok', alerts };
}
