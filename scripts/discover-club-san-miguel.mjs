import { writeFile } from 'node:fs/promises';
import { fetchJson } from './lib/http-client.mjs';
import { parseClubShows } from './lib/club-san-miguel.mjs';

const endpoint = 'https://linktree-premium-production.up.railway.app/api/shows';
const response = await fetchJson(endpoint, { timeoutMs: 15000, retries: 2, backoffMs: 600 });
const events = parseClubShows(response.json);
const result = { generatedAt: response.verifiedAt, source: endpoint, coverage: { pages: 1, pagination: 'not_exposed', count: events.length }, events };
await writeFile(new URL('../data/club-san-miguel-discovered.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result.coverage));
