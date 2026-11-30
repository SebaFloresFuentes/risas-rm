import { randomUUID } from 'node:crypto';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { structuredEvidence } from './lib/structured-evidence.mjs';

const base = new URL('../data/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('discovery-source-manifest.json', base), 'utf8'));
const feed = JSON.parse(await readFile(new URL('unified-review-feed.json', base), 'utf8'));
const geography = JSON.parse(await readFile(new URL('rm-communes.json', base), 'utf8'));
if (!manifest.startedAt || Date.now() - Date.parse(manifest.startedAt) > 30 * 60 * 1000 || Date.parse(manifest.startedAt) > Date.now()) throw new Error('Se requiere un descubrimiento reciente para registrar evidencia nueva');
const usable = new Set(manifest.sources.filter(s => s.usable && s.status === 'success' && !s.resumed && /^sha256-[a-f0-9]{64}$/.test(s.extractorVersion ?? '')).map(s => s.name));
const versions = Object.fromEntries(manifest.sources.map(s => [s.name, s.extractorVersion]));
const runId = randomUUID();
const selected = (feed.events ?? []).filter(e => usable.has(e.source));
const extracted = selected.filter(e => e.observedAt && Date.parse(e.observedAt) >= Date.parse(manifest.startedAt) && Date.parse(e.observedAt) <= Date.parse(manifest.finishedAt)).map(e => structuredEvidence({ ...e, extractorVersion: versions[e.source] }, runId, e.observedAt, geography)).filter(Boolean);
const counts = new Map();
for (const item of extracted) {
  const key = JSON.stringify([item.source, item.origin_key, item.performance_key]);
  counts.set(key, (counts.get(key) ?? 0) + 1);
}
// Never merge ambiguous source identities: quarantine every member of the collision.
const observations = extracted.filter(item => counts.get(JSON.stringify([item.source, item.origin_key, item.performance_key])) === 1);
const output = { runId, observedAt: manifest.startedAt, missingTimestamps: selected.length - extracted.length, ambiguousIdentities: extracted.length - observations.length, missingOrIncompleteSources: manifest.sources.filter(s => !usable.has(s.name)).map(s => s.name), observations };
const temporary = new URL('event-evidence-observations.json.tmp', base);
await writeFile(temporary, JSON.stringify(output, null, 2) + '\n');
await rename(temporary, new URL('event-evidence-observations.json', base));
console.log(JSON.stringify({ runId, observations: observations.length, missingTimestamps: output.missingTimestamps, ambiguousIdentities: output.ambiguousIdentities, missingOrIncompleteSources: output.missingOrIncompleteSources }));
