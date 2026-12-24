import { readFile, writeFile, rename } from 'node:fs/promises';
import { fetchPage } from './lib/http-client.mjs';
import { canReuseTicketealoCheckpoint, parseTicketealoCalendar, parseTicketealoDetail, normalizeTicketealoLocation, ticketealoCheckpointKey } from './lib/ticketealo.mjs';

const checkpoint = new URL('../data/ticketealo-checkpoint.json', import.meta.url);
const output = new URL('../data/ticketealo-discovered.json', import.meta.url);
const listing = await fetchPage('https://ticketealo.cl/calendario', { timeoutMs: 15000, retries: 2, backoffMs: 800 });
const entries = parseTicketealoCalendar(listing.html);
let saved = {};
if (process.env.TICKETEALO_RESUME === 'true') {
  try { saved = JSON.parse(await readFile(checkpoint, 'utf8')).items ?? {}; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
const items = { ...saved };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
for (const entry of entries) {
  // Reusar solo la misma ficha y fecha, nunca HTML ni respuestas crudas.
  const key = ticketealoCheckpointKey(entry);
  if (canReuseTicketealoCheckpoint(saved, entry, process.env.TICKETEALO_REVALIDATE_COMEDY === 'true')) { items[key] = saved[key]; continue; }
  try {
    const url = `https://ticketealo.cl/events/${entry.slug}`;
    const response = await fetchPage(url, { timeoutMs: 15000, retries: 2, backoffMs: 800 });
    if (new URL(response.finalUrl).hostname !== 'ticketealo.cl' || new URL(response.finalUrl).pathname !== `/events/${entry.slug}`) throw new Error('La ficha redirigió fuera de su URL oficial');
    items[key] = { result: parseTicketealoDetail(response.html, entry), verifiedAt: response.verifiedAt };
  } catch (error) { items[key] = { error: error.message }; }
  const tmp = new URL('../data/ticketealo-checkpoint.json.tmp', import.meta.url);
  await writeFile(tmp, JSON.stringify({ items }, null, 2) + '\n');
  await rename(tmp, checkpoint);
  await pause(300);
}
const results = entries.map(entry => items[ticketealoCheckpointKey(entry)]).filter(Boolean);
const events = results.filter(x => x.result).map(x => ({ ...normalizeTicketealoLocation(x.result), observedAt: x.verifiedAt }));
const failures = results.filter(x => x.error).length;
const report = { generatedAt: listing.verifiedAt, source: 'https://ticketealo.cl/calendario', coverage: { catalogProducts: entries.length, processed: events.length, errors: failures, pagination: 'one public calendar payload across months; no pagination exposed', complete: failures === 0 }, events };
await writeFile(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ...report.coverage, comedyEvidence: events.filter(x => x.comedy).length, unknown: events.filter(x => x.availabilityStatus === 'unknown').length }));
if (failures) process.exitCode = 1;
