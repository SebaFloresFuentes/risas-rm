import { writeFile } from 'node:fs/promises';
import { fetchPage } from './lib/http-client.mjs';
import { parsePalermoPage, normalizePalermoEvent } from './lib/palermo.mjs';

const origin = 'https://www.palermoteatrobar.cl';
const events = [];
const ids = new Set();
let totalPages = 1;
let pages = 0;
let observedAt = null;
for (let page = 1; page <= totalPages; page++) {
  const response = await fetchPage(`${origin}/?page=${page}`, { timeoutMs: 15000, retries: 2, backoffMs: 800 });
  if (new URL(response.finalUrl).hostname !== 'www.palermoteatrobar.cl') throw new Error('Redirección inesperada de cartelera Palermo');
  const result = parsePalermoPage(response.html);
  if (result.currentPage !== page || (page > 1 && result.totalPages !== totalPages)) throw new Error('Paginación Palermo inconsistente');
  totalPages = result.totalPages;
  observedAt = response.verifiedAt;
  for (const raw of result.events) {
    const event = normalizePalermoEvent(raw, observedAt);
    if (ids.has(event.sourceId)) throw new Error('ID de función repetido en páginas de Palermo');
    ids.add(event.sourceId); events.push(event);
  }
  pages++;
  if (page < totalPages) await new Promise(resolve => setTimeout(resolve, 400));
}
const report = { generatedAt: observedAt, source: origin, coverage: { pages, totalPages, catalogProducts: events.length, complete: pages === totalPages }, events };
await writeFile(new URL('../data/palermo-discovered.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ...report.coverage, comedy: events.filter(x => x.comedy).length, otherCategories: events.filter(x => !x.comedy).length }));
