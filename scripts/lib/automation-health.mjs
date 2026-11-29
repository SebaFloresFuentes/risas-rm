// Coverage is only known from the matching run artifact; a green job alone
// cannot prove all sources were complete.
export function classifyRun(run, report = null) {
  if (run.status !== 'completed') return 'in_progress';
  if (report?.kind === 'commercial' && report.verification) {
    const failures = Number(report.verification.failures ?? 0);
    const pages = Number(report.verification.uniquePagesFetched ?? 0);
    if (failures > 0) return pages > 0 && failures >= pages ? 'complete_failure' : 'partial_or_incomplete_coverage';
    if ((report.sync?.errors ?? 0) > 0) return 'partial_or_incomplete_coverage';
    return run.conclusion === 'success' ? 'success_verified' : 'failed';
  }
  const sources = Array.isArray(report?.sources) && report.sources.length ? report.sources : null;
  if (sources) {
    if (sources.some(s => typeof s.status !== 'string')) return run.conclusion === 'success' ? 'success_coverage_unknown' : 'failed';
    const bad = sources.filter(s => ['error', 'incomplete', 'empty_unverified'].includes(s.status));
    if (bad.length) return bad.length === sources.length ? 'complete_failure' : 'partial_or_incomplete_coverage';
    if ((report.sync?.errors ?? 0) > 0) return 'partial_or_incomplete_coverage';
  }
  if (run.conclusion !== 'success') return 'failed';
  return sources ? 'success_verified' : 'success_coverage_unknown';
}

export function classifyWindow(expectedAt, matchingRuns, toleranceMs) {
  const expected = Date.parse(expectedAt);
  if (!Number.isFinite(expected)) throw new Error('Fecha esperada inválida');
  const ordered = matchingRuns.map(r => ({ ...r, time: Date.parse(r.createdAt) })).filter(r => Number.isFinite(r.time) && r.time >= expected).sort((a, b) => a.time - b.time);
  if (!ordered.length) return 'no_observed_run';
  return ordered[0].time - expected <= toleranceMs ? 'observed_within_window' : 'possibly_delayed';
}
