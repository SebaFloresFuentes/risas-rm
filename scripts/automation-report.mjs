import { readFile, writeFile } from 'node:fs/promises';
const base = new URL('../data/', import.meta.url);
async function read(name) { try { return JSON.parse(await readFile(new URL(name, base), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } }
const kind = process.argv[2];
if (!['discovery', 'commercial'].includes(kind)) throw new Error('Tipo de informe inválido');
let output;
if (kind === 'discovery') {
  const manifest = await read('discovery-source-manifest.json');
  const feed = await read('unified-review-feed.json');
  const normalized = await read('normalized-candidates.json');
  const plan = await read('supabase-sync-plan.json');
  const sync = await read('supabase-sync-result.json');
  if (!manifest) {
    const incomplete = { kind, generatedAt: new Date().toISOString(), mode: 'not_executed', sources: [], error: 'discovery_manifest_missing' };
    await writeFile(new URL('automation-report.json', base), JSON.stringify(incomplete, null, 2) + '\n');
    console.log(JSON.stringify(incomplete));
    process.exit(0);
  }
  const actionByKey = new Map((plan?.candidateActions ?? []).map(a => [a.idempotencyKey, a.candidate?.ticket_provider]));
  const entries = manifest.sources.map(source => {
    const observed = (feed?.events ?? []).filter(e => e.source === source.name);
    const actions = (sync?.results ?? []).filter(r => actionByKey.get(r.key) === source.name);
    const sourceErrors = (sync?.errors ?? []).filter(e => actionByKey.get(e.key) === source.name).length;
    const planned = (plan?.candidateActions ?? []).filter(a => a.candidate?.ticket_provider === source.name).length;
    const processed = Boolean(sync && (planned === 0 || actions.length + sourceErrors > 0));
    const statusCount = status => actions.filter(r => (r.result?.status ?? r.status) === status).length;
    return { ...source, future: feed ? observed.filter(e => ['review_candidate','needs_verification'].includes(e.status)).length : null,
      complete: normalized ? (normalized.candidates ?? []).filter(c => c.ticket_provider === source.name).length : null,
      incomplete: normalized ? (normalized.needsVerification ?? []).filter(c => c.ticket_provider === source.name).length : null,
      inserted: sync?.writesEnabled && processed ? statusCount('inserted') : null, existing: sync?.writesEnabled && processed ? statusCount('existing_candidate') + statusCount('existing_observation') + statusCount('existing_review') : null,
      historical: sync?.writesEnabled && processed ? statusCount('historical_confirmed') : null,
      queuedForReview: sync?.writesEnabled && processed ? statusCount('queued_review') + statusCount('existing_review') : null,
      possibleMatches: sync?.writesEnabled && processed && actions.every(r => r.historyClassification || r.status === 'historical_confirmed') ? actions.filter(r => ['possible_match', 'shared_url', 'reused_url', 'confirmed_performance', 'incomplete_source_record'].includes(r.historyClassification)).length : null,
      confirmedPrices: feed ? observed.filter(e => e.priceFrom !== null && e.priceFrom !== undefined && e.dateStatus !== 'inferred' && !['Comedy Pass', 'Club San Miguel', 'Palermo Teatro Bar'].includes(e.source)).length : null,
      confirmedAvailability: feed ? observed.filter(e => ['available','limited','sold_out'].includes(e.availabilityStatus)).length : null,
      soldOut: feed ? observed.filter(e => e.availabilityStatus === 'sold_out').length : null,
      restocked: null, writes: processed ? (sync.writesEnabled ? statusCount('inserted') : 0) : null, syncErrors: processed ? sourceErrors : null };
  });
  output = { kind, startedAt: manifest.startedAt, finishedAt: new Date().toISOString(), mode: sync?.mode ?? 'not_executed', sources: entries, sync: sync?.summary ?? null };
} else {
  const verification = await read('commercial-verification.json');
  const sync = await read('commercial-sync-result.json');
  output = { kind, startedAt: verification?.startedAt ?? null, durationMs: verification?.durationMs ?? null, generatedAt: new Date().toISOString(), mode: sync?.mode ?? 'not_executed', verification: verification?.summary ?? null, sync: sync?.summary ?? null,
    sources: [...new Set((verification?.observations ?? []).map(o => o.provider))].map(provider => {
      const items = verification.observations.filter(o => o.provider === provider);
      const urls = new Map(items.map(o => [o.sourceUrl, o.requestDurationMs]));
      return { name: provider, observations: items.length, durationMs: [...urls.values()].every(Number.isFinite) ? [...urls.values()].reduce((a, b) => a + b, 0) : null, errors: items.filter(o => (verification.failures ?? []).some(f => f.sourceUrl === o.sourceUrl)).length, confirmedPrices: items.filter(o => o.observed.priceFrom != null).length, available: items.filter(o => o.observed.availabilityStatus === 'available').length, limited: items.filter(o => o.observed.availabilityStatus === 'limited').length, soldOut: items.filter(o => o.observed.availabilityStatus === 'sold_out').length, unknown: items.filter(o => o.observed.availabilityStatus === 'unknown').length, restocked: items.filter(o => o.effective.availabilityTransition === 'restocked').length, writes: sync?.writesEnabled ? (sync.results ?? []).filter(r => items.some(o => o.eventId === r.eventId) && r.status === 'completed').length : 0 };
    }) };
}
await writeFile(new URL('automation-report.json', base), JSON.stringify(output, null, 2) + '\n');
console.log(JSON.stringify(output, null, 2));
