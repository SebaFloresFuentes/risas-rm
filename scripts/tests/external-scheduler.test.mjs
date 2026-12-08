// Prototipo del programador externo (Cloudflare Worker + GitHub App), con
// credenciales ficticias generadas en la prueba y un fetch simulado: nunca
// contacta GitHub, Cloudflare ni Healthchecks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import worker, { CYCLES, REPO, appJwt, dispatchWithRetry, runCycle, slotKey } from '../../scheduler/cloudflare-worker/dispatcher.mjs';
import { decideScheduledRun } from '../../scheduler/coordination.mjs';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
const ENV = { GITHUB_APP_ID: '123456', GITHUB_APP_INSTALLATION_ID: '987', GITHUB_APP_PRIVATE_KEY: PEM, HEALTHCHECKS_DISPATCHER_URL: 'https://hc.example.test/ping/fake' };
const NOW = Date.parse('2026-12-07T13:41:00Z');

function fakeGitHub({ runs = [], dispatchStatuses = [200], createdOnFailure = false } = {}) {
  const calls = [];
  const statuses = [...dispatchStatuses];
  const created = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body });
    const json = (status, body) => new Response(body === undefined ? '' : JSON.stringify(body), { status });
    if (url.startsWith('https://hc.example.test')) return json(200);
    if (url.includes('/access_tokens')) return json(201, { token: 'ghs_fake_installation_token' });
    if (url.includes('/runs?')) return json(200, { workflow_runs: [...runs, ...created] });
    if (url.endsWith('/dispatches')) {
      const status = statuses.shift() ?? 200;
      const slot = JSON.parse(init.body).inputs.slot;
      // Un 5xx puede llegar después de que GitHub creara la ejecución.
      if (status === 200 || createdOnFailure) created.push({ id: 100 + created.length, event: 'workflow_dispatch', status: 'queued', conclusion: null, display_title: `external_schedule ${slot}` });
      return status === 200 ? json(200, { workflow_run_id: 42 }) : json(status, { message: 'x' });
    }
    return json(404);
  };
  return { calls, fetchImpl };
}

test('el JWT de la App es RS256 válido, de corta duración y emitido por la App', async () => {
  const jwt = await appJwt(ENV.GITHUB_APP_ID, PEM, NOW);
  const [h, p, s] = jwt.split('.');
  const dec = (x) => JSON.parse(Buffer.from(x, 'base64url').toString());
  assert.deepEqual(dec(h), { alg: 'RS256', typ: 'JWT' });
  const payload = dec(p);
  assert.equal(payload.iss, '123456');
  assert.ok(payload.exp - payload.iat <= 600, 'GitHub admite como máximo 10 min');
  assert.ok(payload.iat <= NOW / 1000);
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), createPublicKey(privateKey), Buffer.from(s, 'base64url')));
  await assert.rejects(appJwt('1', '-----BEGIN RSA PRIVATE KEY-----\nAAAA\n-----END RSA PRIVATE KEY-----'), /PKCS#8/);
});

test('despacha el ciclo con el token de instalación, sin decidir el modo de escritura', async () => {
  const gh = fakeGitHub();
  const outcome = await runCycle('41 */3 * * *', ENV, { fetchImpl: gh.fetchImpl, nowMs: NOW });
  assert.equal(outcome.status, 'dispatched');
  const tokenCall = gh.calls.find((c) => c.url.includes('/access_tokens'));
  assert.deepEqual(JSON.parse(tokenCall.body), { repositories: ['risas-rm'], permissions: { actions: 'write' } });
  const dispatch = gh.calls.find((c) => c.url.endsWith('/dispatches'));
  assert.equal(dispatch.url, `https://api.github.com/repos/${REPO}/actions/workflows/verify-commercial.yml/dispatches`);
  assert.equal(dispatch.headers.authorization, 'Bearer ghs_fake_installation_token');
  const body = JSON.parse(dispatch.body);
  assert.equal(body.ref, 'main');
  assert.deepEqual(body.inputs, { trigger: 'external_schedule', upcoming_hours: '0', slot: 'commercial@2026-12-07T13:41Z' });
  assert.equal(outcome.slot, slotKey(CYCLES['41 */3 * * *'], NOW));
  assert.ok(!('write_enabled' in body.inputs), 'el programador nunca fuerza escrituras');
  assert.deepEqual(gh.calls.filter((c) => c.url.startsWith('https://hc')).map((c) => c.url), ['https://hc.example.test/ping/fake/start', 'https://hc.example.test/ping/fake']);
});

