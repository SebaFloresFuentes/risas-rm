import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ACL_DENIED_TABLES, EXPECTED_AUTHENTICATED_RPC, READ_ONLY_RPC, RLS_TABLES, decodeClaims, guardedRequest, runNonAdminReadChecks,
} from '../lib/c1-nonadmin-read.mjs';

const USER = 'b09688cb-1a97-4ba8-98c3-6a91526c009d';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (claims) => `${b64({ alg: 'HS256' })}.${b64({ role: 'authenticated', sub: USER, ...claims })}.firma`;
const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

// PostgREST simulado con el comportamiento esperado de un no-admin en staging; `tweak` permite introducir desviaciones.
function fakeStaging(tweak = {}) {
  const calls = [];
  const request = async (method, path, { headers = {} } = {}) => {
    calls.push({ method, path });
    const t = tweak[path.split('?')[0]] ?? tweak[path];
    if (t) return t;
    const table = /^\/rest\/v1\/([a-z_]+)\?/.exec(path)?.[1];
    if (path.startsWith('/rest/v1/rpc/radarrisas_engine_lock_status_v1') || path.startsWith('/rest/v1/rpc/radarrisas_admin_diagnose_v1')) return { status: 403, headers: {}, body: { code: '42501' } };
    if (path.startsWith('/rest/v1/rpc/radarrisas_public_event_v1')) return { status: 200, headers: {}, body: null };
    if (path === '/rest/v1/') return { status: 200, headers: {}, body: { paths: Object.fromEntries(['/', ...EXPECTED_AUTHENTICATED_RPC.map((n) => `/rpc/${n}`)].map((p) => [p, {}])) } };
    if (headers['Accept-Profile'] === 'private') return { status: 406, headers: {}, body: { code: 'PGRST106' } };
    if (ACL_DENIED_TABLES.includes(table)) return { status: 403, headers: {}, body: { code: '42501' } };
    if (table === 'events') return { status: 200, headers: { 'content-range': '0-1/2' }, body: [{ id: 1, verified: true, archived_at: null }, { id: 2, verified: true, archived_at: null }] };
    if (path.startsWith('/rest/v1/events?select=id')) return { status: 200, headers: { 'content-range': '0-1/2' }, body: [] };
    if (RLS_TABLES.includes(table)) return { status: 200, headers: { 'content-range': '*/0' }, body: [] };
    return { status: 404, headers: {}, body: null };
  };
  return { request, calls };
}
const run = (tweak, claims) => { const f = fakeStaging(tweak); return runNonAdminReadChecks({ request: f.request, accessToken: token(claims), expectedUserId: USER }).then((r) => ({ r, calls: f.calls })); };

test('comportamiento esperado de un no-admin: todas las comprobaciones pasan', async () => {
  const { r } = await run();
  const bad = r.filter((x) => !x.ok);
  assert.deepEqual(bad, []);
  assert.ok(r.length >= 25);
});

test('solo se emiten GET sobre /rest/v1/ y únicamente las RPC STABLE de la lista blanca', async () => {
  const { calls } = await run();
  assert.ok(calls.every((c) => c.method === 'GET' && c.path.startsWith('/rest/v1/')));
  const rpcs = new Set(calls.map((c) => /\/rpc\/([a-z0-9_]+)/.exec(c.path)?.[1]).filter(Boolean));
  assert.deepEqual([...rpcs].sort(), [...READ_ONLY_RPC].sort());
  assert.ok(![...rpcs].some((n) => /update_config|emergency_stop|publish|revoke|resolve|create_candidate|ingest/.test(n)));
});

test('la guarda impide POST, rutas ajenas y RPC mutadoras', async () => {
  const g = guardedRequest(async () => ({ status: 200 }));
  await assert.rejects(() => g('POST', '/rest/v1/events'), /Método no permitido/);
  await assert.rejects(() => g('DELETE', '/rest/v1/events'), /Método no permitido/);
  await assert.rejects(() => g('GET', '/auth/v1/admin/users'), /Ruta no permitida/);
  await assert.rejects(() => g('GET', '/rest/v1/rpc/radarrisas_admin_update_config_v1?p_mode=HYBRID'), /RPC no permitida/);
  await assert.rejects(() => g('GET', '/rest/v1/rpc/radarrisas_admin_emergency_stop_v1'), /RPC no permitida/);
  await assert.rejects(() => g('GET', '/rest/v1/rpc/publish_event_candidate'), /RPC no permitida/);
  assert.equal((await g('GET', '/rest/v1/rpc/radarrisas_public_event_v1?p_slug=x')).status, 200);
});

