// Cobertura real de franjas del programador externo (local, sin red):
// una ejecución solo cubre si realmente hizo el trabajo del ciclo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { runCycle } from '../../scheduler/cloudflare-worker/dispatcher.mjs';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ENV = { GITHUB_APP_ID: '1', GITHUB_APP_INSTALLATION_ID: '2', GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }), HEALTHCHECKS_DISPATCHER_URL: 'https://hc.example.test/ping/fake' };
const HOURLY = '13 * * * *'; const FULL = '41 */3 * * *';
const T_HOURLY = Date.parse('2026-12-15T13:13:30Z');
const T_FULL = Date.parse('2026-12-15T12:41:30Z');
const iso = (ms) => new Date(ms).toISOString();
const COORD = (conclusion = 'success') => ({ name: 'Coordinar ciclo', status: 'completed', conclusion, started_at: '2026-12-15T12:00:00Z' });
const MAIN = (o = {}) => ({ name: 'Verificar precios y disponibilidad', status: 'completed', conclusion: 'success', started_at: iso(T_HOURLY - 5 * 60_000), ...o });

function github({ runs = [], jobs = {}, jobsFail = false, listFail = false } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body });
    const json = (status, body) => new Response(body === undefined ? '' : JSON.stringify(body), { status });
    if (url.startsWith('https://hc.example.test')) return json(200);
    if (url.includes('/access_tokens')) return json(201, { token: 'ghs_fake' });
    if (url.includes('/jobs?')) { if (jobsFail) return json(500, { message: 'x' }); const id = Number(url.match(/runs\/(\d+)\/jobs/)[1]); return json(200, { jobs: jobs[id] ?? [] }); }
    if (url.includes('/runs?')) return listFail ? json(500, { message: 'x' }) : json(200, { workflow_runs: runs });
    if (url.endsWith('/dispatches')) return json(200, { workflow_run_id: 4242 });
    return json(404);
  };
  return { calls, fetchImpl, dispatches: () => calls.filter((c) => c.url.endsWith('/dispatches')) };
}
const cron = (id, schedule, o = {}) => ({ id, event: 'schedule', display_title: `schedule ${schedule}`, status: 'completed', conclusion: 'success', run_attempt: 1, created_at: '2026-12-15T13:00:00Z', ...o });
const bot = (id, slot, o = {}) => ({ id, event: 'workflow_dispatch', display_title: `external_schedule ${slot}`, actor: { id: 366163256 }, triggering_actor: { id: 366163256 }, status: 'completed', conclusion: 'success', run_attempt: 1, created_at: '2026-12-15T13:00:00Z', ...o });
const go = (gh, cronExpr = HOURLY, env = ENV, now = T_HOURLY) => runCycle(cronExpr, env, { fetchImpl: gh.fetchImpl, nowMs: now });

test('una ejecución de cron omitida por coordinate NO cubre la franja siguiente (hueco F6)', async () => {
  const gh = github({ runs: [cron(1, HOURLY, { created_at: iso(T_HOURLY - 20 * 60_000) })], jobs: { 1: [COORD(), MAIN({ conclusion: 'skipped', started_at: null })] } });
  const out = await go(gh);
  assert.equal(out.status, 'dispatched');
  assert.deepEqual(out.ignored, { skipped: 1 });
  assert.equal(gh.dispatches().length, 1);
});

test('una ejecución que sí trabajó dentro del intervalo cubre y evita el duplicado', async () => {
  const gh = github({ runs: [cron(1, HOURLY)], jobs: { 1: [COORD(), MAIN()] } });
  const out = await go(gh);
  assert.equal(out.status, 'skipped_recent_run'); assert.equal(out.runId, 1); assert.equal(out.event, 'schedule');
  assert.equal(gh.dispatches().length, 0);
});

