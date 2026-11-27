// Ensayos sintéticos: proyecto staging explícito; nunca transferir a producción.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
if (base !== 'https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_STAGING_TEST_ENABLED !== 'true') throw new Error('Solo staging autorizado');
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
async function request(path, { token, body, method = 'POST' } = {}) {
  const res = await fetch(base + path, { method, headers: { apikey: key, ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', Prefer: 'return=representation' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
async function login(email, password, role) {
  const result = await request('/auth/v1/token?grant_type=password', { body: { email, password } });
  assert.equal(result.status, 200, 'Autenticación de staging fallida');
  assert.equal(JSON.parse(Buffer.from(result.data.access_token.split('.')[1], 'base64url')).role, role);
  return result.data.access_token;
}
const tech = await login(process.env.SUPABASE_AUTOMATION_EMAIL, process.env.SUPABASE_AUTOMATION_PASSWORD, 'radarrisas_automation');
const admin = await login(process.env.SUPABASE_TEST_ADMIN_EMAIL, process.env.SUPABASE_TEST_ADMIN_PASSWORD, 'authenticated');
const rpc = (name, body, token = tech) => request(`/rest/v1/rpc/${name}`, { body, token });
const run = randomUUID();
const source = `https://example.com/staging-source-identity/${run}`;
const payload = { source_namespace: 'staging qa', source_id: `first-${run}`, source_id_verified: true, original_title: `QA Origen ${run}`, region_status: 'rm', comedian: `QA${run.slice(0, 8)} Artista`, show: 'Espectáculo controlado', event_date: '2029-12-11', event_time: '20:00', venue: 'Sala QA', comuna: 'San Miguel', ticket_provider: 'STAGING QA', source_url: source, ticket_url: source, editorial_notes: 'REGISTRO SINTÉTICO STAGING NO TRANSFERIR' };
const ingest = candidate => rpc('radarrisas_ingest_source_candidate_v1', { p_candidate: candidate, p_incomplete: true });
const first = await Promise.all([ingest(payload), ingest(payload)]);
assert.ok(first.every(x => x.status === 200));
assert.deepEqual(first.map(x => x.data.status).sort(), ['existing_candidate', 'inserted']);
assert.equal(first[0].data.id, first[1].data.id);
const candidateId = first[0].data.id;
console.log(`CANDIDATO SINTÉTICO A: ${candidateId}`);
const edit = await request(`/rest/v1/event_candidates?id=eq.${candidateId}`, { token: admin, method: 'PATCH', body: { venue_address: 'Dirección sintética corregida', event_date: '2029-12-12', event_time: '20:15' } });
assert.equal(edit.status, 200);
const retry = await ingest({ ...payload, original_title: 'Título cambiado', price_from: 12000 });
assert.equal(retry.data.id, candidateId);
const after = await request(`/rest/v1/event_candidates?id=eq.${candidateId}&select=venue_address,price_from,event_date,event_time`, { token: admin, method: 'GET' });
assert.equal(after.data[0].venue_address, 'Dirección sintética corregida'); assert.equal(after.data[0].price_from, null);
assert.equal(after.data[0].event_date, '2029-12-12'); assert.equal(after.data[0].event_time.slice(0, 5), '20:15');
const restoreFixture = await request(`/rest/v1/event_candidates?id=eq.${candidateId}`, { token: admin, method: 'PATCH', body: { event_date: '2029-12-11', event_time: '20:00' } });
assert.equal(restoreFixture.status, 200);
const other = await ingest({ ...payload, source_id: `second-${run}` });
assert.equal(other.data.status, 'inserted');
console.log(`CANDIDATO SINTÉTICO B: ${other.data.id}`);
const status = await rpc('radarrisas_classify_candidate_history_v3', { p_candidate: { ...payload, source_id: `third-${run}` } });
assert.equal(status.data.status, 'shared_url');
const reused = await rpc('radarrisas_classify_candidate_history_v3', { p_candidate: { ...payload, source_id: `fourth-${run}`, event_date: '2030-12-11' } });
assert.equal(reused.data.status, 'reused_url');
const publish = id => rpc('publish_event_candidate_reviewed_v1', { p_candidate_id: id, p_duplicate_reviewed: true }, admin);
const approvals = await Promise.all([publish(candidateId), publish(other.data.id)]);
assert.equal(approvals.filter(result => result.status === 200).length, 1, 'Solo una aprobación simultánea');
const published = approvals.find(result => result.status === 200);
const blocked = approvals.find(result => result.status !== 200);
assert.match(published.data, /^[0-9a-f-]{36}$/i);
console.log(`EVENTO SINTÉTICO: ${published.data}`);
assert.match(JSON.stringify(blocked.data), /ya existe/i);
const sql = `update public.events set archived_at=now() where id='${published.data}'::uuid and source_url like 'https://example.com/staging-source-identity/%' returning id`;
const archived = spawnSync('supabase', ['db', 'query', '--remote=stckxqupsgcaifpwpshv', '--yes', sql], { encoding: 'utf8' });
if (archived.status !== 0 || JSON.parse(archived.stdout).rows.length !== 1) throw new Error('No se pudo archivar lógicamente el evento sintético');
const winnerIsFirst = approvals[0].status === 200;
const winnerPayload = winnerIsFirst ? payload : { ...payload, source_id: `second-${run}` };
const winnerId = winnerIsFirst ? candidateId : other.data.id;
const history = await rpc('radarrisas_classify_candidate_history_v3', { p_candidate: winnerPayload });
assert.equal(history.data.status, 'historical_confirmed');
const retained = await ingest(winnerPayload); assert.equal(retained.data.id, winnerId); assert.equal(retained.data.status, 'existing_candidate');
assert.ok([401,403,404].includes((await rpc('radarrisas_ingest_source_candidate_v1', { p_candidate: payload, p_incomplete: true }, admin)).status));
const anon = await request('/rest/v1/rpc/radarrisas_ingest_source_candidate_v1', { body: { p_candidate: payload, p_incomplete: true } });
assert.ok([401,403,404].includes(anon.status));
console.log(`STAGING QA ${run}: concurrencia, URL compartida, corrección, archivo y permisos comprobados.`);
