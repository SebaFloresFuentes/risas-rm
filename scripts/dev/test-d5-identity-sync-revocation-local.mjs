// Fase B (solo local): qué ocurre cuando se revoca un vínculo D5 tras sincronizar y asociar evidencias.
// Las aserciones FIJAN el comportamiento actual del borrador (incluido el riesgo residual) para que un cambio sea visible.
import { spawnSync } from 'node:child_process'; import { randomUUID, createHash } from 'node:crypto'; import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const root = new URL('../../', import.meta.url); const name = `radarrisas-d5rev-${randomUUID().slice(0, 8)}`; const results = [];
const check = (l, c, d = '') => { results.push({ label: l, ok: !!c, detail: c ? '' : String(d).slice(0, 400) }); if (!c) console.error(`FALLO: ${l} ${String(d).slice(0, 400)}`); };
const run = (a, { input, allowFailure = false } = {}) => { const r = spawnSync('docker', a, { encoding: 'utf8', input, maxBuffer: 1 << 28 }); if (r.status !== 0 && !allowFailure) throw new Error((r.stderr || r.stdout || '').slice(0, 2000)); return r; };
const PS = ['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres'];
const sql = (t) => run(PS, { input: t }).stdout.trim(); const tryS = (t) => { const r = run(PS, { input: t, allowFailure: true }); return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr.trim() }; };
const file = (p) => readFileSync(new URL(p, root), 'utf8');
const A1 = '00000000-0000-4000-8000-0000000000a1', B1 = '00000000-0000-4000-8000-0000000000b1', V1 = '00000000-0000-4000-8000-0000000000d1';
const auto = (b) => `begin;\nset local role radarrisas_automation;\nselect set_config('request.jwt.claims','{"role":"radarrisas_automation","sub":"${A1}"}',true);\n${b}\ncommit;`;
const admin = (b) => `begin;\nset local role authenticated;\nselect set_config('request.jwt.claims','{"role":"authenticated","sub":"${B1}"}',true);\n${b}\ncommit;`;
const last = (o) => o.split('\n').filter((l) => l.startsWith('{')).at(-1) ?? o.split('\n').at(-1);
const lit = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
const hash = (d) => createHash('sha256').update(`["${d}","20:00"]`).digest('hex');
const RUN1 = '99999999-0000-4000-8000-0000000000b1', RUN2 = '99999999-0000-4000-8000-0000000000b2';
const obs = (id, date, run, k) => ({ run_id: run, observed_at: new Date().toISOString(), extractor_version: 'rev', source: 'Comedy Pass', source_record_id: id, origin_key: `origin:v1:${'d'.repeat(63)}${k}`, performance_key: `performance:v1:${hash(date)}`, source_url: `https://comedypass.online/tienda/${id}`, ticket_url: `https://comedypass.online/tienda/${id}`, normalized_date: date, normalized_time: '20:00', date_status: 'confirmed', evidence: { fields: { title: { value: 'Show', status: 'confirmed', provenance: 'extractor_title' } }, conflicts: [] } });
const payload = (n, date) => ({ source_namespace: 'comedy pass', source_id: `R${n}`, source_id_verified: true, ticket_provider: 'Comedy Pass', region_status: 'rm', original_title: `Rev ${n}`, event_date: date, event_time: '20:00', ticket_url: `https://comedypass.online/tienda/R${n}`, source_url: `https://comedypass.online/tienda/R${n}`, legacy_key: `url|https://comedypass.online/tienda/R${n}|${date}|20:00`, run_id: 'rev' });
let started = false;
try {
  run(['run', '--detach', '--name', name, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17-alpine']); started = true;
  for (let i = 0; i < 60; i++) { if (run(['exec', name, 'pg_isready', '-U', 'postgres'], { allowFailure: true }).status === 0) { await new Promise((r) => setTimeout(r, 1500)); break; } await new Promise((r) => setTimeout(r, 500)); }
  sql(file('supabase/tests/fixtures/production-base.sql'));
  for (const f of readdirSync(new URL('supabase/migrations/', root)).filter((x) => x >= '202611250001' && x < '202612190000').sort()) sql(file(`supabase/migrations/${f}`));
  sql(`begin; do $$ begin if not exists (select 1 from pg_policies where tablename='admin_users' and policyname='Read own admin membership') then create policy "Read own admin membership" on public.admin_users for select to authenticated using (user_id=(select auth.uid())); end if; end $$;
   insert into auth.users(id) values ('${A1}'),('${B1}'),('${V1}'); insert into private.radarrisas_automation_principals(user_id,label) values ('${A1}','l'); insert into private.radarrisas_verifier_principals(user_id,label) values ('${V1}','l'); insert into public.admin_users(user_id) values ('${B1}');
   insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key) values
   ${[1, 2].map((n) => `('c0000000-0000-4000-8000-00000000000${n}', null, 'Rev ${n}', '2027-06-0${n}', '20:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/R${n}', 'https://comedypass.online/tienda/R${n}', 'pending', 'h', 'url|https://comedypass.online/tienda/R${n}|2027-06-0${n}|20:00')`).join(',')}; commit;`);
  for (const n of [1, 2]) sql(auto(`select public.radarrisas_ingest_source_candidate_v2(${lit(payload(n, `2027-06-0${n}`))}, true);`));
  check('preparación: 2 vínculos D5 sin columnas', sql(`select count(*) from public.event_candidate_identity_links where candidate_id::text like 'c0000000%' and source_record_id is not null`) === '2');
  check('migración aplicada (2 sincronizadas)', tryS(file((process.env.D5_VERSIONED ? 'supabase/migrations/202612200002_identity_sync_d5_e02.sql' : 'supabase/drafts/d5-identity-sync/migration.sql'))).ok && sql(`select count(*) from public.event_candidate_identity_syncs`) === '2');
  const ctx = (id) => sql(`select private.radarrisas_evaluation_context_v1('${id}', now())->>'identity'`);
  const verify = (rid) => sql(`insert into public.event_source_verifications (observation_id, observation_hash, performance_key, source, requested_url, fetched_url, checked_at, expires_at, verifier_version, run_id, verifier_user_id, result, attributes, conflicts) select o.id, o.payload_hash, o.performance_key, o.source, o.source_url, o.source_url, now()-interval '1 minute', now()+interval '23 hours','rev',gen_random_uuid(),'${V1}','verified',jsonb_build_object('event_date',o.normalized_date,'event_time','20:00','source_record_id',o.source_record_id),'[]'::jsonb from public.event_evidence_observations o where o.source_record_id='${rid}' and not exists (select 1 from public.event_source_verifications v where v.observation_id=o.id);`);
  const resolve = (run, rid) => { const id = sql(`select id from public.event_evidence_observations where source_record_id='${rid}' and run_id='${run}'`); return last(sql(auto(`select public.radarrisas_resolve_source_observation_v1('${run}','${id}')::text;`))); };
  // Escenario 1: con evidencias
  sql(auto(`select public.radarrisas_record_event_evidence_v1(${lit(obs('R1', '2027-06-01', RUN1, 1))});`)); resolve(RUN1, 'R1'); verify('R1');
  check('E1.0 línea base: identidad source_record con evidencia asociada y verificada', ctx('c0000000-0000-4000-8000-000000000001') === 'source_record');
  const l1 = sql(`select id from public.event_candidate_identity_links where candidate_id='c0000000-0000-4000-8000-000000000001'`);
  // E0.2: la revocación con evidencias asociadas se BLOQUEA (antes: se aceptaba y dejaba la identidad revocada vigente).
  const rv1 = tryS(admin(`select public.radarrisas_admin_revoke_identity_link_v1('${l1}','vínculo erróneo');`));
  check('E0.2 revocar con evidencias y verificaciones: BLOQUEADO con motivo explícito (evidence_dependent)', !rv1.ok && /REVOCACION_BLOQUEADA: evidence_dependent/.test(rv1.err) && /"verifications": 1/.test(rv1.err), rv1.err);
  const kept = sql(`select (c.source_record_id is not null)::text||'/'||(s.rolled_back_at is null)::text||'/'||(s.link_revoked_at is null)::text||'/'||(l.revoked_at is null)::text from public.event_candidate_identity_syncs s join public.event_candidates c on c.id=s.candidate_id join public.event_candidate_identity_links l on l.id=s.link_id where s.link_id='${l1}'`);
  check('E0.2 tras el bloqueo: vínculo activo, columnas y registro intactos (ninguna identidad revocada opera como vigente)', kept === 'true/true/true/true', kept);
  const idAfter = ctx('c0000000-0000-4000-8000-000000000001');
  const reIngest = last(sql(auto(`select public.radarrisas_ingest_source_candidate_v2(${lit(payload(1, '2027-06-01'))}, true)::text;`)));
  info('estado tras el bloqueo (identidad vigente porque el vínculo NO se revocó)', { identity_context: idAfter, v2_reingest: reIngest });
  check('el vínculo sigue vigente y coherente: classify source_record y v2 existing_candidate (no es una identidad revocada)', idAfter === 'source_record' && /existing_candidate/.test(reIngest) && !/revoked_link/.test(reIngest), reIngest);
  // Vía alternativa para una identidad confirmada incorrecta con evidencias: rechazar la candidata (decisión editorial). Deja de ser asociable.
  sql(`update public.event_candidates set review_status='rejected' where id='c0000000-0000-4000-8000-000000000001'`);
  sql(auto(`select public.radarrisas_record_event_evidence_v1(${lit({ ...obs('R1', '2027-06-01', RUN2, 1), observed_at: new Date().toISOString() })});`));
  const afterReject = resolve(RUN2, 'R1');
  check('vía alternativa (rechazar la candidata): una observación nueva de esa identidad ya no se asocia', !/"status": "inserted"/.test(afterReject), afterReject);
  // La publicación automática sigue cerrada
  const pub = tryS(`begin; set local role radarrisas_verifier; select set_config('request.jwt.claims','{"role":"radarrisas_verifier","sub":"${V1}"}',true); select public.radarrisas_publish_verified_candidate_v1('c0000000-0000-4000-8000-000000000001', gen_random_uuid())::text; commit;`);
  const pubOut = last(pub.out); info('publicación con motor MANUAL/off tras revocar', pubOut);
  check('publicación: bloqueada por el motor deshabilitado (`disabled`) aunque la identidad revocada siga vigente (la identidad no es el obstáculo)', pub.ok && /"status": "blocked"/.test(pubOut) && /"disabled"/.test(pubOut) && !/identity_ambiguous|evidence_identity_conflict/.test(pubOut), pubOut);
  check('sin eventos ni aprobadas nuevas (solo hubo un rechazo editorial por la vía alternativa)', sql(`select (select count(*) from public.events)||'/'||(select count(*) from public.event_candidates where review_status='approved')`) === '0/0');
  // Escenario 2: sin evidencias → se retira y la ingesta v2 queda bloqueada
  const l2 = sql(`select id from public.event_candidate_identity_links where candidate_id='c0000000-0000-4000-8000-000000000002'`);
  sql(admin(`select public.radarrisas_admin_revoke_identity_link_v1('${l2}','vínculo erróneo');`));
  check('revocado sin evidencias: identidad retirada (columnas nulas) y registro cerrado', sql(`select (c.source_record_id is null)::text||'/'||(s.rolled_back_at is not null)::text from public.event_candidate_identity_syncs s join public.event_candidates c on c.id=s.candidate_id where s.link_id='${l2}'`) === 'true/true');
  const re2 = last(sql(auto(`select public.radarrisas_ingest_source_candidate_v2(${lit(payload(2, '2027-06-02'))}, true)::text;`)));
  check('revocado sin evidencias: la ingesta v2 queda retenida (revoked_link)', /revoked_link/.test(re2), re2);
  sql(auto(`select public.radarrisas_record_event_evidence_v1(${lit(obs('R2', '2027-06-02', RUN1, 2))});`));
  check('revocado sin evidencias: una observación nueva queda unmatched (no se asocia)', /unmatched/.test(resolve(RUN1, 'R2')));
  // Consulta de vigilancia propuesta para el modo sombra
  const watch = sql(`select count(*) from public.event_candidate_identity_syncs s where s.link_revoked_at is not null and s.rolled_back_at is null`);
  check('consulta de vigilancia (identidades revocadas pero conservadas) = 0 tras E0.2', watch === '0', watch);
  function info(k, v) { console.log('INFO', k, JSON.stringify(v)); }
} finally { if (started) run(['rm', '-f', name], { allowFailure: true }); }
const failed = results.filter((r) => !r.ok); writeFileSync('/private/tmp/claude-501/d5-rev-results.json', JSON.stringify({ total: results.length, failed: failed.length, results }, null, 1));
console.log(JSON.stringify({ network: 'none', checks: results.length, failed: failed.length, failedLabels: failed.map((f) => f.label) })); process.exit(failed.length ? 1 : 0);
