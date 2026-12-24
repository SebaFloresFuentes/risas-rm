import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractAvailability, mergeCommercialObservation } from '../lib/availability-extractor.mjs';
import { decideRestock, observationForSubmission, restockEvidenceTier } from '../lib/restock-policy.mjs';
import {
  activeListingFromDate, activePerformances, isPerformanceFinished, performanceFinishedAt, santiagoDate, santiagoInstant,
} from '../../lib/performance-schedule.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const at = (iso) => new Date(iso);
const checkedAt = '2026-12-02T15:00:00.000Z';

// --- Ciclo de vida temporal (America/Santiago) ---------------------------

test('retira la función 120 min después de su inicio, en hora de Santiago', () => {
  const show = { event_date: '2026-12-10', event_time: '21:00:00' }; // verano: UTC-3
  assert.equal(performanceFinishedAt(show).toISOString(), '2026-12-11T02:00:00.000Z');
  assert.equal(isPerformanceFinished(show, at('2026-12-11T01:59:59Z')), false);
  assert.equal(isPerformanceFinished(show, at('2026-12-11T02:00:00Z')), true);
  // Invierno: UTC-4.
  assert.equal(performanceFinishedAt({ event_date: '2026-07-10', event_time: '21:00' }).toISOString(), '2026-07-11T03:00:00.000Z');
});

test('una función nocturna sigue activa después de medianoche hasta cumplir el margen', () => {
  const late = { event_date: '2026-12-06', event_time: '23:30' };
  const after = at('2026-12-07T03:45:00Z'); // 00:45 del 7 en Santiago
  assert.equal(santiagoDate(after), '2026-12-07');
  assert.equal(activeListingFromDate(after), '2026-12-06', 'la consulta incluye el día anterior');
  assert.equal(isPerformanceFinished(late, after), false);
  assert.equal(isPerformanceFinished(late, at('2026-12-07T04:30:00Z')), true);
  // Función a las 00:30: pertenece a su propia fecha, no al día anterior.
  assert.equal(performanceFinishedAt({ event_date: '2026-12-07', event_time: '00:30' }).toISOString(), '2026-12-07T05:30:00.000Z');
});

test('usa la hora de término confirmada, también si cruza la medianoche', () => {
  assert.equal(performanceFinishedAt({ event_date: '2026-12-06', event_time: '22:00', confirmedEndTime: '23:15' }).toISOString(), '2026-12-07T02:15:00.000Z');
  assert.equal(performanceFinishedAt({ event_date: '2026-12-06', event_time: '23:00', confirmed_end_time: '00:30' }).toISOString(), '2026-12-07T03:30:00.000Z');
  // Un término inválido no se usa: vuelve al margen de 120 min.
  assert.equal(performanceFinishedAt({ event_date: '2026-12-06', event_time: '20:00', confirmedEndTime: '25:00' }).toISOString(), '2026-12-07T01:00:00.000Z');
});

test('hora desconocida: visible hasta el final del día; fecha inválida nunca se oculta', () => {
  assert.equal(performanceFinishedAt({ event_date: '2026-12-06', event_time: null }).toISOString(), '2026-12-07T03:00:00.000Z');
  assert.equal(isPerformanceFinished({ event_date: '2026-12-06' }, at('2026-12-07T02:59:00Z')), false);
  assert.equal(isPerformanceFinished({ event_date: '2026-02-30', event_time: '20:00' }, at('2030-01-01T00:00:00Z')), false);
  assert.equal(isPerformanceFinished({ event_date: null }, at('2030-01-01T00:00:00Z')), false);
});

test('cambios de horario de Chile: hora repetida y hora inexistente', () => {
  // Fin del horario de verano 2026-04-05 00:00 → 2026-04-04 23:00: 23:30 se repite; se usa la segunda (como PostgreSQL), que nunca retira antes de tiempo.
  assert.equal(santiagoInstant('2026-04-04', '23:30').toISOString(), '2026-04-05T03:30:00.000Z');
  assert.equal(performanceFinishedAt({ event_date: '2026-04-04', event_time: '23:30' }).toISOString(), '2026-04-05T05:30:00.000Z');
  // Inicio del horario de verano 2026-09-06 00:00 → 01:00: 00:30 no existe.
  assert.equal(santiagoInstant('2026-09-06', '00:30').toISOString(), '2026-09-06T04:30:00.000Z');
  assert.equal(santiagoInstant('2026-09-06', '01:00').toISOString(), '2026-09-06T04:00:00.000Z');
});

