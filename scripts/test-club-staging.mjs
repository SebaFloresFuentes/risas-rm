// Registros sintéticos de staging: nunca transferir a producción.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
if (base !== 'https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_STAGING_TEST_ENABLED !== 'true') throw new Error('Solo staging autorizado');
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
if (!key) throw new Error('Falta clave pública de staging');
async function request(path, { token, body, method = 'POST' } = {}) {
  const res = await fetch(`${base}${path}`, { method, headers: { apikey: key, ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', Prefer: 'return=representation' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
async function login(email, password, role) {
  const result = await request('/auth/v1/token?grant_type=password', { body: { email, password } });
  assert.equal(result.status, 200, 'Autenticación de staging fallida');
  const claims = JSON.parse(Buffer.from(result.data.access_token.split('.')[1], 'base64url'));
  assert.equal(claims.role, role);
  return result.data.access_token;
}
const automation = await login(process.env.SUPABASE_AUTOMATION_EMAIL, process.env.SUPABASE_AUTOMATION_PASSWORD, 'radarrisas_automation');
const admin = await login(process.env.SUPABASE_TEST_ADMIN_EMAIL, process.env.SUPABASE_TEST_ADMIN_PASSWORD, 'authenticated');
const run = randomUUID();
const artist = `QA${run.slice(0, 8)} Artista`;
const rpc = (name, body, token) => request(`/rest/v1/rpc/${name}`, { body, token });
async function create(label, time, show = 'Show QA') {
  const url = `https://example.com/staging-club-qa/${run}/${label}`;
  const candidate = { idempotency_key: `staging-club-qa-${run}-${label}`, original_title: `${artist} ${label}`, region_status: 'rm', comedian: artist, show, event_date: '2029-12-11', event_time: time, venue: 'Sala QA', comuna: 'San Miguel', ticket_provider: 'STAGING QA NO TRANSFERIR', source_url: url, ticket_url: url, editorial_notes: 'REGISTRO SINTÉTICO STAGING NO TRANSFERIR A PRODUCCIÓN' };
  const result = await rpc('radarrisas_ingest_incomplete_candidate_v1', { p_candidate: candidate }, automation);
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.status, 'inserted');
  console.log(`SINTETICO ${label}: ${result.data.id}`);
  if (label === 'solo') {
    const edited = await request(`/rest/v1/event_candidates?id=eq.${result.data.id}`, { method: 'PATCH', token: admin, body: { venue: 'Sala QA corregida' } });
    assert.equal(edited.status, 200, 'Corrección administrativa sintética');
  }
  const again = await rpc('radarrisas_ingest_incomplete_candidate_v1', { p_candidate: candidate }, automation);
  assert.equal(again.data.id, result.data.id);
  if (label === 'solo') {
    const saved = await request(`/rest/v1/event_candidates?id=eq.${result.data.id}&select=venue`, { method: 'GET', token: admin });
    assert.equal(saved.data[0].venue, 'Sala QA corregida', 'La reingesta preserva correcciones');
  }
  return result.data.id;
}
const solo = await create('solo', '17:00');
const publish = (id, reviewed, token = admin) => rpc('publish_event_candidate_reviewed_v1', { p_candidate_id: id, p_duplicate_reviewed: reviewed }, token);
assert.equal((await publish(solo, false)).status, 200, 'Publicación normal');
const first = await create('race-a', '20:00');
const second = await create('race-b', '20:00');
assert.notEqual((await publish(first, false)).status, 200, 'Coincidencia debe exigir revisión explícita');
const race = await Promise.all([publish(first, true), publish(second, true)]);
assert.equal(race.filter(x => x.status === 200).length, 1, 'Solo una publicación concurrente');
assert.ok(race.some(x => /ya existe/i.test(JSON.stringify(x.data))), 'Duplicado confirmado bloqueado');
const other = await create('other-time', '22:00');
assert.equal((await publish(other, true)).status, 200, 'Otra función del artista');
const denied = await publish(first, true, automation);
assert.ok([401,403,404].includes(denied.status), 'Automatización no puede aprobar');
const anonymous = await rpc('publish_event_candidate_reviewed_v1', { p_candidate_id: second, p_duplicate_reviewed: true });
assert.ok([401,403,404].includes(anonymous.status), 'Anónimo no puede aprobar');
console.log(`STAGING QA ${run}: aprobación, revisión, concurrencia, función distinta, idempotencia y permisos comprobados.`);
