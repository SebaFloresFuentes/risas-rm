// Coordinación del programador externo (secciones B y C): validación de
// entradas e identidad con datos que solo GitHub puede aportar, y simulación de
// la semántica de concurrencia de GitHub Actions (un solo pendiente por grupo;
// el nuevo cancela al pendiente anterior) para demostrar qué ciclos se pierden
// y cómo se recuperan. Sin red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BOT_ACTOR_ID, FULL_COMMERCIAL_MAX_GAP_MINUTES, decideRun, isTrustedRun, parseSlot } from '../../scheduler/coordination.mjs';

const NOW = Date.parse('2026-12-07T11:20:00Z');
const BOT = { actorId: BOT_ACTOR_ID, actor: 'radarrisas-scheduler[bot]', triggeringActor: 'radarrisas-scheduler[bot]' };
const OWNER = { actorId: '49701603', actor: 'SebaFloresFuentes', triggeringActor: 'SebaFloresFuentes' };
const botRun = (id, slot, extra = {}) => ({ id, event: 'workflow_dispatch', display_title: `external_schedule ${slot}`, actor: { id: Number(BOT_ACTOR_ID) }, triggering_actor: { id: Number(BOT_ACTOR_ID) }, run_attempt: 1, status: 'queued', conclusion: null, created_at: new Date(NOW - 60_000).toISOString(), ...extra });
const cronRun = (id, cron, extra = {}) => ({ id, event: 'schedule', display_title: `schedule ${cron}`, actor: { id: 49701603 }, triggering_actor: { id: 49701603 }, run_attempt: 1, status: 'completed', conclusion: 'success', created_at: new Date(NOW - 30 * 60_000).toISOString(), ...extra });
const ext = (over = {}) => decideRun({ workflow: 'discover-events.yml', event: 'workflow_dispatch', ref: 'refs/heads/main', ...BOT, runAttempt: '1', runId: 500, nowMs: NOW, inputs: { trigger: 'external_schedule', slot: 'discovery@2026-12-07T11:17Z', write_enabled: false }, runs: [], ...over });

test('franja: formato estricto y fecha real', () => {
  assert.deepEqual(parseSlot('discovery@2026-12-07T11:17Z'), { cycle: 'discovery', ms: Date.parse('2026-12-07T11:17:00Z') });
  for (const bad of ['', 'discovery@2026-12-07T11:17', 'discovery@2026-13-07T11:17Z', 'discovery@2026-02-30T11:17Z', 'Discovery@2026-12-07T11:17Z', 'discovery@2026-12-07T11:17Z;rm', 'x@2026-12-07T11:17Z', null]) {
    assert.equal(parseSlot(bad), null, String(bad));
  }
});

