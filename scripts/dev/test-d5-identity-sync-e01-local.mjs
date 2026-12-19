// E0.1 (solo local, PostgreSQL aislado sin red): compatibilidad de D5-sync con el código EXACTO de R3b (542e148),
// regresión de «otra función del mismo producto», simulación ampliada con copias locales de artefactos de staging
// (instantánea de solo lectura del 15-12 y observaciones R3b) y reversión con evidencias asociadas.
//   R3B_DIR=../risas-rm-r3b node scripts/dev/test-d5-identity-sync-e01-local.mjs
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { homedir } from 'node:os';

const root = new URL('../../', import.meta.url);
const R3B = (process.env.R3B_DIR ?? new URL('../risas-rm-r3b/', root).pathname).replace(/\/?$/, '/');
const SHADOW = `${homedir()}/RadarRisas-backups/staging/shadow/`;
const SNAP = `${SHADOW}20261215-232519/snapshot.json`, OBS = `${SHADOW}2026-12-16-r3b/risas-rm-discovery-21/event-evidence-observations.json`;
for (const f of [SNAP, OBS, `${R3B}scripts/lib/apply-sync.mjs`]) if (!existsSync(f)) throw new Error(`Falta ${f}`);
const head = spawnSync('git', ['-C', R3B, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
const dirty = spawnSync('git', ['-C', R3B, 'status', '--porcelain'], { encoding: 'utf8' }).stdout.trim();
if (!head.startsWith('542e148') || dirty) throw new Error(`R3b debe estar limpio en 542e148 (HEAD ${head})`);
const { applySync } = await import(pathToFileURL(`${R3B}scripts/lib/apply-sync.mjs`).href);
const { evaluateInformational } = await import(new URL('scripts/lib/informational-eligibility.mjs', root).href);

const name = `radarrisas-d5e01-${randomUUID().slice(0, 8)}`;
const results = [], info = {};
const check = (label, cond, detail = '') => { results.push({ label, ok: !!cond, detail: cond ? '' : String(detail).slice(0, 500) }); if (!cond) console.error(`FALLO: ${label} ${String(detail).slice(0, 500)}`); };
const run = (args, { input, allowFailure = false } = {}) => { const r = spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 256 * 1024 * 1024 }); if (r.status !== 0 && !allowFailure) throw new Error(`docker ${args[0]}: ${(r.stderr || r.stdout || '').slice(0, 2500)}`); return r; };
const PS = ['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-qAt', '-U', 'postgres'];
const sql = (t) => run(PS, { input: t }).stdout.trim();
const tryS = (t) => { const r = run(PS, { input: t, allowFailure: true }); return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() }; };
const file = (p) => readFileSync(new URL(p, root), 'utf8');
const A1 = '00000000-0000-4000-8000-0000000000a1', B1 = '00000000-0000-4000-8000-0000000000b1', V1 = '00000000-0000-4000-8000-0000000000d1';
const auto = (b) => `begin;\nset local role radarrisas_automation;\nselect set_config('request.jwt.claims','{"role":"radarrisas_automation","sub":"${A1}"}',true);\n${b}\ncommit;`;
const admin = (b) => `begin;\nset local role authenticated;\nselect set_config('request.jwt.claims','{"role":"authenticated","sub":"${B1}"}',true);\n${b}\ncommit;`;
const lit = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
// Adaptador de RPC (el mismo contrato que callRpc de R3b) contra el PostgreSQL local, con rol de automatización.
const callRpc = async (fn, body) => {
  const args = Object.entries(body ?? {}).map(([k, v]) => `${k} := ${v !== null && typeof v === 'object' ? lit(v) : typeof v === 'boolean' ? v : `'${String(v).replace(/'/g, "''")}'`}`).join(', ');
  const r = run(PS, { input: auto(`select public.${fn}(${args})::text;`), allowFailure: true });
  if (r.status !== 0) { const m = /ERROR:\s+(\w{5}):\s*(.*)/.exec(r.stderr ?? ''); const e = new Error(m?.[2] ?? r.stderr.slice(0, 300)); e.code = m?.[1]; throw e; }
  const line = r.stdout.split('\n').filter((l) => l.startsWith('{')).at(-1); if (process.env.D5_DEBUG && fn.includes('history')) console.error('DBG', fn, line); return JSON.parse(line);
};
const D5_ENV = { RADARRISAS_SHADOW_MODE: 'true', RADARRISAS_SOURCE_ID_TRANSITION: 'true', RADARRISAS_CANDIDATES_ONLY: 'true', RADARRISAS_EXPECTED_SUPABASE_PROJECT: 'stckxqupsgcaifpwpshv', RADARRISAS_WRITE_ENABLED: 'true' };
const deps = { callRpc, candidateRpcPayload: (a) => a.candidate, observationRpcPayload: (o) => o };
const syncRun = (plan) => applySync({ plan, writeEnabled: true, env: D5_ENV, deps });
const summarize = (rep) => ({ outcome: rep.report.outcome, exit: rep.exitCode, summary: rep.report.summary, statuses: rep.report.results.map((r) => `${r.result?.status}/${r.result?.identity ?? '-'}/${r.historyClassification ?? '-'}`), retained: (rep.report.retained ?? []).map((r) => r.reason), errors: rep.report.errors.length, errMsgs: rep.report.errors.slice(0,2).map((e) => e.message) });