test('no despacha si ya hay una ejecución reciente del mismo workflow (duplicados)', async () => {
  const gh = fakeGitHub({ runs: [{ id: 7, event: 'schedule', status: 'in_progress', conclusion: null }] });
  const outcome = await runCycle('17 11 * * *', ENV, { fetchImpl: gh.fetchImpl, nowMs: NOW });
  assert.equal(outcome.status, 'skipped_recent_run');
  assert.equal(gh.calls.filter((c) => c.url.endsWith('/dispatches')).length, 0);
  const list = gh.calls.find((c) => c.url.includes('/runs?'));
  assert.match(list.url, /discover-events\.yml\/runs\?branch=main&created=%3E%3D2026-12-07T07%3A41%3A00\.000Z/);
  // Una ejecución cancelada no cuenta como cubierta.
  const cancelled = fakeGitHub({ runs: [{ id: 8, event: 'workflow_dispatch', status: 'completed', conclusion: 'cancelled' }] });
  assert.equal((await runCycle('17 11 * * *', ENV, { fetchImpl: cancelled.fetchImpl, nowMs: NOW })).status, 'dispatched');
});

test('la verificación de próximas 36 h no se solapa con la completa', async () => {
  const gh = fakeGitHub();
  const sameHour = await runCycle('13 * * * *', ENV, { fetchImpl: gh.fetchImpl, nowMs: Date.parse('2026-12-07T15:13:00Z') });
  assert.equal(sameHour.status, 'skipped_covered_by_full_cycle');
  assert.equal(gh.calls.length, 0);
  const other = await runCycle('13 * * * *', ENV, { fetchImpl: gh.fetchImpl, nowMs: Date.parse('2026-12-07T16:13:00Z') });
  assert.equal(other.status, 'dispatched');
  assert.deepEqual(JSON.parse(gh.calls.find((c) => c.url.endsWith('/dispatches')).body).inputs, { trigger: 'external_schedule', upcoming_hours: '36', slot: 'commercial_upcoming@2026-12-07T16:13Z' });
  // La completa no queda bloqueada por la de las :13 (28 min antes).
  assert.ok(CYCLES['41 */3 * * *'].minGapMinutes < 28);
});

test('reintenta solo el despacho ante 429/5xx y nunca ante un rechazo de autorización', async () => {
  const sleeps = [];
  const sleep = async (ms) => { sleeps.push(ms); };
  const transient = fakeGitHub({ dispatchStatuses: [502, 429, 200] });
  await dispatchWithRetry(transient.fetchImpl, 't', CYCLES['17 11 * * *'], { sleep });
  assert.deepEqual(sleeps, [1000, 2000]);
  for (const status of [401, 403, 404, 422]) {
    const denied = fakeGitHub({ dispatchStatuses: [status, 200] });
    await assert.rejects(dispatchWithRetry(denied.fetchImpl, 't', CYCLES['17 11 * * *'], { sleep }), new RegExp(`HTTP ${status}`));
    assert.equal(denied.calls.length, 1, `HTTP ${status} no se reintenta`);
  }
  const down = fakeGitHub({ dispatchStatuses: [503, 503, 503, 503] });
  await assert.rejects(dispatchWithRetry(down.fetchImpl, 't', CYCLES['17 11 * * *'], { sleep }), /HTTP 503/);
  assert.equal(down.calls.length, 3, 'máximo 2 reintentos');
});

test('un fallo avisa a Healthchecks sin exponer el token y se propaga', async () => {
  const gh = fakeGitHub({ dispatchStatuses: [403] });
  await assert.rejects(runCycle('17 11 * * *', ENV, { fetchImpl: gh.fetchImpl, nowMs: NOW }), /HTTP 403/);
  const fail = gh.calls.find((c) => c.url.endsWith('/fail'));
  assert.ok(fail);
  assert.doesNotMatch(String(fail.body), /ghs_|PRIVATE KEY/);
  await assert.rejects(runCycle('* * * * *', ENV, { fetchImpl: gh.fetchImpl, nowMs: NOW }), /no reconocido/);
});

