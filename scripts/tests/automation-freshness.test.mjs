import test from 'node:test';
import assert from 'node:assert/strict';
import { commercialFreshness, formatElapsed, COMMERCIAL_STALE_HOURS, COMMERCIAL_CRITICAL_HOURS } from '../../lib/automation-freshness.mjs';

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

test('menos de una hora se muestra en minutos; desde una hora, en horas', () => {
  assert.equal(formatElapsed(0), 'hace menos de 1 minuto');
  assert.equal(formatElapsed(59e3), 'hace menos de 1 minuto');
  assert.equal(formatElapsed(6e4), 'hace 1 minuto');
  assert.equal(formatElapsed(24 * 6e4), 'hace 24 minutos');
  assert.equal(formatElapsed(59 * 6e4 + 59e3), 'hace 59 minutos');
  assert.equal(formatElapsed(36e5), 'hace 1 h');
  assert.equal(formatElapsed(2.54 * 36e5), 'hace 2.5 h');
  assert.equal(formatElapsed(-5e3), 'hace menos de 1 minuto');
  assert.equal(formatElapsed(null), null);
  assert.equal(formatElapsed(Number.NaN), null);
});

test('la tarjeta usa minutos para verificaciones recientes', () => {
  const r = commercialFreshness({ latestAttemptAt: ago(0.4), latestVerifiedAt: ago(0.4) }, now);
  assert.equal(r.level, 'ok');
  assert.equal(r.message, 'Última verificación comercial hace 24 minutos.');
  assert.equal(r.verifiedLabel, 'hace 24 minutos');
  assert.equal(r.hoursSinceAttempt, 0.4);
  assert.equal(commercialFreshness({ latestAttemptAt: ago(30) }, now).message.includes('hace 30 h'), true);
  assert.equal(commercialFreshness({ latestAttemptAt: null }, now).verifiedLabel, null);
});

test('los mensajes no presentan como operativo el aviso por correo, aún no validado', () => {
  for (const h of [1, 9, 30]) assert.doesNotMatch(commercialFreshness({ latestAttemptAt: ago(h) }, now).message, /Healthchecks|correo/);
});

test('la aclaración de Healthchecks refleja la validación parcial sin generalizarla', async () => {
  const { readFileSync } = await import('node:fs');
  const tsx = readFileSync(new URL('../../components/admin/AutomationFreshness.tsx', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.match(tsx, /Producción-Discovery, Producción-Commercial y Staging-Discovery/);
  assert.match(tsx, /Scheduler de Cloudflare sigue sin confirmar/);
  assert.match(tsx, /no prueba que toda la automatización funcione/);
  assert.doesNotMatch(tsx, /aún no están validados|todos los monitores/);
});
