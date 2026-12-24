import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyBlockedCandidates } from '../lib/blocked-candidates.mjs';

const geography = JSON.parse(readFileSync(new URL('../../data/rm-communes.json', import.meta.url), 'utf8'));
const catalogue = [{ id: 'club', name: 'Club San Miguel', aliases: ['Club San Miguel'], address: 'Llano Subercaseaux 3597', commune: 'San Miguel', region: 'rm' }];
const c = (source, title, issues, extra = {}) => ({ ticket_provider: source, source_url: `https://x.test/${source}/${title.length}`, original_title: title, event_date: '2026-12-11', event_time: '22:30', issues, ...extra });
const id = (cand, status, names) => ({ source: cand.ticket_provider, source_url: cand.source_url, event_date: cand.event_date, event_time: cand.event_time, status, names });

test('clasifica sin modificar la entrada y sin confirmar nada', () => {
  const a = c('Club San Miguel', 'MEY ZAMORA EN EL CLUB', ['comedian_not_confirmed']);
  const b = c('Comedy Pass', 'MEY ZAMORA 11 DICIEMBRE 22:30 HRS. CLUB SAN MIGUEL', ['comedian_not_confirmed']);
  const solo = c('Comedy Pass', 'IGNACIO SOCIAS 15 DICIEMBRE', ['comedian_not_confirmed'], { event_date: '2026-12-15' });
  const bar = c('Ticketealo', 'COMEDIA DE BAR EN EL CLUB', ['comedian_not_confirmed']);
  const addr = c('Comedy Pass', 'X', ['venue_not_confirmed'], { venue: null, venue_address: 'Llano Subercaseaux #3597, San Miguel.', comuna: 'San Miguel' });
  const conflict = c('Ticketplus', 'Y', ['commune_not_confirmed'], { venue: 'Club San Miguel', venue_address: 'Independencia, Puente Alto', comuna: null });
  const price = c('Comedy Pass', 'Z', ['ticket_options_price_incomplete', 'venue_not_confirmed'], { venue: null, venue_address: 'Llano Subercaseaux 3597' });
  const normalized = { needsVerification: [a, b, solo, bar, addr, conflict, price], comedianIdentification: [id(a, 'inferred', ['Mey Zamora']), id(b, 'inferred', ['Mey Zamora']), id(solo, 'inferred', ['Ignacio Socias']), id(bar, 'unknown', [])] };
  const copy = structuredClone(normalized);
  const r = classifyBlockedCandidates(copy, { catalogue, geography });
  assert.deepEqual(copy, normalized);
  assert.deepEqual(r.rows.map(x => x.classification), ['resoluble_automaticamente', 'resoluble_automaticamente', 'requiere_corroboracion', 'duda_real', 'resoluble_automaticamente', 'duda_real', 'duda_real']);
  assert.equal(r.rows[5].reasons[0].category, 'duda_real_geografia_contradictoria');
  assert.equal(r.mode, 'read_only');
});