test('el Worker no expone rutas HTTP y los cron coinciden con la configuración de ejemplo', async () => {
  assert.equal((await worker.fetch(new Request('https://x.test/'))).status, 404);
  const toml = readFileSync(new URL('../../scheduler/cloudflare-worker/wrangler.example.toml', import.meta.url), 'utf8');
  const crons = JSON.parse(/crons = (\[.*\])/.exec(toml)[1]);
  assert.deepEqual(crons.sort(), Object.keys(CYCLES).sort());
  assert.ok(crons.length <= 5, 'plan gratuito de Cloudflare: 5 Cron Triggers');
  assert.doesNotMatch(toml, /account_id|PRIVATE KEY|ghs_|ghp_/);
  // Ningún workflow ni secreto productivo se toca desde el prototipo.
  const source = readFileSync(new URL('../../scheduler/cloudflare-worker/dispatcher.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /SUPABASE|write_enabled\s*:/);
});

test('la autoprueba es solo de lectura, exige token y no despacha', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body });
    const json = (body) => new Response(JSON.stringify(body), { status: url.includes('/access_tokens') ? 201 : 200 });
    if (url.endsWith('/app')) return json({ id: 1, slug: 's', owner: { login: 'o' }, permissions: { actions: 'write', metadata: 'read' }, events: [] });
    if (url.endsWith('/app/installations')) return json([{ id: 987, account: { login: 'o' }, repository_selection: 'selected', permissions: {} }]);
    if (url.includes('/access_tokens')) return json({ token: 'ghs_fake', permissions: { metadata: 'read', actions: 'read' }, repository_selection: 'selected', expires_at: 'x' });
    if (url.includes('/installation/repositories')) return json({ repositories: [{ full_name: REPO }] });
    if (url.includes('/actions/workflows?')) return json({ workflows: [{ path: '.github/workflows/discover-events.yml', state: 'active' }] });
    return json({ workflow_runs: [] });
  };
  const ENVT = { ...ENV, SELFTEST_TOKEN: 'x'.repeat(40) };
  const req = (auth, method = 'POST', path = '/selftest') => new Request(`https://w.test${path}`, { method, headers: auth ? { authorization: `Bearer ${auth}` } : {} });
  assert.equal((await worker.fetch(req('x'.repeat(40)), ENV, null, { fetchImpl })).status, 404, 'sin secreto la ruta no existe');
  assert.equal((await worker.fetch(req('y'.repeat(40)), ENVT, null, { fetchImpl })).status, 404, 'token incorrecto');
  assert.equal((await worker.fetch(req(null), ENVT, null, { fetchImpl })).status, 404, 'sin token');
  assert.equal((await worker.fetch(req('x'.repeat(40), 'GET'), ENVT, null, { fetchImpl })).status, 404, 'solo POST');
  assert.equal((await worker.fetch(req('x'.repeat(5)), { ...ENV, SELFTEST_TOKEN: 'x'.repeat(5) }, null, { fetchImpl })).status, 404, 'secreto corto desactiva la ruta');
  assert.equal(calls.length, 0);
  const res = await worker.fetch(req('x'.repeat(40)), ENVT, null, { fetchImpl });
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.doesNotMatch(text, /ghs_|PRIVATE KEY/);
  assert.deepEqual(JSON.parse(text).result.repositories, [REPO]);
  assert.ok(calls.every((c) => c.method === 'GET' || c.url.includes('/access_tokens')), 'solo lecturas salvo el token');
  assert.ok(!calls.some((c) => /dispatches|rerun|cancel/.test(c.url)));
  const tokenReq = JSON.parse(calls.find((c) => c.url.includes('/access_tokens')).body);
  assert.deepEqual(tokenReq.permissions, { metadata: 'read', actions: 'read' });
});

test('un reintento tras un 5xx no duplica la ejecución si GitHub ya la había creado', async () => {
  const sleep = async () => {};
  const cycle = CYCLES['17 11 * * *'];
  const slot = slotKey(cycle, NOW);
  const gh = fakeGitHub({ dispatchStatuses: [502, 200], createdOnFailure: true });
  const result = await dispatchWithRetry(gh.fetchImpl, 't', cycle, { sleep, slot, nowMs: NOW });
  assert.equal(result.recovered, true);
  assert.equal(gh.calls.filter((c) => c.url.endsWith('/dispatches')).length, 1, 'no se despacha de nuevo');
  // Si el 5xx no creó nada, el reintento sí despacha (una sola vez).
  const lost = fakeGitHub({ dispatchStatuses: [502, 200] });
  const again = await dispatchWithRetry(lost.fetchImpl, 't', cycle, { sleep, slot, nowMs: NOW });
  assert.equal(again.workflow_run_id, 42);
  assert.equal(lost.calls.filter((c) => c.url.endsWith('/dispatches')).length, 2);
});

