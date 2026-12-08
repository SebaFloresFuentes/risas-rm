// Ensayo aislado de la activación D5 sobre una copia restaurada de staging
// (Docker sin red). Nunca conecta con Supabase.
//
//   node scripts/dev/rehearse-d5-local.mjs <exportación-de-staging> <normalized-candidates.json> <informe.json>
//
// Genera las acciones D5 con la bandera activada (mismo plan que
// plan-supabase-sync) y reproduce la rama de origen de apply-supabase-sync:
// clasificación v3 → historical_confirmed (omitir) / incomplete_source_record
// (cola de revisión) / ingesta v2. Lo aplica dos veces y compara huellas.
import { readFileSync, writeFileSync } from 'node:fs';
import { DATA_FP_SQL, withRestoredCopy } from './prod-copy.mjs';
import { transitionAction } from '../lib/source-identity-transition.mjs';
import { classifySourceBeforeIngest } from '../lib/source-history-gate.mjs';

const [exportDir, normalizedPath, reportPath] = process.argv.slice(2);
if (!exportDir || !normalizedPath || !reportPath) throw new Error('uso: rehearse-d5-local.mjs <exportación> <normalized-candidates.json> <informe.json>');
const env = { RADARRISAS_SOURCE_ID_TRANSITION: 'true' };
const normalized = JSON.parse(readFileSync(normalizedPath, 'utf8'));

const actions = [];
const skipped = {};
for (const [list, incomplete] of [[normalized.needsVerification ?? [], true], [normalized.candidates ?? [], false]]) {
  for (const candidate of list) {
    if (!['Comedy Pass', 'Ticketplus'].includes(candidate.ticket_provider)) continue;
    if (incomplete && (candidate.region_status !== 'rm' || !candidate.source_url || !candidate.original_title)) { skipped.incompleteNotEligible = (skipped.incompleteNotEligible ?? 0) + 1; continue; }
    const action = transitionAction(candidate, { incomplete, env });
    if (!action) { const k = `${candidate.ticket_provider}:sin_id_valido`; skipped[k] = (skipped[k] ?? 0) + 1; continue; }
    actions.push(action);
  }
}
const keys = actions.map((a) => a.idempotencyKey);
const ids = actions.map((a) => `${a.candidate.source_namespace}|${a.candidate.source_id}`);

const lit = (v) => `$j$${JSON.stringify(v)}$j$::jsonb`;
const IDENTITY_SQL = `select json_build_object(
  'links', (select count(*) from public.event_candidate_identity_links),
  'dup_source_ids', (select count(*) from (select source_namespace, source_record_id from public.event_candidate_identity_links group by 1,2 having count(distinct candidate_id) > 1) d),
  'dup_pending_performance', (select count(*) from (select lower(btrim(coalesce(venue,''))), event_date, event_time, lower(btrim(coalesce(ticket_url,''))) from public.event_candidates where review_status='pending' and event_date is not null group by 1,2,3,4 having count(*) > 1) d),
  'candidates_by_status', (select json_object_agg(review_status, n) from (select review_status, count(*) n from public.event_candidates group by 1) s),
  'events', (select count(*) from public.events),
  'events_row_md5', (select md5(coalesce(string_agg(md5(to_jsonb(e)::text), '' order by e.id), '')) from public.events e),
  'candidates_row_md5', (select md5(coalesce(string_agg(md5(to_jsonb(c)::text), '' order by c.id), '')) from public.event_candidates c),
  'engine', (select string_agg(mode||'|'||enabled||'|'||authorized_sources::text, ';') from public.automatic_publishing_config),
  'decisions', (select count(*) from public.automatic_publishing_decisions)
)::text`;