test('detecta desviaciones: tabla con filas visibles, ACL abierta, RPC administrativa permitida y eventos no públicos', async () => {
  const cases = [
    ['rls.event_candidates', { '/rest/v1/event_candidates': { status: 200, headers: { 'content-range': '0-0/1' }, body: [{ id: 1 }] } }],
    ['acl.events_archive', { '/rest/v1/events_archive': { status: 200, headers: { 'content-range': '*/0' }, body: [] } }],
    ['rpc.engine_lock_status', { '/rest/v1/rpc/radarrisas_engine_lock_status_v1': { status: 200, headers: {}, body: { ok: true } } }],
    ['rpc.admin_diagnose', { '/rest/v1/rpc/radarrisas_admin_diagnose_v1': { status: 405, headers: {}, body: { code: 'PGRST101' } } }],
    ['admin_users.sin_pertenencia', { '/rest/v1/admin_users': { status: 200, headers: {}, body: [{ user_id: USER }] } }],
    ['events.solo_publicos', { '/rest/v1/events': { status: 200, headers: { 'content-range': '0-0/1' }, body: [{ id: 9, verified: false, archived_at: null }] } }],
    ['esquema.private_no_expuesto', { '/rest/v1/radarrisas_engine_lock_v1': { status: 200, headers: {}, body: [{ released: false }] } }],
    ['superficie.rpc_expuestas', { '/rest/v1/': { status: 200, headers: {}, body: { paths: { '/rpc/radarrisas_admin_update_config_v1': {}, '/rpc/otra_funcion_nueva': {} } } } }],
  ];
  for (const [id, tweak] of cases) {
    const { r } = await run(tweak);
    assert.equal(r.find((x) => x.id === id)?.ok, false, `no detectó la desviación de ${id}`);
  }
});

test('detecta una identidad equivocada o con rol técnico y no acepta tokens malformados', async () => {
  assert.equal((await run({}, { sub: '00000000-0000-4000-8000-000000000001' })).r.find((x) => x.id === 'identidad.sub').ok, false);
  assert.equal((await run({}, { role: 'service_role' })).r.find((x) => x.id === 'identidad.rol').ok, false);
  assert.equal((await run({}, { app_metadata: { role: 'radarrisas_automation' } })).r.find((x) => x.id === 'identidad.sin_rol_tecnico').ok, false);
  assert.throws(() => decodeClaims('sin-puntos'), /Token sin carga útil/);
});

test('el CLI de staging está fijado a staging, pide los datos de forma oculta y no admite credenciales por entorno ni argumentos', () => {
  const cli = src('../check-c1-nonadmin-read-staging.mjs');
  assert.match(cli, /stckxqupsgcaifpwpshv/);
  assert.doesNotMatch(cli, /jfvvawackvodlvhrcndl/); // nunca producción
  assert.match(cli, /setRawMode\(true\)/); // lectura sin eco
  assert.match(cli, /isTTY/);
  assert.doesNotMatch(cli, /process\.argv/);
  assert.doesNotMatch(cli, /process\.env\.(?!SUPABASE_SERVICE_ROLE_KEY)[A-Z_]*(PASSWORD|KEY|TOKEN)/);
  assert.doesNotMatch(cli, /console\.(log|error|warn|info)\([^)]*\b(password|key|accessToken)\b/);
  assert.doesNotMatch(cli, /writeFile|appendFile|createWriteStream/); // no guarda nada a disco
  // Solo los POST de autenticación esperados; ninguna llamada a /rpc/ ni a rutas de administración desde el CLI
  const posts = [...cli.matchAll(/rawRequest\('POST', '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(posts, ['/auth/v1/token?grant_type=password', '/auth/v1/logout?scope=local']);
  assert.doesNotMatch(cli, /\/rpc\//);
  assert.doesNotMatch(cli, /scope=global/); // no revoca sesiones ajenas de la cuenta
});

test('la biblioteca no contiene métodos de escritura ni llamadas a RPC mutadoras', () => {
  const lib = src('../lib/c1-nonadmin-read.mjs').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(lib, /'(POST|PUT|PATCH|DELETE)'/);
  for (const rpc of EXPECTED_AUTHENTICATED_RPC.filter((n) => !READ_ONLY_RPC.includes(n))) {
    assert.ok(!new RegExp(`/rpc/${rpc}`).test(lib.replace(/EXPECTED_AUTHENTICATED_RPC[\s\S]*?\]\);/, '')), `la biblioteca invoca ${rpc}`);
  }
});