test('el cron de respaldo de GitHub se omite solo si una ejecución externa cubrió el ciclo', () => {
  const now = Date.parse('2026-12-07T12:20:00Z');
  const ext = (o) => ({ id: 1, event: 'workflow_dispatch', display_title: 'external_schedule discovery@2026-12-07T11:17Z', created_at: '2026-12-07T11:17:05Z', status: 'completed', conclusion: 'success', ...o });
  const base = { event: 'schedule', nowMs: now, windowMinutes: 360, selfRunId: 99 };
  assert.deepEqual(decideScheduledRun({ ...base, runs: [ext()] }), { proceed: false, reason: 'covered_by_external', runId: 1 });
  assert.equal(decideScheduledRun({ ...base, runs: [ext({ status: 'in_progress', conclusion: null })] }).proceed, false);
  for (const conclusion of ['failure', 'cancelled', 'skipped', 'timed_out']) {
    assert.equal(decideScheduledRun({ ...base, runs: [ext({ conclusion })] }).proceed, true, `externa ${conclusion}: el respaldo se ejecuta`);
  }
  assert.equal(decideScheduledRun({ ...base, runs: [ext({ created_at: '2026-12-07T05:00:00Z' })] }).proceed, true, 'fuera de la ventana');
  assert.equal(decideScheduledRun({ ...base, runs: [ext({ display_title: 'RadarRisas manual' })] }).proceed, true, 'un despacho manual no cubre el ciclo');
  assert.equal(decideScheduledRun({ ...base, runs: [] }).proceed, true, 'Cloudflare caído: corre el respaldo');
  assert.equal(decideScheduledRun({ ...base, runs: null }).proceed, true, 'sin evidencia: continúa');
  assert.equal(decideScheduledRun({ ...base, event: 'workflow_dispatch', runs: [ext()] }).proceed, true, 'los despachos no se omiten');
});

test('la ruta de ensayo de staging exige doble llave, despacha solo staging sin escritura y no avisa al check', async () => {
  const token = 'x'.repeat(40);
  const req = (auth) => new Request('https://w.test/staging-dispatch-test', { method: 'POST', headers: auth ? { authorization: `Bearer ${auth}` } : {} });
  const gh = fakeGitHub();
  // Sin STAGING_TEST_ENABLED: 404 y ninguna llamada.
  assert.equal((await worker.fetch(req(token), { ...ENV, SELFTEST_TOKEN: token }, {}, { fetchImpl: gh.fetchImpl })).status, 404);
  // Con token erróneo: 404.
  assert.equal((await worker.fetch(req('y'.repeat(40)), { ...ENV, SELFTEST_TOKEN: token, STAGING_TEST_ENABLED: 'true' }, {}, { fetchImpl: gh.fetchImpl })).status, 404);
  assert.equal(gh.calls.length, 0);
  const res = await worker.fetch(req(token), { ...ENV, SELFTEST_TOKEN: token, STAGING_TEST_ENABLED: 'true' }, {}, { fetchImpl: gh.fetchImpl });
  assert.equal(res.status, 200);
  const dispatches = gh.calls.filter((c) => c.url.endsWith('/dispatches'));
  assert.equal(dispatches.length, 1);
  assert.match(dispatches[0].url, /\/workflows\/staging-discover-events\.yml\/dispatches$/);
  const body = JSON.parse(dispatches[0].body);
  assert.equal(body.ref, 'codex/fase2-p0');
  assert.equal(body.inputs.trigger, 'external_schedule');
  assert.match(body.inputs.slot, /^discovery@\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/);
  assert.equal(body.inputs.write_enabled, undefined);
  assert.equal(gh.calls.filter((c) => c.url.startsWith('https://hc.example.test')).length, 0);
  assert.doesNotMatch(await res.text(), /ghs_|PRIVATE KEY/);
});

test('interruptor de emergencia del Worker: SCHEDULER_PAUSED=true no pide token ni despacha', async () => {
  const gh = fakeGitHub();
  const outcome = await runCycle('41 */3 * * *', { ...ENV, SCHEDULER_PAUSED: 'true' }, { fetchImpl: gh.fetchImpl, nowMs: Date.parse('2026-12-07T12:41:00Z') });
  assert.equal(outcome.status, 'paused');
  assert.equal(gh.calls.some((c) => c.url.includes('/access_tokens') || c.url.endsWith('/dispatches')), false);
  assert.equal(gh.calls.filter((c) => c.url.startsWith('https://hc.example.test')).length, 1, 'deja constancia en Healthchecks');
  // Cualquier otro valor no pausa.
  const gh2 = fakeGitHub();
  assert.equal((await runCycle('41 */3 * * *', { ...ENV, SCHEDULER_PAUSED: 'false' }, { fetchImpl: gh2.fetchImpl, nowMs: Date.parse('2026-12-07T12:41:00Z') })).status, 'dispatched');
});