test('la zona del equipo no altera el resultado', () => {
  const tz = process.env.TZ;
  try {
    for (const zone of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles']) {
      process.env.TZ = zone;
      assert.equal(performanceFinishedAt({ event_date: '2026-12-10', event_time: '21:00' }).toISOString(), '2026-12-11T02:00:00.000Z', zone);
      assert.equal(activeListingFromDate(at('2026-12-07T03:45:00Z')), '2026-12-06', zone);
    }
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
});

test('la cartelera activa conserva el orden, las funciones simultáneas y no borra nada', () => {
  const events = [
    { id: 'a', date: '2026-12-06', time: '19:00' },
    { id: 'b', date: '2026-12-06', time: '21:30' },
    { id: 'c', date: '2026-12-06', time: '21:30' },
    { id: 'd', date: '2026-12-07', time: '20:00' },
  ];
  const now = at('2026-12-07T00:00:00Z'); // 21:00 del 6
  assert.deepEqual(activePerformances(events, now).map((e) => e.id), ['b', 'c', 'd']);
  assert.equal(events.length, 4, 'no modifica la lista recibida');
});

// --- Reposición según la evidencia --------------------------------------

const cpPage = (stock) => `<main class="elementor-location-single product"><h1>Comedia 2 diciembre 2026 20:00 hrs</h1><form class="cart"><div class="woocommerce-grouped-product-list-item"><p class="stock">${stock}</p></div></form></main>`;
const jsonLd = (availability, startDate = '2026-12-02T20:00:00-03:00') => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Event', startDate, offers: { '@type': 'Offer', availability: `https://schema.org/${availability}` } })}</script>`;

test('nivel A: producto principal de Comedy Pass de la función y JSON-LD con fecha y hora', () => {
  const cp = extractAvailability(cpPage('Hay existencias'), { provider: 'Comedy Pass', startDate: '2026-12-02T20:00', checkedAt });
  assert.equal(cp.availabilityStatus, 'available');
  assert.equal(restockEvidenceTier(cp, { startDate: '2026-12-02T20:00' }), 'A');
  assert.deepEqual(decideRestock({ previousStatus: 'sold_out', first: cp, startDate: '2026-12-02T20:00' }), { action: 'restock', tier: 'A', reason: 'official_performance_evidence' });

  const ld = extractAvailability(`<html>${jsonLd('InStock')}</html>`, { provider: 'Ticketplus', startDate: '2026-12-02T20:00', checkedAt });
  assert.equal(ld.availabilitySource, 'json_ld');
  assert.equal(restockEvidenceTier(ld, { startDate: '2026-12-02T20:00' }), 'A');
  const ticketealo = { availabilityStatus: 'available', availabilityVerifiedAt: checkedAt, availabilityEvidence: ['ticketealo:visible_primary_available'] };
  assert.equal(restockEvidenceTier(ticketealo), 'A');
});

test('nivel B: evidencia genérica exige una segunda verificación concordante', () => {
  const generic = extractAvailability('<main><p>Últimas entradas para este show</p></main>', { provider: 'Otra', checkedAt });
  assert.equal(generic.availabilityStatus, 'limited');
  assert.equal(restockEvidenceTier(generic, { startDate: '2026-12-02T20:00' }), 'B');
  // JSON-LD sin hora conocida acepta nodos genéricos: no es de la función.
  const ldNoTime = extractAvailability(`<html>${jsonLd('InStock')}</html>`, { provider: 'Ticketplus', checkedAt });
  assert.equal(restockEvidenceTier(ldNoTime, { startDate: undefined }), 'B');

  const first = decideRestock({ previousStatus: 'sold_out', first: generic, startDate: '2026-12-02T20:00' });
  assert.equal(first.action, 'needs_second_check');
  assert.equal(decideRestock({ previousStatus: 'sold_out', first: generic, second: generic }).action, 'restock');
  assert.equal(decideRestock({ previousStatus: 'sold_out', first: generic, second: generic }).reason, 'two_consecutive_checks');
});

test('una señal desconocida, un fallo o una contradicción nunca confirman la reposición', () => {
  const generic = { availabilityStatus: 'available', availabilityVerifiedAt: checkedAt, availabilityEvidence: ['html:woocommerce_in_stock'] };
  const unknown = { availabilityStatus: 'unknown', availabilityCheckedAt: checkedAt, availabilityEvidence: [] };
  const soldOut = { availabilityStatus: 'sold_out', availabilityVerifiedAt: checkedAt, availabilityEvidence: ['html:explicit_whole_event_sold_out'] };
  assert.deepEqual(decideRestock({ previousStatus: 'sold_out', first: generic, second: unknown }), { action: 'hold', tier: 'B', reason: 'second_check_unknown' });
  assert.equal(decideRestock({ previousStatus: 'sold_out', first: generic, second: soldOut }).reason, 'second_check_contradicts');
  // Confirmado sin fecha de verificación no cuenta.
  assert.equal(decideRestock({ previousStatus: 'sold_out', first: generic, second: { ...generic, availabilityVerifiedAt: null } }).reason, 'second_check_unknown');
  // Página con JSON-LD «InStock» y marcador explícito de función agotada.
  const both = extractAvailability(`<html>${jsonLd('InStock')}<div class="event-status">Función agotada</div></html>`, { provider: 'Ticketplus', startDate: '2026-12-02T20:00', checkedAt });
  assert.equal(both.availabilityContradiction, true);
  assert.deepEqual(decideRestock({ previousStatus: 'sold_out', first: both, startDate: '2026-12-02T20:00' }), { action: 'hold', tier: null, reason: 'contradictory_evidence' });
  // Sin agotado previo la política no interviene.
  assert.equal(decideRestock({ previousStatus: 'available', first: generic }).action, 'not_applicable');
  assert.equal(decideRestock({ previousStatus: 'unknown', first: generic }).action, 'not_applicable');
  assert.equal(decideRestock({ previousStatus: 'sold_out', first: unknown }).action, 'not_applicable');
});

test('una reposición retenida se envía como desconocida y conserva el agotado vigente', () => {
  const generic = { availabilityStatus: 'available', availabilitySource: 'provider_html', availabilityVerifiedAt: checkedAt, availabilityCheckedAt: checkedAt, availabilityEvidence: ['html:woocommerce_in_stock'] };
  const held = observationForSubmission(generic, { action: 'hold', tier: 'B', reason: 'second_check_unknown' });
  assert.equal(held.availabilityStatus, 'unknown');
  assert.equal(held.availabilityVerifiedAt, null);
  assert.deepEqual(held.availabilityEvidence, ['html:woocommerce_in_stock', 'restock_withheld:second_check_unknown']);
  const previous = { availabilityStatus: 'sold_out', availabilityVerifiedAt: '2026-12-01T00:00:00Z' };
  const merged = mergeCommercialObservation(previous, held);
  assert.equal(merged.availabilityStatus, 'sold_out');
  assert.equal(merged.availabilityTransition, null);
  const applied = observationForSubmission(generic, { action: 'restock', tier: 'B', reason: 'two_consecutive_checks' });
  assert.equal(applied.availabilityStatus, 'available');
  assert.equal(mergeCommercialObservation(previous, applied).availabilityTransition, 'restocked');
  // Sin intervención de la política, la observación no se toca.
  const plain = { availabilityStatus: 'unknown', availabilityEvidence: [] };
  assert.equal(observationForSubmission(plain, { action: 'not_applicable', tier: null }), plain);
});

test('un fallo de la fuente no sobrescribe el último estado confirmado', () => {
  const previous = { priceFrom: 9000, priceCurrency: 'CLP', availabilityStatus: 'sold_out', availabilityVerifiedAt: '2026-12-01T00:00:00Z' };
  const merged = mergeCommercialObservation(previous, { priceFrom: null, availabilityStatus: 'unknown', availabilityCheckedAt: checkedAt });
  assert.equal(merged.availabilityStatus, 'sold_out');
  assert.equal(merged.priceFrom, 9000);
  assert.equal(merged.availabilityStale, true);
});

// --- Integración en el verificador y en el sitio ------------------------

test('el verificador aplica la política de reposición y omite funciones finalizadas', () => {
  const source = read('scripts/verify-published-commercial.mjs');
  assert.match(source, /decideRestock\(/);
  assert.match(source, /observationForSubmission\(first\.availability, decision\)/);
  assert.match(source, /isPerformanceFinished\(event, new Date\(now\)\)\) return false/);
  assert.match(source, /availability_status,availability_verified_at/);
  assert.match(source, /Math\.min\(restockRecheckSeconds, 300\)/, 'la espera de la segunda verificación está acotada');
  assert.doesNotMatch(source, /\.delete\(|archived_at: null/, 'no borra ni reactiva');
});

test('la cartelera pública retira funciones finalizadas y la ficha queda accesible como finalizada', () => {
  for (const file of ['components/EventsGrid.tsx', 'app/locales/page.tsx', 'app/eventos/[slug]/EventPageClient.tsx']) {
    const source = read(file);
    assert.match(source, /activeListingFromDate\(\)/, file);
    assert.match(source, /activePerformances\(/, file);
    assert.doesNotMatch(source, /todayInChile\(\)/, file);
  }
  const page = read('app/eventos/[slug]/EventPageClient.tsx');
  // La ruta es un envoltorio de servidor que declara la resolución por petición
  // (Cache Components exige marcar generateMetadata con datos sin caché).
  const route = read('app/eventos/[slug]/page.tsx');
  assert.match(route, /await connection\(\)/);
  assert.match(route, /<Suspense fallback=\{null\}>\s*<Connection \/>/);
  assert.match(route, /<EventPageClient params=\{params\} \/>/);
  assert.match(page, /const finished = archived \|\| isPerformanceFinished\(event\)/);
  // Ficha archivada: respaldo a la RPC pública solo si la tabla no la devuelve.
  assert.match(page, /if \(!error && !row\)[\s\S]*\.rpc\("radarrisas_public_event_v1", \{ p_slug: slug \}\)/);
  assert.match(page, /setArchived\(Boolean\(row\.archived_at\)\)/);
  assert.match(page, /Función finalizada/);
  assert.match(page, /event\.ticketUrl && !event\.soldOut && !finished/);
  // Destacados: la selección (vigentes y tope de dos) vive en lib/featured-events.mjs.
  const featured = read('components/FeaturedEvents.tsx');
  assert.match(featured, /activeListingFromDate\(\)/);
  assert.match(featured, /loadHighlights\(fetchRows\)/);
  assert.match(read('lib/featured-events.mjs'), /activePerformances\([\s\S]*\.slice\(0, HIGHLIGHTS_LIMIT\)/);
});

// --- Archivado por hora (etapa E) -------------------------------------------

test('el verificador archiva con la v2 y solo recurre a la v1 si la v2 no existe', async () => {
  const { archiveFinishedPerformances, ARCHIVE_RPC_V1, ARCHIVE_RPC_V2 } = await import('../lib/archive-finished.mjs');
  const calls = [];
  const ok = await archiveFinishedPerformances(async (name) => { calls.push(name); return 3; });
  assert.deepEqual(calls, [ARCHIVE_RPC_V2]);
  assert.equal(ok.rpc, ARCHIVE_RPC_V2);
  assert.equal(ok.result, 3);

  calls.length = 0;
  const missing = Object.assign(new Error('RPC falló con HTTP 404: Could not find the function'), { status: 404 });
  const fallback = await archiveFinishedPerformances(async (name) => {
    calls.push(name);
    if (name === ARCHIVE_RPC_V2) throw missing;
    return 1;
  });
  assert.deepEqual(calls, [ARCHIVE_RPC_V2, ARCHIVE_RPC_V1]);
  assert.equal(fallback.fallback, 'v2_not_installed');

  // Un rechazo de autorización o un fallo de la base no se oculta tras la v1.
  for (const status of [401, 403, 400, 500]) {
    calls.length = 0;
    const denied = Object.assign(new Error(`HTTP ${status}`), { status });
    await assert.rejects(archiveFinishedPerformances(async (name) => { calls.push(name); throw denied; }), denied);
    assert.deepEqual(calls, [ARCHIVE_RPC_V2], `HTTP ${status} no recurre a la v1`);
  }
  assert.match(read('scripts/apply-commercial-sync.mjs'), /archiveFinishedPerformances\(/);
  assert.doesNotMatch(read('scripts/apply-commercial-sync.mjs'), /radarrisas_archive_expired_events_v1/);
});

test('la metadata y el JSON-LD conservan la ficha archivada y no la indexan como próxima', () => {
  const loader = read('lib/public-event.ts');
  assert.match(loader, /\.eq\("verified", true\)/);
  assert.match(loader, /if \(error\) return null;[\s\S]*\.rpc\("radarrisas_public_event_v1", \{ p_slug: slug \}\)/);
  for (const file of ['app/eventos/[slug]/layout.tsx', 'components/EventJsonLd.tsx']) {
    assert.match(read(file), /loadPublicEventSummary\(slug\)/, file);
  }
  const layout = read('app/eventos/[slug]/layout.tsx');
  assert.match(layout, /const finished = Boolean\(event\.archived_at\) \|\| isPerformanceFinished\(event\)/);
  assert.match(layout, /finished \? \{ robots: \{ index: false, follow: true \} \}/);
});
