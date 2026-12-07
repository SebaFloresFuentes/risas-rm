import test from 'node:test';
import assert from 'node:assert/strict';
import { commercialFreshness, COMMERCIAL_STALE_HOURS, COMMERCIAL_CRITICAL_HOURS } from '../../lib/automation-freshness.mjs';

const now = new Date('2026-12-06T15:00:00Z');
const ago = (h) => new Date(now.getTime() - h * 36e5).toISOString();

test('umbrales alineados con el monitor comercial (6 h + 2 h de tolerancia)', () => {
  assert.equal(COMMERCIAL_STALE_HOURS, 8);
  assert.equal(COMMERCIAL_CRITICAL_HOURS, 24);
});

test('clasifica la frescura por la última verificación intentada', () => {
  assert.equal(commercialFreshness({ latestAttemptAt: ago(1) }, now).level, 'ok');
  assert.equal(commercialFreshness({ latestAttemptAt: ago(8) }, now).level, 'ok');
  assert.equal(commercialFreshness({ latestAttemptAt: ago(8.5) }, now).level, 'stale');
  assert.equal(commercialFreshness({ latestAttemptAt: ago(24) }, now).level, 'stale');
  assert.equal(commercialFreshness({ latestAttemptAt: ago(25) }, now).level, 'critical');
});

test('sin datos o con fechas inválidas no afirma que la automatización funcione', () => {
  for (const latestAttemptAt of [null, undefined, '', 'no-es-fecha']) {
    const r = commercialFreshness({ latestAttemptAt }, now);
    assert.equal(r.level, 'unknown');
    assert.equal(r.hoursSinceAttempt, null);
  }
});

test('una verificación reciente con unknown no se interpreta como disponibilidad', () => {
  const r = commercialFreshness({ latestAttemptAt: ago(2), latestVerifiedAt: ago(30), upcomingEvents: 13, upcomingUnknown: 6 }, now);
  assert.equal(r.level, 'ok');
  assert.equal(r.hoursSinceVerified, 30);
  assert.equal(r.upcomingUnknown, 6);
  assert.equal(r.upcomingEvents, 13);
});

test('fechas futuras (reloj desfasado) no producen horas negativas', () => {
  assert.equal(commercialFreshness({ latestAttemptAt: ago(-2) }, now).hoursSinceAttempt, 0);
});

test('conteos no enteros se descartan', () => {
  const r = commercialFreshness({ latestAttemptAt: ago(1), upcomingEvents: 1.5, upcomingUnknown: null }, now);
  assert.equal(r.upcomingEvents, null);
  assert.equal(r.upcomingUnknown, null);
});
