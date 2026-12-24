import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSourceCoverage } from '../lib/source-coverage.mjs';

const m = (...sources) => ({ sources: sources.map(([name, found, status = 'success']) => ({ name, found, status })) });

test('caídas bruscas, fuentes sin éxito o ausentes generan alerta; variaciones normales no', () => {
  const prev = m(['Comedy Pass', 100], ['PuntoTicket', 16], ['Ticketplus', 9], ['Palermo Teatro Bar', 40], ['Club San Miguel', 3]);
  const curr = m(['Comedy Pass', 92], ['PuntoTicket', 0], ['Ticketplus', 9, 'partial'], ['Club San Miguel', 0], ['Nueva', 4]);
  const r = compareSourceCoverage(prev, curr);
  assert.equal(r.status, 'attention');
  assert.deepEqual(r.alerts.map(a => [a.source, a.kind]), [['PuntoTicket', 'coverage_zero'], ['Ticketplus', 'source_not_successful'], ['Palermo Teatro Bar', 'source_missing'], ['Nueva', 'source_new']]);
  assert.equal(compareSourceCoverage(prev, prev).status, 'ok');
});