test('B: identidad del bot solo por contextos de GitHub; entradas validadas', () => {
  assert.equal(ext().proceed, true);
  assert.equal(ext().reason, 'external_dispatch');
  const cases = [
    ['otro actor con trigger externo', { ...OWNER }, 'external_trigger_not_bot'],
    ['bot re-ejecutado por otro', { triggeringActor: 'colaborador', runAttempt: '2' }, 'rerun_by_other_actor'],
    ['despacho del bot con disparador distinto', { triggeringActor: 'colaborador' }, 'external_trigger_not_bot'],
    ['bot reejecuta su despacho', { runAttempt: '2' }, 'external_rerun'],
    ['intento inválido', { runAttempt: 'x' }, 'invalid_run_attempt'],
    ['escritura solicitada por el bot', { inputs: { trigger: 'external_schedule', slot: 'discovery@2026-12-07T11:17Z', write_enabled: true } }, 'external_write_requested'],
    ['franja antigua (repetición)', { inputs: { trigger: 'external_schedule', slot: 'discovery@2026-12-07T10:50Z' } }, 'stale_slot'],
    ['franja futura', { inputs: { trigger: 'external_schedule', slot: 'discovery@2026-12-07T11:30Z' } }, 'future_slot'],
    ['ciclo de otro workflow', { inputs: { trigger: 'external_schedule', slot: 'commercial@2026-12-07T11:17Z' } }, 'invalid_slot'],
    ['franja manipulada', { inputs: { trigger: 'external_schedule', slot: 'discovery@hoy' } }, 'invalid_slot'],
    ['trigger desconocido', { inputs: { trigger: 'admin' } }, 'invalid_trigger'],
    ['bot con trigger manual', { inputs: { trigger: 'manual' } }, 'bot_requires_external_trigger'],
    ['evento no soportado', { event: 'push' }, 'unsupported_event'],
    ['sin historial (API caída): falla cerrado', { runs: null }, 'no_evidence_fail_closed'],
  ];
  for (const [label, over, reason] of cases) {
    const d = ext(over);
    assert.equal(d.proceed, false, label);
    assert.equal(d.reason, reason, label);
  }
  // Despachos manuales habituales (sin horizonte: descubrimiento) continúan.
  for (const upcoming_hours of [undefined, '', '0']) {
    const d = decideRun({ workflow: 'discover-events.yml', event: 'workflow_dispatch', ...OWNER, runAttempt: '1', runId: 1, nowMs: NOW, inputs: { trigger: 'manual', slot: '', upcoming_hours }, runs: [] });
    assert.deepEqual([d.proceed, d.reason, d.upcomingHours], [true, 'manual_dispatch', '0'], String(upcoming_hours));
  }
  const manual36 = decideRun({ workflow: 'verify-commercial.yml', event: 'workflow_dispatch', ...OWNER, runAttempt: '1', runId: 1, nowMs: NOW, inputs: { trigger: 'manual', upcoming_hours: '36' }, runs: [] });
  assert.equal(manual36.upcomingHours, '36');
  assert.equal(decideRun({ workflow: 'staging-discover-events.yml', event: 'workflow_dispatch', ...OWNER, runAttempt: '1', runId: 1, nowMs: NOW, inputs: { trigger: '', slot: '' }, runs: [] }).proceed, true, 'staging manual');
  // Un humano no puede usar entradas reservadas al programador.
  assert.equal(decideRun({ workflow: 'discover-events.yml', event: 'workflow_dispatch', ...OWNER, runAttempt: '1', runId: 1, nowMs: NOW, inputs: { trigger: 'manual', slot: 'discovery@2026-12-07T11:17Z' }, runs: [] }).reason, 'slot_reserved_for_external');
  assert.equal(decideRun({ workflow: 'discover-events.yml', event: 'workflow_dispatch', ...OWNER, runAttempt: '1', runId: 1, nowMs: NOW, inputs: { trigger: 'manual', upcoming_hours: '36' }, runs: [] }).reason, 'invalid_upcoming_hours');
});

test('B: horizonte comercial coherente con la franja', () => {
  const base = { workflow: 'verify-commercial.yml', event: 'workflow_dispatch', ...BOT, runAttempt: '1', runId: 900, nowMs: NOW };
  const full = cronRun(1, '41 */3 * * *');
  assert.equal(decideRun({ ...base, inputs: { trigger: 'external_schedule', slot: 'commercial@2026-12-07T11:17Z', upcoming_hours: '36' }, runs: [] }).reason, 'upcoming_hours_mismatch');
  assert.equal(decideRun({ ...base, inputs: { trigger: 'external_schedule', slot: 'commercial_upcoming@2026-12-07T11:17Z', upcoming_hours: '0' }, runs: [] }).reason, 'upcoming_hours_mismatch');
  const up = decideRun({ ...base, inputs: { trigger: 'external_schedule', slot: 'commercial_upcoming@2026-12-07T11:17Z', upcoming_hours: '36' }, runs: [full] });
  assert.deepEqual([up.proceed, up.upcomingHours], [true, '36']);
});

test('B: títulos falsificados no cuentan como ciclos', () => {
  // Un colaborador despacha con trigger=external_schedule para fabricar el título.
  const forged = botRun(400, 'discovery@2026-12-07T11:17Z', { actor: { id: 1234 }, triggering_actor: { id: 1234 } });
  assert.equal(isTrustedRun(forged), false);
  assert.equal(ext({ runs: [forged] }).proceed, true, 'no bloquea la franja legítima');
  assert.equal(isTrustedRun({ ...cronRun(1, '17 12 * * *'), event: 'workflow_dispatch' }), false, '«schedule …» sin evento schedule');
  assert.equal(isTrustedRun(botRun(2, 'discovery@2026-12-07T11:17Z', { run_attempt: 2 })), false, 're-ejecución');
});

