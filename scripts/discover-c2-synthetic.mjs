// Staging-only extractor for the C.2 synthetic source. It reuses the Club San
// Miguel parser and the synthetic transport (exact host and paths, pinned DNS,
// TLS, size and redirect limits) and accepts only the exact fixture.
import { writeFile } from 'node:fs/promises';
import { parseClubShows } from './lib/club-san-miguel.mjs';
import { fetchStagingSyntheticSource } from './lib/independent-source-fetch.mjs';
import { C2_FIXTURE, c2SyntheticMode, isExactC2Event } from './lib/c2-synthetic.mjs';

if (!c2SyntheticMode()) throw new Error('El extractor sintético requiere RADARRISAS_C2_SYNTHETIC_ONLY=true y el proyecto de staging');

const response = await fetchStagingSyntheticSource(C2_FIXTURE.sourceUrl, process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT);
const events = parseClubShows(JSON.parse(response.body)).map((event) => ({
  ...event,
  // The synthetic listing is the source page of this performance.
  sourceUrl: C2_FIXTURE.sourceUrl,
  listingUrl: C2_FIXTURE.sourceUrl,
}));
if (events.length !== 1 || !isExactC2Event(events[0])) throw new Error('La fuente sintética no contiene exactamente la fixture autorizada');
const result = { generatedAt: new Date().toISOString(), source: C2_FIXTURE.sourceUrl, synthetic: true, coverage: { pages: 1, pagination: 'not_exposed', count: events.length }, events };
await writeFile(new URL('../data/club-san-miguel-discovered.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result.coverage));