test('ejecución tardía: cubre solo por cuándo trabajó, nunca por su franja nominal ni su fecha de creación', async () => {
  // creada hace 8 min (tardía respecto de su franja), pero su trabajo empezó fuera del intervalo de 25 min
  const old = github({ runs: [cron(1, HOURLY, { created_at: iso(T_HOURLY - 8 * 60_000) })], jobs: { 1: [COORD(), MAIN({ started_at: iso(T_HOURLY - 40 * 60_000) })] } });
  assert.equal((await go(old)).status, 'dispatched');
  assert.deepEqual((await go(old)).ignored, { stale: 1 });
  // tardía pero ejecutada dentro del intervalo: los datos son recientes, cubre
  const fresh = github({ runs: [cron(2, HOURLY, { created_at: iso(T_HOURLY - 20 * 60_000) })], jobs: { 2: [COORD(), MAIN({ started_at: iso(T_HOURLY - 18 * 60_000) })] } });
  assert.equal((await go(fresh)).status, 'skipped_recent_run');
});

test('canceladas no cubren; fallidas no cubren pero tampoco se reintentan', async () => {
  const canc = github({ runs: [cron(1, HOURLY, { conclusion: 'cancelled' })] });
  const o1 = await go(canc); assert.equal(o1.status, 'dispatched'); assert.deepEqual(o1.ignored, { cancelled: 1 });
  assert.equal(canc.calls.filter((c) => c.url.includes('/jobs?')).length, 0, 'sin llamadas inútiles');
  for (const gh of [github({ runs: [cron(2, HOURLY, { conclusion: 'failure' })] }), github({ runs: [cron(3, HOURLY)], jobs: { 3: [COORD(), MAIN({ conclusion: 'failure' })] } })]) {
    const out = await go(gh);
    assert.equal(out.status, 'skipped_recent_failed'); assert.equal(gh.dispatches().length, 0);
  }
  // una fallida más antigua no tapa una cobertura real posterior
  const mixed = github({ runs: [cron(5, HOURLY, { conclusion: 'failure' }), cron(6, HOURLY)], jobs: { 6: [COORD(), MAIN()] } });
  assert.equal((await go(mixed)).status, 'skipped_recent_run');
});

test('activas: con trabajo en curso o coordinación pendiente cubren; omitidas en curso no', async () => {
  const running = github({ runs: [bot(1, 'commercial_upcoming@2026-12-15T13:13Z', { status: 'in_progress', conclusion: null })], jobs: { 1: [COORD(), MAIN({ status: 'in_progress', conclusion: null, started_at: iso(T_HOURLY - 1000) })] } });
  assert.equal((await go(running)).status, 'skipped_recent_run');
  const pending = github({ runs: [cron(2, HOURLY, { status: 'queued', conclusion: null })], jobs: { 2: [] } });
  assert.equal((await go(pending)).status, 'skipped_recent_run', 'carrera: coordinate aún no decidió; se evita el duplicado');
  const skipping = github({ runs: [cron(3, HOURLY, { status: 'in_progress', conclusion: null })], jobs: { 3: [COORD(), MAIN({ status: 'completed', conclusion: 'skipped', started_at: null })] } });
  assert.equal((await go(skipping)).status, 'dispatched');
});

test('el ciclo de próximas 36 h no cubre al completo; el completo cubre a ambos', async () => {
  const upcomingRun = github({ runs: [cron(1, HOURLY, { created_at: '2026-12-15T12:30:00Z' })], jobs: { 1: [COORD(), MAIN({ started_at: iso(T_FULL - 12 * 60_000) })] } });
  const full = await go(upcomingRun, FULL, ENV, T_FULL);
  assert.equal(full.status, 'dispatched'); assert.deepEqual(full.ignored, { incompatible: 1 });
  const fullRun = github({ runs: [cron(2, FULL, { created_at: '2026-12-15T12:30:00Z' })], jobs: { 2: [COORD(), MAIN({ started_at: iso(T_HOURLY - 10 * 60_000) })] } });
  assert.equal((await go(fullRun)).status, 'skipped_recent_run');
});

test('un despacho previo del propio bot para la misma franja evita el duplicado; uno omitido no', async () => {
  const dup = github({ runs: [bot(1, 'commercial_upcoming@2026-12-15T13:13Z', { status: 'queued', conclusion: null })], jobs: { 1: [] } });
  assert.equal((await go(dup)).status, 'skipped_recent_run');
  const dupSkipped = github({ runs: [bot(2, 'commercial_upcoming@2026-12-15T13:00Z')], jobs: { 2: [COORD(), MAIN({ conclusion: 'skipped', started_at: null })] } });
  assert.equal((await go(dupSkipped)).status, 'dispatched');
});