test('C: duplicados de la misma franja: continúa solo el de menor ID', () => {
  const slot = 'discovery@2026-12-07T11:17Z';
  // Pérdida de respuesta tras un despacho aceptado: el Worker reintenta y
  // GitHub crea una segunda ejecución con la misma franja.
  const first = botRun(500, slot);
  assert.equal(ext({ runId: 500, runs: [first, botRun(501, slot)] }).proceed, true, 'la primera continúa');
  const second = ext({ runId: 501, runs: [first, botRun(501, slot)] });
  assert.deepEqual([second.proceed, second.reason, second.duplicateOf], [false, 'duplicate_slot', 500]);
  // Tres despachos simultáneos: solo uno continúa.
  const three = [500, 501, 502].map((id) => botRun(id, slot));
  assert.deepEqual(three.map((r) => ext({ runId: r.id, runs: three }).proceed), [true, false, false]);
  // Si la primera fue cancelada, la siguiente toma el relevo (no se pierde el ciclo).
  const cancelled = botRun(500, slot, { status: 'completed', conclusion: 'cancelled' });
  assert.equal(ext({ runId: 501, runs: [cancelled, botRun(501, slot)] }).proceed, true);
  // Si la primera falló, un duplicado posterior no la repite (nunca se relanza un fallo).
  const failed = botRun(500, slot, { status: 'completed', conclusion: 'failure' });
  assert.equal(ext({ runId: 501, runs: [failed, botRun(501, slot)] }).reason, 'duplicate_slot');
  // Franjas distintas (ejecución que atraviesa dos franjas) son ciclos distintos.
  assert.equal(ext({ runId: 501, inputs: { trigger: 'external_schedule', slot: 'discovery@2026-12-07T11:18Z' }, runs: [first] }).proceed, true);
});

test('C: el cron de respaldo nunca se omite en la primera integración', () => {
  const base = { workflow: 'discover-events.yml', event: 'schedule', schedule: '17 12 * * *', ...OWNER, runAttempt: '1', runId: 700, nowMs: NOW };
  const covering = botRun(600, 'discovery@2026-12-07T11:17Z', { status: 'completed', conclusion: 'success' });
  assert.equal(decideRun({ ...base, externalPrimary: false, runs: [covering] }).proceed, true);
  assert.equal(decideRun({ ...base, externalPrimary: false, runs: null }).reason, 'no_evidence_fail_open');
  // Diseño futuro (EXTERNAL_PRIMARY=true): solo una externa correcta o en curso lo cubre.
  assert.equal(decideRun({ ...base, externalPrimary: true, runs: [covering] }).reason, 'covered_by_external');
  for (const conclusion of ['failure', 'cancelled', 'timed_out']) {
    assert.equal(decideRun({ ...base, externalPrimary: true, runs: [{ ...covering, conclusion }] }).proceed, true, conclusion);
  }
  assert.equal(decideRun({ ...base, schedule: '0 0 * * *', runs: [] }).proceed, true, 'cron desconocido: falla abierto');
  assert.equal(decideRun({ ...base, runAttempt: '2', triggeringActor: 'radarrisas-scheduler[bot]', runs: [] }).reason, 'rerun_by_other_actor');
});

// ---- Simulación de la concurrencia de GitHub Actions --------------------
// Grupo compartido solo por ejecuciones que pueden escribir. En cada grupo:
// una en curso y como máximo una pendiente; una nueva llegada cancela la
// pendiente anterior (cancel-in-progress: false no evita esto).
function simulate(arrivals, durationMin = 15) {
  const groups = new Map();
  const log = [];
  const events = [...arrivals].sort((a, b) => a.at - b.at);
  const finishUntil = (t) => {
    for (const g of groups.values()) {
      while (g.running && g.running.end <= t) {
        log.push({ ...g.running.run, outcome: 'completed', startedAt: g.running.start });
        const next = g.pending; g.pending = null;
        g.running = next ? { run: next, start: g.running.end, end: g.running.end + durationMin } : null;
      }
    }
  };
  for (const run of events) {
    finishUntil(run.at);
    const key = run.write ? 'write' : `readonly-${run.id}`;
    const g = groups.get(key) ?? { running: null, pending: null };
    groups.set(key, g);
    if (!g.running) g.running = { run, start: run.at, end: run.at + durationMin };
    else { if (g.pending) log.push({ ...g.pending, outcome: 'cancelled' }); g.pending = run; }
  }
  finishUntil(Infinity);
  return log;
}