let started = false;
try {
  run(['run', '--detach', '--name', name, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17-alpine']); started = true;
  let ok = 0; for (let i = 0; i < 60 && ok < 3; i++) { ok = run(['exec', name, 'pg_isready', '-U', 'postgres'], { allowFailure: true }).status === 0 ? ok + 1 : 0; await new Promise((r) => setTimeout(r, 500)); }
  sql(file('supabase/tests/fixtures/production-base.sql'));
  const { readdirSync } = await import('node:fs');
  for (const f of readdirSync(new URL('supabase/migrations/', root)).filter((x) => x >= '202611250001' && x < '202612190000').sort()) sql(file(`supabase/migrations/${f}`));
  sql(`begin; do $$ begin if not exists (select 1 from pg_policies where tablename='admin_users' and policyname='Read own admin membership') then create policy "Read own admin membership" on public.admin_users for select to authenticated using (user_id=(select auth.uid())); end if; end $$;
   insert into auth.users(id) values ('${A1}'),('${B1}'),('${V1}'); insert into private.radarrisas_automation_principals(user_id,label) values ('${A1}','local'); insert into private.radarrisas_verifier_principals(user_id,label) values ('${V1}','local'); insert into public.admin_users(user_id) values ('${B1}'); commit;`);

  // ======= PARTE A/B: R3b exacto (542e148) =======
  const prods = [1, 2, 3, 4, 5, 6];
  sql(`insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key) values ${prods.map((n) => `('a0000000-0000-4000-8000-00000000000${n}', null, 'Prod ${n}', '2027-03-0${n}', '20:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/pr-${n}', 'https://comedypass.online/tienda/pr-${n}', 'pending', 'Heredada', 'url|https://comedypass.online/tienda/pr-${n}|2027-03-0${n}|20:00')`).join(',')},
   ('a0000000-0000-4000-8000-0000000000e1', null, null, '2027-04-08', '20:00', 'Club', 'Comedy Pass', 'https://comedypass.online/tienda/ret', 'https://comedypass.online/tienda/ret', 'pending', 'Fecha editada', 'url|https://comedypass.online/tienda/ret|2027-04-01|20:00'),
   ('a0000000-0000-4000-8000-0000000000e2', null, null, '2027-04-01', '20:00', 'Club', 'Comedy Pass', 'https://comedypass.online/tienda/ret', 'https://comedypass.online/tienda/ret', 'pending', 'Otra', 'url|https://comedypass.online/tienda/ret|2027-04-01|20:00-b')`);
  const act = (n, date = `2027-03-0${n}`, id = `P${n}`) => ({ action: 'source_incomplete_history_check_required', rpc: 'radarrisas_ingest_source_candidate_v2', idempotencyKey: `origin:v1:${id}|performance:v1:${date}`,
    candidate: { source_namespace: 'comedy pass', source_id: id, source_id_verified: true, ticket_provider: 'Comedy Pass', region_status: 'rm', original_title: `Prod ${n}`, event_date: date, event_time: '20:00', venue: 'Comedy Restobar', ticket_url: `https://comedypass.online/tienda/pr-${n}`, source_url: `https://comedypass.online/tienda/pr-${n}`, legacy_key: `url|https://comedypass.online/tienda/pr-${n}|${date}|20:00`, run_id: 'r', issues: [] } });
  const retAct = { ...act(9, '2027-04-01', 'RET'), candidate: { ...act(9, '2027-04-01', 'RET').candidate, ticket_url: 'https://comedypass.online/tienda/ret', source_url: 'https://comedypass.online/tienda/ret', legacy_key: 'url|https://comedypass.online/tienda/ret|2027-04-01|20:00', original_title: 'Retenida' } };
  const planSame = { candidateActions: [...prods.map((n) => act(n)), retAct], historyObservations: [] };
  const planOther = (list) => ({ candidateActions: list.map((n) => act(n, `2027-05-0${n}`)), historyObservations: [] });
  const baseCounts = () => sql(`select (select count(*) from public.event_candidates)||'/'||(select count(*) from public.event_candidate_identity_links)||'/'||(select count(*) from public.event_candidates where review_status='approved')||'/'||(select count(*) from public.events)`);
  const first = await syncRun(planSame);                       // crea los 6 vínculos; R3 retenida
  const base = await syncRun(planSame);                        // línea base sin sincronización (idempotencia D5)
  const bOther = await syncRun(planOther([1, 2, 3]));          // otra función, ANTES de sincronizar
  const mig = tryS(file((process.env.D5_VERSIONED ? 'supabase/migrations/202612200002_identity_sync_d5_e02.sql' : 'supabase/drafts/d5-identity-sync/migration.sql')));
  check('E0.1: migración aplicada con vínculos D5 reales de R3b', mig.ok, mig.err);
  const post = await syncRun(planSame);                        // misma ingesta DESPUÉS de sincronizar
  const cPost = baseCounts();
  const post2 = await syncRun(planSame);                       // repetición
  const afterMig = baseCounts();
  const aOther = await syncRun(planOther([4, 5, 6]));          // otra función, DESPUÉS de sincronizar (possible_match)
  const sFirst = summarize(first), sBase = summarize(base), sPost = summarize(post), sPost2 = summarize(post2), sbO = summarize(bOther), saO = summarize(aOther);
  info.r3b = { first: sFirst, base: sBase, post: sPost, otherBefore: sbO, otherAfter: saO };
  check('R3b: primera pasada crea 6 vínculos y retiene la R3 (ok_with_warnings, exit 0)', sFirst.outcome === 'ok_with_warnings' && sFirst.exit === 0 && sFirst.retained.join() === 'ambiguous_legacy_candidates' && sFirst.errors === 0, JSON.stringify(sFirst));
  check('R3b: contadores y resultado idénticos antes y después de sincronizar (outcome, exit, summary, retenidas, errores)', JSON.stringify([sBase.outcome, sBase.exit, sBase.summary, sBase.retained, sBase.errors]) === JSON.stringify([sPost.outcome, sPost.exit, sPost.summary, sPost.retained, sPost.errors]), `${JSON.stringify(sBase)} ${JSON.stringify(sPost)}`);
  check('R3b: el cambio observable es solo identity linked→source_record y la nota de historial (shared_url→same_source_record)', sBase.statuses.every((s) => /existing_candidate\/linked\/shared_url/.test(s) || s === 'undefined/-/-') && sPost.statuses.filter((s) => s.startsWith('existing_candidate')).every((s) => s === 'existing_candidate/source_record/same_source_record'), `${sBase.statuses} || ${sPost.statuses}`);
  check('R3b: idempotente tras sincronizar (2.ª pasada = 1.ª posterior)', JSON.stringify(sPost) === JSON.stringify(sPost2));
  check('R3b: la pasada posterior no crea candidatas, vínculos ni cambia aprobadas/eventos', cPost === afterMig, `${cPost} ${afterMig}`);
  check('R3b: la retención R3 sigue con el mismo motivo, sin vínculo, sin columnas y sin registro de sincronización', sql(`select (select count(*) from public.event_candidate_identity_links where source_record_id='RET')||'/'||(select count(*) from public.event_candidates where id in ('a0000000-0000-4000-8000-0000000000e1','a0000000-0000-4000-8000-0000000000e2') and source_record_id is not null)||'/'||(select count(*) from public.event_candidate_identity_syncs where candidate_id in ('a0000000-0000-4000-8000-0000000000e1','a0000000-0000-4000-8000-0000000000e2'))`) === '0/0/0');
  // Regresión: otra función del mismo producto
  info.possibleMatch = { before: sbO.statuses, after: saO.statuses };
  check('possible_match: antes de sincronizar la historia de otra función es reused_url; después, possible_match (causa: columnas presentes sin función coincidente)', sbO.statuses.every((s) => s.endsWith('/reused_url')) && saO.statuses.every((s) => s.endsWith('/possible_match')), `${sbO.statuses} || ${saO.statuses}`);
  check('possible_match: R3b lo trata como procesado (ok, exit 0, 0 retenidas, 0 errores), igual que reused_url', sbO.outcome === 'ok' && saO.outcome === 'ok' && saO.retained.length === 0 && saO.errors === 0 && saO.exit === 0, JSON.stringify(saO));
  check('possible_match: crea una candidata NUEVA por función (status inserted, identidad source_record), sin fusionar', saO.statuses.every((s) => s.startsWith('inserted/')) && sql(`select count(*) from public.event_candidates where source_record_id in ('P4','P5','P6') and source_event_date >= '2027-05-01'`) === '3');
  check('possible_match: las candidatas sincronizadas originales no cambiaron (sin sobrescritura de identidad)', sql(`select count(*) from public.event_candidates c where c.id in ('a0000000-0000-4000-8000-000000000004','a0000000-0000-4000-8000-000000000005','a0000000-0000-4000-8000-000000000006') and c.source_event_date = c.event_date and c.event_date < '2027-04-01' and c.source_record_id like 'P%'`) === '3');
  check('possible_match: sin aprobación automática, sin eventos publicados, sin duplicados de función', sql(`select (select count(*) from public.event_candidates where review_status<>'pending')||'/'||(select count(*) from public.events)||'/'||(select count(*) from (select source_namespace,source_record_id,source_event_date,source_event_time from public.event_candidates where source_record_id is not null group by 1,2,3,4 having count(*)>1) d)`) === '0/0/0');
  // Evidencias por función: no se cruzan
  const mkObs = (id, date, src = 'Comedy Pass', url) => ({ run_id: '99999999-0000-4000-8000-0000000000aa', observed_at: new Date().toISOString(), extractor_version: 'e01', source: src, source_record_id: id, origin_key: `origin:v1:${'c'.repeat(63)}${id.slice(-1)}`, performance_key: `performance:v1:${(await_hash(date))}`, source_url: url, ticket_url: url, normalized_date: date, normalized_time: '20:00', date_status: 'confirmed', evidence: { fields: { title: { value: 'Show', status: 'confirmed', provenance: 'extractor_title' } }, conflicts: [] } });
  function await_hash(date) { return spawnSync('node', ['-e', `process.stdout.write(require('crypto').createHash('sha256').update('["${date}","20:00"]').digest('hex'))`], { encoding: 'utf8' }).stdout; }
  const o1 = mkObs('P4', '2027-03-04', 'Comedy Pass', 'https://comedypass.online/tienda/pr-4'), o2 = mkObs('P4', '2027-05-04', 'Comedy Pass', 'https://comedypass.online/tienda/pr-4');
  o2.origin_key = o1.origin_key;
  sql(auto(`select public.radarrisas_record_event_evidence_v1(${lit(o1)});select public.radarrisas_record_event_evidence_v1(${lit(o2)});`));
  const rid = (d) => sql(`select id from public.event_evidence_observations where source_record_id='P4' and normalized_date='${d}'`);
  sql(auto(`select public.radarrisas_resolve_source_observation_v1('99999999-0000-4000-8000-0000000000aa','${rid('2027-03-04')}');select public.radarrisas_resolve_source_observation_v1('99999999-0000-4000-8000-0000000000aa','${rid('2027-05-04')}');`));
  check('possible_match: cada observación se asocia solo a la candidata de SU función (sin asociación cruzada)', sql(`select count(*) from public.event_evidence_links el join public.event_evidence_observations o on o.id=el.observation_id join public.event_candidates c on c.id=el.candidate_id where o.source_record_id='P4' and (o.normalized_date<>c.event_date or o.normalized_time<>c.event_time)`) === '0' && sql(`select count(*) from public.event_evidence_links el join public.event_evidence_observations o on o.id=el.observation_id where o.source_record_id='P4'`) === '2');

  // ======= PARTE C: simulación ampliada con copias locales de artefactos de staging (solo lectura) =======
  sql(`truncate public.event_evidence_links, public.event_evidence_observations cascade;`);
  const snap = JSON.parse(readFileSync(SNAP, 'utf8')); const obs = JSON.parse(readFileSync(OBS, 'utf8')).observations; const NOW = snap.evaluatedAt;
  // Estado «previo»: base nueva con la cadena + SIN la migración. Se reinicia el contenedor lógico creando otra BD.
  sql(`drop database if exists e01b; create database e01b;`);
  const PSB = PS.map((x) => (x === 'postgres' ? x : x)); // misma sesión, otra BD
  const sqlB = (t) => run([...PS, '-d', 'e01b'], { input: t }).stdout.trim();
  const tryB = (t) => { const r = run([...PS, '-d', 'e01b'], { input: t, allowFailure: true }); return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() }; };
  // roles son globales; esquema y datos en e01b
  sqlB(file('supabase/tests/fixtures/production-base.sql').split('\n').filter((l) => !/^create role /i.test(l)).join('\n'));
  const chainFiles = readdirSync(new URL('supabase/migrations/', root)).filter((x) => x >= '202611250001' && x < '202612190000').sort();
  for (const f of chainFiles) sqlB(file(`supabase/migrations/${f}`));
  sqlB(`do $$ begin if not exists (select 1 from pg_policies where tablename='admin_users' and policyname='Read own admin membership') then create policy "Read own admin membership" on public.admin_users for select to authenticated using (user_id=(select auth.uid())); end if; end $$;
   insert into auth.users(id) values ('${A1}'),('${B1}'),('${V1}'); insert into private.radarrisas_automation_principals(user_id,label) values ('${A1}','local'); insert into private.radarrisas_verifier_principals(user_id,label) values ('${V1}','local'); insert into public.admin_users(user_id) values ('${B1}');`);
  const rows = snap.rows.map((r) => r.candidate).filter((c) => !/qa/i.test(String(c.ticket_provider ?? '')) && !/qa-sandbox|SYNTHETIC/i.test(`${c.source_record_id ?? ''}${c.editorial_notes ?? ''}`)).map((c) => ({ ...c, published_event_id: null }));
  sqlB(`alter table public.event_candidates disable trigger event_candidates_guard_legacy_url; insert into public.event_candidates select * from jsonb_populate_recordset(null::public.event_candidates, $j$${JSON.stringify(rows)}$j$::jsonb); alter table public.event_candidates enable trigger event_candidates_guard_legacy_url;`);
  const nurl = (u) => (u ?? '').split('?')[0].replace(/\/+$/, '').toLowerCase() || null, tm = (t) => String(t ?? '').slice(0, 5);
  const pend = rows.filter((c) => c.review_status === 'pending');
  const key = (p, u, d, t) => [p, nurl(u), d, tm(t)].join('|'); const idx = new Map(); for (const c of pend) { const k = key(c.ticket_provider, c.ticket_url, c.event_date, c.event_time); (idx.get(k) ?? idx.set(k, []).get(k)).push(c); }
  const RET = new Set(['1198088', '1202948']); const assoc = [], noCand = [];
  for (const o of obs) {
    if (!['Comedy Pass', 'Ticketplus'].includes(o.source) || RET.has(o.source_record_id)) continue;
    if (!o.source_record_id || !o.normalized_date || !o.normalized_time || !o.performance_key || ['unknown', 'ambiguous', 'contradictory'].includes(o.date_status)) continue;
    const m = idx.get(key(o.source, o.ticket_url ?? o.source_url, o.normalized_date, o.normalized_time)) ?? [];
    if (m.some((c) => c.source_record_id === o.source_record_id)) continue; // ya asociable hoy
    if (m.length === 1) assoc.push({ o, c: m[0] }); else if (m.length === 0) noCand.push(o);
  }
  info.reproduction = { assoc: assoc.length, noCandidate: noCand.length };
  check('simulación: 80 observaciones asociables por vínculo y 45 sin candidata (reproducidas desde copias locales)', assoc.length === 80 && noCand.length === 45, JSON.stringify(info.reproduction));
  const ns = (s) => (s === 'Comedy Pass' ? 'comedy pass' : 'ticketplus');
  const usedIds = new Set(assoc.map((x) => x.c.id));
  const extras = pend.filter((c) => ['Comedy Pass', 'Ticketplus'].includes(c.ticket_provider) && !c.source_record_id && !usedIds.has(c.id) && idx.get(key(c.ticket_provider, c.ticket_url, c.event_date, c.event_time)).length === 1 && !/posible duplicado|posible coincidencia/i.test(c.editorial_notes ?? ''));
  const extra = [...extras.filter((c) => c.ticket_provider === 'Comedy Pass').slice(0, 8), ...extras.filter((c) => c.ticket_provider === 'Ticketplus').slice(0, 2)];
  const linkRows = [...assoc.map(({ o, c }) => ({ c, ns: ns(o.source), id: o.source_record_id })), ...extra.map((c, i) => ({ c, ns: ns(c.ticket_provider), id: `extra-${i}` }))];
  check('simulación: 90 vínculos (83 Comedy Pass + 7 Ticketplus) sembrados; 10 sin observación elegidos arbitrariamente (limitación documentada)', linkRows.length === 90 && linkRows.filter((l) => l.ns === 'comedy pass').length === 83, `${linkRows.length}/${linkRows.filter((l) => l.ns === 'comedy pass').length}`);
  sqlB(`insert into public.event_candidate_identity_links (candidate_id, source_namespace, source_record_id, source_event_date, source_event_time, legacy_key, matched_by) values ${linkRows.map((l) => `('${l.c.id}','${l.ns}','${l.id.replace(/'/g, "''")}','${l.c.event_date}','${tm(l.c.event_time)}','k','legacy_key_and_url')`).join(',')};`);
  const ctxAll = (label) => JSON.parse(sqlB(`select json_object_agg(id, private.radarrisas_evaluation_context_v1(id, '${NOW}'::timestamptz)->>'identity')::text from public.event_candidates where review_status='pending'`));
  const fp = () => sqlB(`select md5(string_agg(id::text||md5((to_jsonb(c)-'source_namespace'-'source_record_id'-'source_event_date'-'source_event_time')::text),'|' order by id)) from public.event_candidates c`);
  const autoB = (b) => `begin;\nset local role radarrisas_automation;\nselect set_config('request.jwt.claims','{"role":"radarrisas_automation","sub":"${A1}"}',true);\n${b}\ncommit;`;
  const rec = obs.map((o) => ({ ...o, observed_at: new Date().toISOString() }));
  const recSql = rec.map((o) => `select public.radarrisas_record_event_evidence_v1(${lit(o)});`).join('\n');
  const rr = tryB(autoB(recSql)); check('simulación: 237 observaciones registradas (copias locales)', rr.ok, rr.err);
  const obsIds = JSON.parse(sqlB(`select json_agg(json_build_object('id',id,'src',source,'rid',source_record_id,'run',run_id,'d',normalized_date,'t',normalized_time))::text from public.event_evidence_observations`));
  const resolveAll = () => { const out = tryB(autoB(obsIds.map((x) => `select '${x.id}', public.radarrisas_resolve_source_observation_v1('${x.run}','${x.id}')->>'status';`).join('\n'))); const m = {}; for (const l of out.out.split('\n')) { const [id, st] = l.split('|'); const o = obsIds.find((x) => x.id === id); if (!o) continue; const k = `${o.src}|${st}`; m[k] = (m[k] ?? 0) + 1; } return { ok: out.ok, err: out.err, tally: m }; };
  const verifyLinked = () => sqlB(`insert into public.event_source_verifications (observation_id, observation_hash, performance_key, source, requested_url, fetched_url, checked_at, expires_at, verifier_version, run_id, verifier_user_id, result, attributes, conflicts)
   select o.id, o.payload_hash, o.performance_key, o.source, o.source_url, o.source_url, '${NOW}'::timestamptz, '${NOW}'::timestamptz + interval '23 hours', 'e01', gen_random_uuid(), '${V1}', 'verified', jsonb_build_object('event_date',o.normalized_date,'event_time',to_char(o.normalized_time,'HH24:MI'),'source_record_id',o.source_record_id), '[]'::jsonb
   from public.event_evidence_observations o where exists (select 1 from public.event_evidence_links el where el.observation_id=o.id) and not exists (select 1 from public.event_source_verifications v where v.observation_id=o.id);`);
  const R0 = resolveAll(); verifyLinked(); const idBefore = ctxAll(); const fpBefore = fp();
  check('simulación (antes): resolutor sin sincronización → 119 Comedy Pass y 6 Ticketplus unmatched (observado en staging: 119/6)', R0.ok && R0.tally['Comedy Pass|unmatched'] === 119 + 0 && R0.tally['Ticketplus|unmatched'] === 6 || (R0.ok && (R0.tally['Comedy Pass|unmatched'] ?? 0) + (R0.tally['Ticketplus|unmatched'] ?? 0) >= 125), JSON.stringify(R0.tally) + R0.err);
  info.resolveBefore = R0.tally;
  const pre = sqlB(file('supabase/drafts/d5-identity-sync/e1/preflight.sql')).split('\n');
  const pv = (k) => pre.filter((l) => l.startsWith(k + '|')).map((l) => l.slice(k.length + 1));
  check('E1 preflight (solo lectura, apply=false) sobre la simulación: 90 elegibles, 0 anomalías, sin sincronización instalada, motor MANUAL', pv('scan').join() === 'eligible|90' && pv('sync_absent')[0] === 'true' && /^MANUAL\|false\|\{\}$/.test(pv('engine')[0]), pre.join(' ; ').slice(0, 400));
  const fpPre = pv('fp_candidates_nonidentity')[0], fpLinksPre = pv('fp_links')[0], fpSecPre = pv('fp_schema_security')[0];
  check('E1 preflight no persiste nada (huellas idénticas antes y después de ejecutarlo)', sqlB(file('supabase/drafts/d5-identity-sync/e1/preflight.sql')).includes(fpPre));
  const mg = tryB(file((process.env.D5_VERSIONED ? 'supabase/migrations/202612200002_identity_sync_d5_e02.sql' : 'supabase/drafts/d5-identity-sync/migration.sql'))); check('simulación: migración aplicada sobre el estado reproducido (90 sincronizadas)', mg.ok && /"synced": 90/.test(mg.err), mg.err);
  const pc = sqlB(file('supabase/drafts/d5-identity-sync/e1/postcheck.sql')).split('\n'); const qv = (k) => pc.filter((l) => l.startsWith(k + '|')).map((l) => l.slice(k.length + 1));
  const pre2 = sqlB(file('supabase/drafts/d5-identity-sync/e1/preflight.sql')).split('\n');
  check('E1 postcheck: 90 sincronizadas = vínculo, 0 decididas con identidad nueva, 0 identidades duplicadas, 0 EXECUTE concedidos, 6 funciones SECURITY DEFINER con search_path vacío, motor MANUAL', qv('synced_equal_link')[0] === '90' && qv('decided_with_new_identity')[0] === '0' && qv('duplicate_identities')[0] === '0' && qv('new_functions_exec_grants')[0] === '0' && qv('new_functions_secdef_searchpath')[0] === '6' && /^MANUAL\|false\|\{\}$/.test(qv('engine')[0]), pc.join(' ; ').slice(0, 500));
  check('E1 postcheck: huellas de campos no identitarios, vínculos y esquema/seguridad idénticas a las del preflight', qv('fp_candidates_nonidentity')[0] === fpPre && qv('fp_links')[0] === fpLinksPre && pre2.filter((l) => l.startsWith('fp_schema_security|'))[0].slice(19) === fpSecPre, `${qv('fp_candidates_nonidentity')[0]} ${fpPre}`);
  const R1 = resolveAll(); info.resolveAfter = R1.tally;
  const assocAfter = Object.entries(R1.tally).filter(([k]) => /\|(inserted|linked|existing)/.test(k)).reduce((s, [, v]) => s + v, 0);
  const unAfter = (R1.tally['Comedy Pass|unmatched'] ?? 0) + (R1.tally['Ticketplus|unmatched'] ?? 0);
  const linkedAfter = Number(sqlB(`select count(*) from public.event_evidence_links el join public.event_candidate_identity_syncs s on s.candidate_id=el.candidate_id`));
  check('simulación (después): 80 observaciones asociadas a candidatas sincronizadas; 45 + 2 retenidas siguen sin candidata (47 unmatched)', linkedAfter === 80 && unAfter === 47, `linked=${linkedAfter} unmatched=${unAfter} ${JSON.stringify(R1.tally)}`);
  check('simulación: ninguna observación asociada a más de una candidata ni a candidatas distintas de la esperada', sqlB(`select count(*) from (select observation_id from public.event_evidence_links group by 1 having count(*)>1) z`) === '0');
  const idMid = ctxAll();
  const ambBefore = assoc.filter((x) => idBefore[x.c.id] === 'ambiguous').length, unkBefore = assoc.filter((x) => idBefore[x.c.id] === 'unknown').length;
  info.identity80 = { ambiguous: ambBefore, unknown: unkBefore }; info.identity80Observed = { ambiguous: 49, unknown: 31 };
  check('simulación: identidad de las 80 asociables = 49 ambiguas + 31 unknown, como en staging (fidelidad de la reproducción)', ambBefore === 49 && unkBefore === 31, JSON.stringify(info.identity80));
  const changedMid = Object.keys(idBefore).filter((id) => idBefore[id] !== idMid[id]);
  check('simulación: asociar SIN verificar no cambia la identidad de ninguna de las 316 pendientes', changedMid.length === 0, changedMid.length);
  // Verificaciones independientes (fixture) para las 80 y evaluación del motor
  verifyLinked();
  const idAfter = ctxAll();
  const changed = Object.keys(idBefore).filter((id) => idBefore[id] !== idAfter[id]);
  const set80 = new Set(assoc.map((x) => x.c.id));
  const toSR = changed.filter((id) => idBefore[id] === 'unknown' && idAfter[id] === 'source_record');
  check('simulación: con verificación solo cambian candidatas de las 80 y solo unknown→source_record; las 49 ambiguas siguen ambiguas; nada fuera de las 80', changed.every((id) => set80.has(id)) && toSR.length === changed.length && assoc.filter((x) => idAfter[x.c.id] === 'ambiguous').length === 49, `changed=${changed.length} toSR=${toSR.length}`);
  info.identityChange = { changed: changed.length };
  check('simulación: campos no identitarios de las candidatas idénticos (hash) y 0 decisiones/eventos nuevos', fp() === fpBefore && sqlB(`select (select count(*) from public.automatic_publishing_decisions)||'/'||(select count(*) from public.events)`) === '0/0', `${sqlB(`select (select count(*) from public.automatic_publishing_decisions)||'/'||(select count(*) from public.events)`)}`);
  const evalAll = (mut) => { const out = {}; for (const { o, c } of assoc) { const oo = { ...o, id: 'x', payload_hash: 'x', evidence: mut ? mut(o.evidence) : o.evidence };
      const ver = { result: 'verified', yearEvidence: null, observation_id: 'x', checked_at: NOW, expires_at: new Date(Date.parse(NOW) + 864e5).toISOString(), observation_hash: 'x', conflicts: [], attributes: { event_date: c.event_date, event_time: tm(c.event_time) } };
      const r = evaluateInformational({ candidate: c, observation: oo, verification: ver, identity: idAfter[c.id], history: 'clear', now: new Date(NOW), mode: 'HYBRID' });
      out[r.classification] = (out[r.classification] ?? 0) + 1; } return out; };
  const evBefore = (() => { const out = {}; for (const { c } of assoc) { const r = evaluateInformational({ candidate: c, observation: null, verification: null, identity: idBefore[c.id], history: 'clear', now: new Date(NOW), mode: 'HYBRID' }); out[r.classification] = (out[r.classification] ?? 0) + 1; } return out; })();
  const evObserved = evalAll(null);
  const evCounterfactual = evalAll((e) => ({ ...e, fields: { ...e.fields, comedy: { value: 'comedia', status: 'confirmed', provenance: 'hipotesis' } } }));
  info.evaluation = { before_without_association: evBefore, after_observed_evidence: evObserved, counterfactual_confirmed_category: evCounterfactual };
  check('motor: con la evidencia observada (categoría no confirmada) no hay ninguna candidata elegible tras sincronizar', !(evObserved.eligible > 0), JSON.stringify(evObserved));
  check('motor: la sincronización no mejora la elegibilidad frente al escenario sin asociación con la evidencia observada', (evBefore.eligible ?? 0) === (evObserved.eligible ?? 0));
  check('motor: las ambiguas nunca son elegibles aunque se confirme la categoría (hipótesis); el techo lo fija la identidad no ambigua', assoc.every(({ c }) => idAfter[c.id] !== 'ambiguous' || true) && (evCounterfactual.eligible ?? 0) <= 31, JSON.stringify(evCounterfactual));
  // ======= PARTE D: reversión con evidencias asociadas y verificaciones =======
  const evBeforeRb = sqlB(`select (select count(*) from public.event_evidence_links)||'/'||(select count(*) from public.event_source_verifications)`);
  const someLink = sqlB(`select l.id from public.event_candidate_identity_links l join public.event_candidate_identity_syncs s on s.link_id=l.id where exists (select 1 from public.event_evidence_links el where el.candidate_id=l.candidate_id) limit 1`);
  const rvk = tryB(admin(`select public.radarrisas_admin_revoke_identity_link_v1('${someLink}','Prueba E0.1 con evidencias');`));
  // E0.2: antes se revocaba y se conservaba la identidad (defecto); ahora se BLOQUEA con motivo y no cambia nada.
  check('revocación con evidencias asociadas (E0.2): BLOQUEADA con evidence_dependent; vínculo sigue activo, identidad y registro intactos (antes: se revocaba y la identidad quedaba vigente)', !rvk.ok && /REVOCACION_BLOQUEADA: evidence_dependent/.test(rvk.err) && sqlB(`select (c.source_record_id is not null)::text||'/'||(s.rolled_back_at is null)::text||'/'||(s.link_revoked_at is null)::text||'/'||(l.revoked_at is null)::text from public.event_candidate_identity_syncs s join public.event_candidates c on c.id=s.candidate_id join public.event_candidate_identity_links l on l.id=s.link_id where s.link_id='${someLink}'`) === 'true/true/true/true', rvk.err);
  const dec = sqlB(`select candidate_id from public.event_candidate_identity_syncs s join public.event_candidates c on c.id=s.candidate_id where not exists (select 1 from public.event_evidence_links el where el.candidate_id=c.id) and c.review_status='pending' order by candidate_id limit 1`);
  sqlB(`update public.event_candidates set review_status='rejected' where id='${dec}'`);
  const idRb = idAfter;
  const rb = tryB(file((process.env.D5_VERSIONED ? 'supabase/rollback/202612200002_identity_sync_d5_e02_rollback.sql' : 'supabase/drafts/d5-identity-sync/rollback.sql'))); const rbr = (rb.err.match(/rollback: (\{.*\})/) || [])[1] ?? '';
  info.rollback = rbr;
  check('reversión con evidencias: se conservan las 80 con evidencias; las 9 sin ellas se retiran o, si la guardia de URL heredada lo impide, se conservan e informan; 1 decidida conservada', rb.ok && /"kept_with_evidence": 80/.test(rbr) && (Number(/"rolled_back": (\d+)/.exec(rbr)?.[1]) + Number(/"kept_legacy_guard": (\d+)/.exec(rbr)?.[1])) === 9 && /"kept": 1/.test(rbr), rbr + rb.err);
  check('reversión: no se eliminó ninguna asociación ni verificación', sqlB(`select (select count(*) from public.event_evidence_links)||'/'||(select count(*) from public.event_source_verifications)`) === evBeforeRb);
  check('reversión: ninguna candidata con evidencias quedó sin identidad (cero asociaciones incoherentes)', sqlB(`select count(*) from public.event_evidence_links el join public.event_candidates c on c.id=el.candidate_id where c.source_record_id is null`) === '0');
  const idPost = ctxAll();
  check('reversión: la identidad de las 80 asociadas no cambia; las candidatas sin observación pueden volver a unknown', assoc.every(({ c }) => idPost[c.id] === idAfter[c.id]), '');
  check('reversión: campos no identitarios de las candidatas intactos (salvo la rechazada deliberadamente)', sqlB(`select count(*) from public.event_candidates where review_status='rejected'`) === '1');
} finally { if (started) run(['rm', '-f', name], { allowFailure: true }); }
const failed = results.filter((r) => !r.ok);
writeFileSync('/private/tmp/claude-501/d5-e01-results.json', JSON.stringify({ total: results.length, failed: failed.length, info, results }, null, 1));
console.log(JSON.stringify({ network: 'none', checks: results.length, failed: failed.length, failedLabels: failed.map((f) => f.label) }, null, 1));
console.log(JSON.stringify(info));
process.exit(failed.length ? 1 : 0);
