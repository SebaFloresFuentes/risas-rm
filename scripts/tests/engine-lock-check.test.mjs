import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateLockStatus, fetchLockStatus, runLockCheck, EXIT_OK, EXIT_DEVIATION, EXIT_INDETERMINATE } from '../../lib/engine-lock-check.mjs';
import { classifyControlError } from '../../lib/admin-control-errors.mjs';

const good = { ok: true, locked: true, released: false, config_rows: 1, mode: 'MANUAL', enabled: false, authorized_sources: {}, revision: 1, triggers: 6, reasons: [] };
const env = { NEXT_PUBLIC_SUPABASE_URL: 'https://stckxqupsgcaifpwpshv.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'k', SUPABASE_AUTOMATION_EMAIL: 'e@e.test', SUPABASE_AUTOMATION_PASSWORD: 'p', RADARRISAS_EXPECTED_SUPABASE_PROJECT: 'stckxqupsgcaifpwpshv' };
const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
const stub = (rpc) => { const calls = []; const fn = async (url) => { calls.push(String(url)); return String(url).includes('/auth/v1/') ? json(200, { access_token: 't' }) : rpc(); }; fn.calls = calls; return fn; };

test('solo MANUAL|false|{} con cerrojo cerrado y 6 disparadores es válido', () => {
  assert.deepEqual(evaluateLockStatus(good), { state: 'ok', ok: true, reasons: [] });
});
test('cualquier desviación falla cerrada y nunca es ok', () => {
  for (const patch of [{ mode: 'HYBRID' }, { enabled: true }, { authorized_sources: { Ticketplus: true } }, { released: true, locked: false }, { triggers: 5 }, { ok: false, reasons: ['x'] }, { config_rows: 2 }]) {
    const r = evaluateLockStatus({ ...good, ...patch });
    assert.equal(r.ok, false, JSON.stringify(patch)); assert.equal(r.state, 'deviation');
  }
});
test('configuración ausente o respuesta inválida es indeterminada, no éxito', () => {
  for (const bad of [null, undefined, 'x', {}, { ...good, config_rows: 0, mode: null }]) assert.equal(evaluateLockStatus(bad).state, 'indeterminate');
});
test('éxito: una autenticación y una sola llamada RPC (sin consultas repetitivas)', async () => {
  const fetchImpl = stub(() => json(200, good));
  const { code } = await runLockCheck(env, fetchImpl);
  assert.equal(code, EXIT_OK); assert.equal(fetchImpl.calls.length, 2);
});
test('desviación devuelve código 2 y error HTTP o autenticación devuelve 3, sin reintentos', async () => {
  assert.equal((await runLockCheck(env, stub(() => json(200, { ...good, mode: 'HYBRID' })))).code, EXIT_DEVIATION);
  const f500 = stub(() => json(500, null)); assert.equal((await runLockCheck(env, f500)).code, EXIT_INDETERMINATE); assert.equal(f500.calls.length, 2);
  const f404 = stub(() => json(404, null)); assert.equal((await runLockCheck(env, f404)).code, EXIT_INDETERMINATE);
  const bad = async () => json(401, { msg: 'no' }); assert.equal((await runLockCheck(env, bad)).code, EXIT_INDETERMINATE);
});
test('faltan credenciales o destino no autorizado: indeterminado y sin red', async () => {
  let called = false; const spy = async () => { called = true; return json(200, {}); };
  assert.equal((await runLockCheck({}, spy)).code, EXIT_INDETERMINATE);
  assert.equal((await runLockCheck({ ...env, NEXT_PUBLIC_SUPABASE_URL: 'https://otro.supabase.co' }, spy)).code, EXIT_INDETERMINATE);
  assert.equal(called, false);
});
test('un tiempo de espera agotado es indeterminado', async () => {
  const slow = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('timeout'))));
  // AbortSignal.timeout no mantiene vivo el proceso (Node 22 cancelaba la prueba y las siguientes). El temporizador lo mantiene
  // vivo y, si el corte no llegara, resuelve la carrera para que la aserción falle en vez de colgarse.
  let guardia;
  const sinCorte = new Promise((resolve) => { guardia = setTimeout(resolve, 5000); });
  await assert.rejects(Promise.race([fetchLockStatus(env, slow, 20), sinCorte]), /timeout/);
  clearTimeout(guardia);
  assert.equal((await runLockCheck(env, async () => { throw new Error('red'); })).code, EXIT_INDETERMINATE);
});
test('el script no corrige la configuración ni escribe: solo llama a la RPC de estado', () => {
  const src = readFileSync(new URL('../../lib/engine-lock-check.mjs', import.meta.url), 'utf8') + readFileSync(new URL('../check-engine-locked.mjs', import.meta.url), 'utf8');
  assert.match(src, /radarrisas_engine_lock_status_v1/);
  assert.doesNotMatch(src, /update_config|emergency_stop|set_automatic|\.from\(|PATCH|DELETE|hc-ping|Healthchecks/);
});
test('un fallo nunca imprime un resultado de éxito', () => {
  const src = readFileSync(new URL('../check-engine-locked.mjs', import.meta.url), 'utf8');
  assert.match(src, /if \(code !== EXIT_OK\)[\s\S]*::error::/); assert.match(src, /process\.exit\(code\)/);
});
test('los cuatro workflows comprueban el cerrojo tras instalar dependencias y antes de cualquier operación del ciclo', () => {
  for (const wf of ['discover-events', 'verify-commercial', 'staging-discover-events', 'staging-verify-commercial']) {
    // La modalidad «solo_cerrojo» (sin descubrimiento) tiene su propia prueba en workflow-solo-cerrojo.test.mjs.
    const text = readFileSync(new URL(`../../.github/workflows/${wf}.yml`, import.meta.url), 'utf8').replace(/\n  solo-cerrojo-validar:[\s\S]*?(?=\n  discover:\n)/, '');
    const install = text.indexOf('run: npm ci'), check = text.indexOf('node scripts/check-engine-locked.mjs');
    assert.ok(check > install && install > 0, wf);
    assert.equal((text.match(/check-engine-locked\.mjs/g) ?? []).length, 1, wf);
    const block = text.slice(text.lastIndexOf('- name:', check), check + 60);
    assert.doesNotMatch(block, /continue-on-error|\|\| true|if: always/, wf);
    for (const step of ['npm test', 'discover-ticketplus', 'apply-supabase-sync', 'verify-independent-batch', 'run-discovery-sources']) {
      const i = text.indexOf(step); if (i > 0 && !text.slice(0, i).includes('name: Comprobar cerrojo')) assert.fail(`${wf}: ${step} antes de la comprobación`);
    }
  }
});
test('el panel bloquea la activación y no depende solo de lo visual', () => {
  const page = readFileSync(new URL('../../app/admin/control/page.tsx', import.meta.url), 'utf8');
  const actions = readFileSync(new URL('../../app/admin/control/actions.ts', import.meta.url), 'utf8');
  assert.match(page, /unlocked \? <ConfigForm/); assert.match(page, /released === true/); assert.match(page, /data-testid="engine-locked"/);
  assert.match(actions, /engineUnlocked\(supabase\)/); assert.ok(actions.indexOf('engineUnlocked(supabase))') < actions.indexOf('radarrisas_admin_update_config_v1'));
  assert.match(actions, /emergencyStop[\s\S]*radarrisas_admin_emergency_stop_v1/);
  assert.doesNotMatch(actions.slice(actions.indexOf('export async function emergencyStop')), /engineUnlocked/);
});
test('el rechazo del cerrojo (PT423) se muestra como bloqueo, no como estado desconocido', () => {
  const r = classifyControlError({ code: 'PT423', message: 'engine_locked_v1' }, false);
  assert.equal(r.ok, false); assert.match(r.message, /bloqueado en v1\.0/);
});
test('migración y reversión: sin DDL destructivo sobre datos y con guardias', () => {
  const mig = readFileSync(new URL('../../supabase/migrations/202612200001_engine_lock_v1.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(mig, /drop table|delete from public|update public\./i);
  assert.match(mig, /enable always trigger/); assert.match(mig, /MANUAL\|false\|\{\}/);
  const unlock = readFileSync(new URL('../../supabase/drafts/engine-unlock-v1_1.template.sql', import.meta.url), 'utf8');
  assert.match(unlock, /<REFERENCIA/);
});