test('C: un ensayo del programador nunca desplaza un ciclo con escritura', () => {
  // Cron y Cloudflare a la vez, más otro despacho externo: con grupos separados,
  // ningún ciclo con escritura se cancela.
  const log = simulate([
    { id: 1, at: 0, write: true, cycle: 'commercial' },
    { id: 2, at: 0, write: false, cycle: 'commercial' },
    { id: 3, at: 1, write: true, cycle: 'commercial_upcoming' },
    { id: 4, at: 2, write: false, cycle: 'commercial_upcoming' },
  ]);
  assert.deepEqual(log.filter((r) => r.write && r.outcome === 'cancelled'), []);
  // Contraejemplo: si compartieran grupo (diseño anterior), se perdería uno.
  const shared = simulate([1, 2, 3].map((id) => ({ id, at: id - 1, write: true })));
  assert.equal(shared.filter((r) => r.outcome === 'cancelled').length, 1, 'la serialización sola pierde ciclos');
});

test('C: un ciclo completo comercial perdido por la cola se recupera en la siguiente hora', () => {
  // Tres ciclos con escritura en la misma ventana: el completo pendiente es
  // cancelado por el horario. La coordinación lo detecta y la siguiente
  // ejecución horaria hace un ciclo completo.
  const log = simulate([
    { id: 10, at: 0, write: true, cycle: 'commercial_upcoming' },
    { id: 11, at: 5, write: true, cycle: 'commercial' },
    { id: 12, at: 8, write: true, cycle: 'commercial_upcoming' },
  ], 20);
  assert.equal(log.find((r) => r.id === 11).outcome, 'cancelled');
  const lastFullMs = NOW - (FULL_COMMERCIAL_MAX_GAP_MINUTES + 5) * 60_000;
  const runs = [cronRun(1, '41 */3 * * *', { created_at: new Date(lastFullMs).toISOString() }), cronRun(11, '41 */3 * * *', { status: 'completed', conclusion: 'cancelled' })];
  const next = decideRun({ workflow: 'verify-commercial.yml', event: 'schedule', schedule: '13 * * * *', ...OWNER, runAttempt: '1', runId: 13, nowMs: NOW, runs });
  assert.deepEqual([next.proceed, next.upcomingHours], [true, '0'], 'el horario se convierte en completo');
  const fresh = decideRun({ workflow: 'verify-commercial.yml', event: 'schedule', schedule: '13 * * * *', ...OWNER, runAttempt: '1', runId: 13, nowMs: NOW, runs: [cronRun(1, '41 */3 * * *')] });
  assert.equal(fresh.upcomingHours, '36', 'con un completo reciente se mantiene en 36 h');
  // Un completo fallido no cuenta como cobertura.
  const failed = decideRun({ workflow: 'verify-commercial.yml', event: 'schedule', schedule: '13 * * * *', ...OWNER, runAttempt: '1', runId: 13, nowMs: NOW, runs: [cronRun(1, '41 */3 * * *', { conclusion: 'failure' })] });
  assert.equal(failed.upcomingHours, '0');
});

test('C: ciclos distintos coincidiendo no se bloquean entre sí', () => {
  const runs = [botRun(800, 'commercial@2026-12-07T11:17Z', { status: 'in_progress' })];
  const d = decideRun({ workflow: 'verify-commercial.yml', event: 'workflow_dispatch', ...BOT, runAttempt: '1', runId: 801, nowMs: NOW, inputs: { trigger: 'external_schedule', slot: 'commercial_upcoming@2026-12-07T11:17Z', upcoming_hours: '36' }, runs });
  assert.equal(d.proceed, true);
});
