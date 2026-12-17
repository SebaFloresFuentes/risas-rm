// Consultas de SOLO LECTURA del paquete de ejecución (prevalidación y verificación posterior) de la corrección compensatoria.
// Cada una devuelve UNA tabla de comprobaciones con el resultado esperado, el obtenido y OK / DETENER / INFO: así el editor SQL de
// Supabase (que muestra solo el último resultado) deja el diagnóstico completo en una pantalla.
import { createHash } from 'node:crypto';
import { STAGING_MARKER_VERSION, immutableExpr, guardExpr, validateScope } from './compensate-comedian-show.mjs';

const lit = v => (v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const HEX = /^[0-9a-f]{32}$/;

function common({ plan, snapshot, triggers }) {
  const scope = validateScope(plan.filas.map(r => r.id));
  const snap = new Map(snapshot.map(r => [String(r.id).toLowerCase(), r]));
  const touched = new Set(plan.filas.filter(r => ['corregible', 'ya_aplicada'].includes(r.estado)).map(r => r.id));
  if (snap.size !== scope.length) throw new Error('La instantánea no cubre el alcance');
  for (const t of triggers) if (![t.fn_md5, t.def_md5].every(h => HEX.test(h)) || !/^[A-Za-z0-9_]+$/.test(t.tgname) || !/^[A-Za-z]$/.test(t.tgenabled)) throw new Error('Huella de trigger inválida');
  const trigText = triggers.map(t => `${t.tgname}:${t.tgenabled}`).join(',');
  const fpText = triggers.map(t => `${t.fn_md5}/${t.def_md5}`).join(',');
  const respaldo = scope.map(id => { const r = snap.get(id); return `(${lit(id)}, ${lit(r.guard_hash)}, ${lit(r.inmutable_hash)}, ${lit(createHash('md5').update(String(r.editorial_notes ?? ''), 'utf8').digest('hex'))}, ${lit(r.updated_at)}::timestamptz, ${touched.has(id)})`; }).join(',\n    ');
  const total = Number(snapshot.length);
  const pendingClean = snapshot.filter(r => r.review_status === 'pending' && !r.published_event_id).length;
  return { scope, touched, trigText, fpText, respaldo, total, pendingClean };
}
const trigSql = `(select string_agg(tgname::text || ':' || tgenabled::text, ',' order by tgname) from pg_trigger where tgrelid = 'public.event_candidates'::regclass and not tgisinternal)`;
const fpSql = `(select string_agg(md5(pg_get_functiondef(tgfoid)) || '/' || md5(pg_get_triggerdef(oid)), ',' order by tgname) from pg_trigger where tgrelid = 'public.event_candidates'::regclass and not tgisinternal)`;
const GUARD = guardExpr('c'), IMM = immutableExpr('c');
const wrap = (title, checks) => `-- ${title}
-- SOLO LECTURA: no modifica nada. Resultado: una tabla; cada fila debe decir OK (o INFO). Cualquier DETENER = parar y avisar.
with respaldo(id, guard_hash, inmutable_hash, notes_md5, updated_at, tocar) as (values
    %RESPALDO%
), alcance as (
  select c.*, ${GUARD} as g_now, ${IMM} as i_now, md5(coalesce(c.editorial_notes, '')) as n_now, r.guard_hash as r_guard, r.inmutable_hash as r_inm, r.notes_md5 as r_notes, r.updated_at as r_upd, r.tocar
  from public.event_candidates c join respaldo r on r.id = c.id::text
), checks(n, comprobacion, esperado, obtenido, info) as (
${checks}
)
select n, comprobacion, esperado, obtenido, case when info then 'INFO' when esperado = obtenido then 'OK' else 'DETENER' end as resultado from checks
union all
select 99, 'RESULTADO GLOBAL', 'OK', case when count(*) filter (where not info and esperado <> obtenido) = 0 then 'OK' else 'DETENER' end,
       case when count(*) filter (where not info and esperado <> obtenido) = 0 then 'OK' else 'DETENER' end from checks
order by 1;
`;

export function buildPrevalidationSql({ plan, snapshot, triggers, totals }) {
  const c = common({ plan, snapshot, triggers });
  const n = c.scope.length, k = c.touched.size;
  const checks = [
    `  select 1, 'Marca de staging: migración ${STAGING_MARKER_VERSION} presente (en producción es 0)', '1', (select count(*)::text from supabase_migrations.schema_migrations where version = '${STAGING_MARKER_VERSION}'), false`,
    `  select 2, 'Candidatas del alcance presentes', '${n}', (select count(*)::text from alcance), false`,
    `  select 3, 'Del alcance: pendientes y sin publicar (igual que en el respaldo)', '${c.pendingClean}', (select count(*)::text from alcance where review_status = 'pending' and published_event_id is null), false`,
    `  select 4, 'Sello de concurrencia igual al del respaldo (las ${n}: nada cambió desde el respaldo)', '${n}', (select count(*)::text from alcance where g_now = r_guard), false`,
    `  select 5, 'Huella de las demás columnas igual al respaldo', '${n}', (select count(*)::text from alcance where i_now = r_inm), false`,
    `  select 6, 'Notas editoriales idénticas al respaldo', '${n}', (select count(*)::text from alcance where n_now = r_notes), false`,
    `  select 7, 'Candidatas a corregir con artista aún vacío', '${k}', (select count(*)::text from alcance where tocar and (comedian is null or btrim(comedian) = '')), false`,
    `  select 8, 'Candidatas a corregir con espectáculo vacío o ya igual al objetivo', '${k}', (select count(*)::text from alcance where tocar and (show is null or btrim(show) = '' or show in (${[...new Set(plan.filas.filter(r => c.touched.has(r.id)).map(r => lit(r.despues.show)))].join(', ')}))), false`,
    `  select 9, 'Triggers de event_candidates (nombre:estado)', ${lit(c.trigText)}, coalesce(${trigSql}, ''), false`,
    `  select 10, 'Huellas de las funciones y definiciones de esos triggers', ${lit(c.fpText)}, coalesce(${fpSql}, ''), false`,
    `  select 11, 'Total de filas en event_candidates (referencia; puede variar si corre la ingesta)', ${lit(String(totals?.total ?? ''))}, (select count(*)::text from public.event_candidates), true`,
    `  select 12, 'Distribución por estado (referencia)', ${lit(totals?.byStatus ?? '')}, (select string_agg(review_status || '=' || n, ',' order by review_status) from (select review_status, count(*) n from public.event_candidates group by 1) s), true`,
  ].join('\n  union all\n');
  return wrap('01 · PREVALIDACIÓN (solo lectura) — ejecutar ANTES del ensayo y de nuevo inmediatamente antes de la aplicación definitiva', checks).replace('%RESPALDO%', c.respaldo);
}

export function buildPostVerificationSql({ plan, snapshot, triggers, totals }) {
  const c = common({ plan, snapshot, triggers });
  const n = c.scope.length, k = c.touched.size, excl = n - k;
  const target = plan.filas.filter(r => c.touched.has(r.id)).map(r => `(${lit(r.id)}, ${lit(r.despues.comedian)}, ${lit(r.despues.show)})`).join(',\n    ');
  const checks = [
    `  select 1, 'Marca de staging presente', '1', (select count(*)::text from supabase_migrations.schema_migrations where version = '${STAGING_MARKER_VERSION}'), false`,
    `  select 2, 'Candidatas corregidas: artista y espectáculo objetivo', '${k}', (select count(*)::text from alcance a join (values\n    ${target}\n  ) t(id, ar, sh) on t.id = a.id::text where a.comedian = t.ar and a.show = t.sh), false`,
    `  select 3, 'Candidatas excluidas (bloqueadas / no reproducibles) exactamente como estaban (sello original)', '${excl}', (select count(*)::text from alcance where not tocar and g_now = r_guard), false`,
    `  select 4, 'Huella de las demás columnas intacta en las ${n}', '${n}', (select count(*)::text from alcance where i_now = r_inm), false`,
    `  select 5, 'Notas editoriales (observaciones, historial, conflictos) idénticas en las ${n}', '${n}', (select count(*)::text from alcance where n_now = r_notes), false`,
    `  select 6, 'Estado editorial intacto: pendientes y sin publicar (igual que en el respaldo)', '${c.pendingClean}', (select count(*)::text from alcance where review_status = 'pending' and published_event_id is null), false`,
    `  select 7, 'updated_at cambió solo en las corregidas', '${k}', (select count(*)::text from alcance where updated_at <> r_upd), false`,
    `  select 8, 'updated_at igual al original en las excluidas', '${excl}', (select count(*)::text from alcance where not tocar and updated_at = r_upd), false`,
    `  select 9, 'Triggers sin cambios (nombre:estado)', ${lit(c.trigText)}, coalesce(${trigSql}, ''), false`,
    `  select 10, 'Huellas de los triggers sin cambios', ${lit(c.fpText)}, coalesce(${fpSql}, ''), false`,
    `  select 11, 'Total de filas en event_candidates (referencia)', ${lit(String(totals?.total ?? ''))}, (select count(*)::text from public.event_candidates), true`,
    `  select 12, 'Distribución por estado (referencia)', ${lit(totals?.byStatus ?? '')}, (select string_agg(review_status || '=' || n, ',' order by review_status) from (select review_status, count(*) n from public.event_candidates group by 1) s), true`,
  ].join('\n  union all\n');
  return wrap('06 · VERIFICACIÓN POSTERIOR (solo lectura) — ejecutar inmediatamente después de la aplicación definitiva', checks).replace('%RESPALDO%', c.respaldo);
}
