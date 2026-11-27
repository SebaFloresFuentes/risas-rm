// Ensayo sintético exclusivo de staging. No transferir resultados a producción.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
if (base !== 'https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_STAGING_TEST_ENABLED !== 'true') throw new Error('Solo staging autorizado');
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
async function request(path, { body, token, method = 'POST' } = {}) {
  const res = await fetch(base + path, { method, headers: { apikey: key, ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
async function login(email, password, role) {
  const r = await request('/auth/v1/token?grant_type=password', { body: { email, password } });
  assert.equal(r.status, 200, 'Autenticación de staging fallida');
  assert.equal(JSON.parse(Buffer.from(r.data.access_token.split('.')[1], 'base64url')).role, role);
  return r.data.access_token;
}
const tech = await login(process.env.SUPABASE_AUTOMATION_EMAIL, process.env.SUPABASE_AUTOMATION_PASSWORD, 'radarrisas_automation');
const admin = await login(process.env.SUPABASE_TEST_ADMIN_EMAIL, process.env.SUPABASE_TEST_ADMIN_PASSWORD, 'authenticated');
const run = randomUUID();
const url = `https://example.com/staging-weak-identity/${run}`;
const payload = { idempotency_key: `staging-weak-${run}`, ticket_provider: 'STAGING QA', original_title: `QA Débil ${run}`, region_status: 'rm', source_url: url, ticket_url: url, event_date: '2029-12-11', event_time: '21:00' };
const queue = (candidate, token = tech) => request('/rest/v1/rpc/radarrisas_queue_weak_identity_v1', { token, body: { p_candidate: candidate, p_incomplete: true } });
const first = await queue(payload); assert.equal(first.status, 200); assert.equal(first.data.status, 'queued_review');
assert.equal((await queue({ ...payload, price_from: 4321 })).data.status, 'existing_review');
assert.equal((await queue({ ...payload, original_title: `Otra función QA ${run}` })).data.status, 'queued_review');
assert.equal((await queue({ ...payload, original_title: `Revisión adicional QA ${run}` })).data.status, 'queued_review');
assert.ok([401,403,404].includes((await queue(payload, admin)).status));
assert.ok([401,403,404].includes((await request('/rest/v1/rpc/radarrisas_queue_weak_identity_v1', { body: { p_candidate: payload, p_incomplete: true } })).status));
const list = await request(`/rest/v1/candidate_identity_review?source_url=eq.${encodeURIComponent(url)}&select=id,review_status`, { token: admin, method: 'GET' });
assert.equal(list.status, 200); assert.equal(list.data.length, 3);
for (const row of list.data) console.log(`REVISION SINTETICA: ${row.id}`);
const resolved = await request('/rest/v1/rpc/radarrisas_resolve_weak_identity_v1', { token: admin, body: { p_review_id: list.data[0].id } });
assert.equal(resolved.status, 200); assert.equal(resolved.data, true);
const create = token => request('/rest/v1/rpc/radarrisas_create_candidate_from_identity_review_v1', { token, body: { p_review_id: list.data[1].id } });
assert.ok([401,403,404].includes((await create(tech)).status));
assert.ok([401,403,404].includes((await create()).status));
const candidate = await create(admin); assert.equal(candidate.status, 200); assert.match(candidate.data, /^[0-9a-f-]{36}$/i);
assert.equal((await create(admin)).data, candidate.data);
console.log(`CANDIDATO SINTÉTICO SIN ID: ${candidate.data}`);
const second = await request('/rest/v1/rpc/radarrisas_create_candidate_from_identity_review_v1', { token: admin, body: { p_review_id: list.data[2].id } });
assert.equal(second.status, 200); assert.notEqual(second.data, candidate.data);
console.log(`SEGUNDO CANDIDATO SINTÉTICO SIN ID: ${second.data}`);
const saved = await request(`/rest/v1/event_candidates?id=eq.${candidate.data}&select=review_status,comedian,comuna,editorial_notes`, { token: admin, method: 'GET' });
assert.equal(saved.data[0].review_status, 'pending'); assert.equal(saved.data[0].comedian, null); assert.equal(saved.data[0].comuna, null); assert.match(saved.data[0].editorial_notes, /Posible coincidencia/);
const premature = await request('/rest/v1/rpc/publish_event_candidate_reviewed_v1', { token: admin, body: { p_candidate_id: candidate.data, p_duplicate_reviewed: true } });
assert.notEqual(premature.status, 200, 'No debe publicarse una ficha incompleta');
console.log(`STAGING QA ${run}: URL compartida sin ID, revisión manual, idempotencia y permisos verificados.`);