test('si GitHub no permite comprobar el trabajo, se conserva la cautela (sin duplicar) y se avisa', async () => {
  const gh = github({ runs: [cron(1, HOURLY)], jobsFail: true });
  const out = await go(gh);
  assert.equal(out.status, 'skipped_recent_run'); assert.equal(out.unverified, true); assert.equal(gh.dispatches().length, 0);
});

test('manual o título no reconocido: cautela anterior (cubre si trabajó)', async () => {
  const gh = github({ runs: [{ id: 1, event: 'workflow_dispatch', display_title: 'RadarRisas - Verificación comercial', status: 'completed', conclusion: 'success', created_at: '2026-12-15T13:05:00Z', actor: { id: 49701603 } }], jobs: { 1: [COORD(), MAIN()] } });
  assert.equal((await go(gh)).status, 'skipped_recent_run');
});

test('presupuesto gratuito: pocas llamadas por invocación y ninguna escritura salvo el despacho', async () => {
  const runs = Array.from({ length: 10 }, (_, i) => cron(i + 1, HOURLY, { conclusion: 'cancelled' }));
  const gh = github({ runs: [...runs.slice(0, 5), ...Array.from({ length: 5 }, (_, i) => cron(20 + i, HOURLY))], jobs: Object.fromEntries(Array.from({ length: 5 }, (_, i) => [20 + i, [COORD(), MAIN({ conclusion: 'skipped', started_at: null })]])) });
  await go(gh);
  assert.ok(gh.calls.length <= 20, `${gh.calls.length} subrequests (límite 50)`);
  assert.equal(gh.dispatches().length, 1);
  assert.ok(gh.calls.every((c) => c.method === 'GET' || /access_tokens|\/dispatches$|hc\.example\.test/.test(c.url)), 'solo token, despacho y pings');
});

test('SCHEDULER_PAUSED: no consulta GitHub ni despacha y avisa a Healthchecks sin /start', async () => {
  const gh = github({ runs: [cron(1, HOURLY)] });
  const out = await go(gh, HOURLY, { ...ENV, SCHEDULER_PAUSED: 'true' });
  assert.equal(out.status, 'paused');
  assert.equal(gh.calls.filter((c) => !c.url.startsWith('https://hc.')).length, 0);
  assert.deepEqual(gh.calls.map((c) => c.url), ['https://hc.example.test/ping/fake']);
});

test('Healthchecks: omisión y fallida son éxitos informados; un error de lista es /fail', async () => {
  const skip = github({ runs: [cron(1, HOURLY)], jobs: { 1: [COORD(), MAIN()] } });
  await go(skip);
  assert.deepEqual(skip.calls.filter((c) => c.url.startsWith('https://hc.')).map((c) => c.url.replace('https://hc.example.test/ping/fake', '') || '(éxito)'), ['/start', '(éxito)']);
  const bad = github({ listFail: true });
  await assert.rejects(go(bad), /HTTP 500/);
  assert.ok(bad.calls.some((c) => c.url.endsWith('/fail')));
  assert.equal(bad.dispatches().length, 0);
});

test('escenario de coexistencia: cron retrasado y omitido 20 min antes de la franja del Worker no la deja sin cubrir', async () => {
  // Cron de las :13 llegó con 47 min de retraso (13:00 para la franja de las 12:13), coordinate lo omitió por haber cobertura externa
  const gh = github({ runs: [cron(10, HOURLY, { created_at: '2026-12-15T12:58:00Z' })], jobs: { 10: [COORD(), MAIN({ conclusion: 'skipped', started_at: null })] } });
  const out = await go(gh);
  assert.equal(out.status, 'dispatched');
  assert.match(JSON.parse(gh.dispatches()[0].body).inputs.slot, /^commercial_upcoming@2026-12-15T13:13Z$/);
});
