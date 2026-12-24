import { randomUUID } from 'node:crypto';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { structuredEvidence } from './lib/structured-evidence.mjs';
import { artifactDigest, assertFeedRun } from './lib/pipeline-run.mjs';
import { assertOnlyC2, c2SyntheticMode, isExactC2Observation } from './lib/c2-synthetic.mjs';

const base = new URL('../data/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('discovery-source-manifest.json', base), 'utf8'));
const feed = JSON.parse(await readFile(new URL('unified-review-feed.json', base), 'utf8'));
const geography = JSON.parse(await readFile(new URL('rm-communes.json', base), 'utf8'));
if (!manifest.startedAt || Date.now() - Date.parse(manifest.startedAt) > 30 * 60 * 1000 || Date.parse(manifest.startedAt) > Date.now()) throw new Error('Se requiere un descubrimiento reciente para registrar evidencia nueva');
const usable = new Set(manifest.sources.filter(s => s.usable && s.status === 'success' && !s.resumed && /^sha256-[a-f0-9]{64}$/.test(s.extractorVersion ?? '')).map(s => s.name));
if (process.env.RADARRISAS_REQUIRE_PIPELINE_RUN === 'true' && !manifest.pipelineRun) throw new Error('Falta identidad de ejecución');
if (manifest.pipelineRun) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(manifest.pipelineRun.runId ?? '') || !Array.isArray(manifest.pipelineRun.receipts)) throw new Error('Identidad de ejecución inválida');
  assertFeedRun(feed,manifest.pipelineRun);
  for (const source of manifest.sources.filter(s => usable.has(s.name))) {
    const receipt = manifest.pipelineRun.receipts.find(r => r.source === source.name && r.stage === 'discovery');
    if (!receipt || receipt.runId !== manifest.pipelineRun.runId || receipt.status !== 'success' || !/^[a-z0-9-]+\.json$/.test(source.file ?? '') || receipt.digest !== artifactDigest(await readFile(new URL(source.file, base)))) throw new Error('Artefacto de descubrimiento inválido o modificado');
  }
}
const versions = Object.fromEntries(manifest.sources.map(s => [s.name, s.extractorVersion]));
const runId = manifest.pipelineRun?.runId ?? randomUUID();
const selected = (feed.events ?? []).filter(e => usable.has(e.source));
const extracted = selected.filter(e => e.observedAt && Date.parse(e.observedAt) >= Date.parse(manifest.startedAt) && Date.parse(e.observedAt) <= Date.parse(manifest.finishedAt)).map(e => structuredEvidence({ ...e, extractorVersion: versions[e.source] }, runId, e.observedAt, geography)).filter(Boolean);
const counts = new Map();
for (const item of extracted) {
  const key = JSON.stringify([item.source, item.origin_key, item.performance_key]);
  counts.set(key, (counts.get(key) ?? 0) + 1);
}
// Never merge ambiguous source identities: quarantine every member of the collision.
const observations = extracted.filter(item => counts.get(JSON.stringify([item.source, item.origin_key, item.performance_key])) === 1);
if (c2SyntheticMode()) assertOnlyC2(observations, isExactC2Observation, 'observaciones');
const output = { runId, observedAt: manifest.startedAt, missingTimestamps: selected.length - extracted.length, ambiguousIdentities: extracted.length - observations.length, missingOrIncompleteSources: manifest.sources.filter(s => !usable.has(s.name)).map(s => s.name), observations };
const temporary = new URL('event-evidence-observations.json.tmp', base);
await writeFile(temporary, JSON.stringify(output, null, 2) + '\n');
await rename(temporary, new URL('event-evidence-observations.json', base));
console.log(JSON.stringify({ runId, observations: observations.length, missingTimestamps: output.missingTimestamps, ambiguousIdentities: output.ambiguousIdentities, missingOrIncompleteSources: output.missingOrIncompleteSources }));