const report = await withRestoredCopy(exportDir, async ({ sql, sqlTry }) => {
  const principal = sql(`select user_id from private.radarrisas_automation_principals where enabled order by created_at limit 1`);
  if (!principal) throw new Error('sin principal de automatización habilitado en la copia');
  const call = (rpc, body) => {
    const args = Object.entries(body).map(([k, v]) => `${k} => ${typeof v === 'boolean' ? v : lit(v)}`).join(', ');
    const r = sqlTry(`begin;
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation","sub":"${principal}"}', true);
select public.${rpc}(${args})::text;
commit;`);
    if (!r.ok) throw new Error(r.err.split('\n')[0]);
    return JSON.parse(r.out.split('\n').filter(Boolean).pop());
  };
  const pass = async () => { const rs = []; for (const a of actions) rs.push(await (async () => {
    const out = { key: a.idempotencyKey, provider: a.candidate.ticket_provider, sourceId: a.candidate.source_id, incomplete: a.action.includes('incomplete') };
    try {
      // Misma puerta que apply-supabase-sync (lanza si la clasificación no está permitida).
      const cls = { status: await classifySourceBeforeIngest(a.candidate, async (rpc, body) => call(rpc, body)) };
      out.classification = cls.status;
      if (cls.status === 'historical_confirmed') { out.outcome = 'historical_confirmed'; return out; }
      const title = a.candidate.original_title ?? a.candidate.show ?? a.candidate.comedian;
      if (cls.status === 'incomplete_source_record') {
        const q = call('radarrisas_queue_weak_identity_v1', { p_candidate: { ...a.candidate, idempotency_key: a.idempotencyKey, original_title: title }, p_incomplete: out.incomplete });
        out.outcome = `weak_review:${q?.status ?? 'ok'}`; return out;
      }
      const issues = a.candidate.issues ?? [];
      const candidate = { ...a.candidate, editorial_notes: `${a.candidate.editorial_notes ?? ''}${issues.length ? `; Pendiente: ${issues.join(', ')}` : ''}; Historia: ${cls.status}` };
      const r = call('radarrisas_ingest_source_candidate_v2', { p_candidate: candidate, p_incomplete: out.incomplete });
      out.outcome = r?.status ?? 'sin_estado'; out.candidateId = r?.id ?? null;
    } catch (e) { out.outcome = 'error'; out.error = e.message; }
    return out;
  })()); return rs; };
  const tally = (rs) => rs.reduce((m, r) => { const k = `${r.provider}:${r.outcome}`; m[k] = (m[k] ?? 0) + 1; return m; }, {});
  const before = JSON.parse(sql(IDENTITY_SQL));
  const fpBefore = sql(DATA_FP_SQL);
  const first = await pass();
  const afterFirst = JSON.parse(sql(IDENTITY_SQL));
  const fpFirst = sql(DATA_FP_SQL);
  const second = await pass();
  const afterSecond = JSON.parse(sql(IDENTITY_SQL));
  const fpSecond = sql(DATA_FP_SQL);
  const changed = (a, b) => { const A = new Map(JSON.parse(a).map((x) => [x.table, x])); return JSON.parse(b).filter((x) => !A.has(x.table) || A.get(x.table).md5 !== x.md5).map((x) => `${x.table}:${A.get(x.table)?.count ?? 0}→${x.count}`); };
  return {
    kind: 'radarrisas-d5-local-rehearsal', at: new Date().toISOString(), network: 'none', exportDir, normalized: normalizedPath, normalizedGeneratedAt: normalized.generatedAt,
    actions: actions.length, uniqueKeys: new Set(keys).size, uniqueSourceIds: new Set(ids).size, skipped,
    before, afterFirst, afterSecond,
    firstPass: tally(first), secondPass: tally(second),
    tablesChangedFirst: changed(fpBefore, fpFirst), tablesChangedSecond: changed(fpFirst, fpSecond),
    secondPassIdempotent: fpFirst === fpSecond,
    errors: [...first, ...second].filter((r) => r.outcome.startsWith('error')).slice(0, 20),
    sameCandidateBothPasses: first.filter((r, i) => r.candidateId && r.candidateId !== second[i].candidateId).length === 0,
    detail: first,
  };
});
writeFileSync(reportPath, JSON.stringify(report, null, 2), { mode: 0o600 });
const summary = { ...report, detail: `${report.detail.length} filas en el informe` };
console.log(JSON.stringify(summary, null, 2));
