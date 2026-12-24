// D6: pistas de cobertura de Atrápalo (solo la portada pública de entradas).
// Una única solicitud, sin reintentos; ante un desafío anti-bots registra
// `access_restricted` y termina sin error. No forma parte del flujo de
// descubrimiento ni produce candidatas.
//
//   node scripts/discover-atrapalo-leads.mjs [--offline <archivo.html>]
import { readFile, writeFile } from 'node:fs/promises';
import { fetchPage } from './lib/http-client.mjs';
import { atrapaloLeads } from './lib/atrapalo.mjs';

const url = 'https://www.atrapalo.cl/entradas/';
const offline = process.argv.indexOf('--offline');
const output = new URL('../data/atrapalo-leads.json', import.meta.url);
let result;
try {
  const html = offline >= 0 ? await readFile(process.argv[offline + 1], 'utf8') : (await fetchPage(url, { retries: 0, timeoutMs: 15000 })).html;
  const leads = atrapaloLeads(html, url);
  result = { generatedAt: new Date().toISOString(), source: 'Atrápalo', url, status: 'ok', mode: offline >= 0 ? 'offline' : 'live', leads: leads.length, comedyLeads: leads.filter(l => l.comedyHint).length, events: leads };
} catch (error) {
  if (error?.code !== 'access_restricted') throw error;
  result = { generatedAt: new Date().toISOString(), source: 'Atrápalo', url, status: 'access_restricted', reason: error.reason, leads: 0, comedyLeads: 0, events: [] };
}
await writeFile(output, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify({ status: result.status, leads: result.leads, comedyLeads: result.comedyLeads }));
