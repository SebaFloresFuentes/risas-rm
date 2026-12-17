// Corrección compensatoria SOLO PARA STAGING de artista y espectáculo en candidatas ya creadas.
//
// Las RPC de ingesta devuelven `existing_candidate` y nunca actualizan una candidata existente, de modo que un
// reprocesamiento no corrige las filas ya creadas antes de ampliar el catálogo de comediantes. Este módulo es PURO:
// no abre conexiones, no lee secretos y no escribe en ninguna base. Calcula un plan a partir de (1) una instantánea
// de las filas (exportada con SQL de solo lectura), (2) la salida de `normalize-candidates.mjs` sobre datos ya
// capturados y (3) una lista cerrada de IDs. Genera SQL con comparación-y-cambio (CAS), todo-o-nada, idempotente,
// con reversión. El SQL termina en ROLLBACK salvo que se pida expresamente COMMIT.
import { createHash } from 'node:crypto';
import { normalizeEventUrl } from './event-normalization.mjs';

export const STAGING_REF = 'stckxqupsgcaifpwpshv';
export const PRODUCTION_REF = 'jfvvawackvodlvhrcndl';
export const TARGET_SHOW = 'Stand-up comedy';
export const SCOPE_MAX = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HASH = /^[0-9a-f]{32}$/;
export const STAGING_MARKER_VERSION = '202612010001'; // migración instalada solo en staging (AGENTS.md); su presencia distingue el entorno en la propia base
export const REQUIRED_SNAPSHOT_KEYS = ['id', 'comedian', 'show', 'review_status', 'published_event_id', 'event_date', 'event_time', 'venue', 'comuna', 'price_from', 'ticket_url', 'source_url', 'editorial_notes', 'updated_at', 'source_record_id', 'guard_hash', 'inmutable_hash'];

// Sello de concurrencia: cualquier cambio posterior a la instantánea en estos campos (incluido updated_at) lo invalida.
export const guardExpr = alias => `md5(jsonb_build_object('comedian',${alias}.comedian,'show',${alias}.show,'review_status',${alias}.review_status,'published_event_id',${alias}.published_event_id,'editorial_notes',${alias}.editorial_notes,'event_date',${alias}.event_date,'event_time',${alias}.event_time,'venue',${alias}.venue,'comuna',${alias}.comuna,'price_from',${alias}.price_from,'ticket_url',${alias}.ticket_url,'source_url',${alias}.source_url,'updated_at',${alias}.updated_at)::text)`;

// Huella de TODAS las columnas salvo las tres autorizadas: detecta cualquier efecto colateral (triggers incluidos) sobre otras columnas.
export const immutableExpr = alias => `md5((to_jsonb(${alias}) - 'comedian' - 'show' - 'updated_at')::text)`;
export const sha256 = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const md5 = value => createHash('md5').update(String(value ?? ''), 'utf8').digest('hex');
const empty = v => v === null || v === undefined || String(v).trim() === '';
const titleKey = v => String(v ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const storedTitles = notes => [...String(notes ?? '').matchAll(/Título original: ([^;]+)/g)].map(m => titleKey(m[1]));
const hhmm = v => (v == null ? null : String(v).slice(0, 5));

export function assertStaging(ref) {
  if (ref === PRODUCTION_REF) throw new Error('Este script es exclusivo de staging: se rechazó el proyecto de producción');
  if (ref !== STAGING_REF) throw new Error('Proyecto no reconocido: solo se admite el proyecto de staging');
}

export function validateScope(ids) {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > SCOPE_MAX) throw new Error(`Lista de IDs inválida (1 a ${SCOPE_MAX})`);
  const clean = ids.map(String);
  if (clean.some(id => !UUID.test(id))) throw new Error('Todos los IDs deben ser UUID');
  if (new Set(clean.map(x => x.toLowerCase())).size !== clean.length) throw new Error('IDs duplicados en el alcance');
  return clean.map(x => x.toLowerCase());
}

/** SQL de SOLO LECTURA que exporta las filas del alcance (sirve de respaldo). */
export function buildSnapshotSql(ids, { columns, pretty = true } = {}) {
  const scope = validateScope(ids);
  const projection = columns ? `jsonb_build_object(${columns.map(c => `'${c}',c.${c}`).join(',')})` : 'to_jsonb(c)';
  return `-- SOLO LECTURA: respaldo/instantánea de ${scope.length} candidatas (guardar la salida como snapshot.json)\nselect ${pretty ? 'jsonb_pretty(' : '('}jsonb_agg(${projection} || jsonb_build_object('guard_hash', ${guardExpr('c')}, 'inmutable_hash', ${immutableExpr('c')}) order by c.id)) as snapshot\nfrom public.event_candidates c\nwhere c.id = any (array[${scope.map(id => `'${id}'`).join(',')}]::uuid[]);\n`;
}

function validateSnapshot(rows, scope) {
  if (!Array.isArray(rows)) throw new Error('La instantánea debe ser un arreglo');
  const ids = new Set();
  for (const row of rows) {
    for (const key of REQUIRED_SNAPSHOT_KEYS) if (!(key in row)) throw new Error(`Instantánea incompleta: falta «${key}»`);
    if (!UUID.test(String(row.id))) throw new Error('ID inválido en la instantánea');
    if (ids.has(row.id)) throw new Error('ID repetido en la instantánea');
    ids.add(row.id);
    if (!scope.includes(String(row.id).toLowerCase())) throw new Error('La instantánea contiene filas fuera del alcance autorizado');
    if (!HASH.test(String(row.guard_hash)) || !HASH.test(String(row.inmutable_hash))) throw new Error('Sello de concurrencia inválido');
  }
}

/**
 * Plan de corrección. Estados: corregible | ya_aplicada | bloqueada | no_reproducible.
 * Cada corrección se justifica SOLO con datos capturados (salida del normalizador + feed) y exige identidad verificable
 * (source_record_id igual al ID de origen), coincidencia exacta de URL + fecha + hora, y que recinto y comuna no hayan derivado.
 */
export function planCompensation({ scopeIds, snapshot, normalized }) {
  const scope = validateScope(scopeIds);
  validateSnapshot(snapshot, scope);
  const items = [...(normalized?.candidates ?? []), ...(normalized?.needsVerification ?? [])];
  const idents = normalized?.comedianIdentification ?? [];
  const byId = new Map(snapshot.map(r => [String(r.id).toLowerCase(), r]));
  const rows = scope.map(id => {
    const row = byId.get(id);
    const base = { id };
    if (!row) return { ...base, estado: 'bloqueada', motivo: 'fila_no_encontrada_en_instantanea' };
    const info = { ...base, titulo: (String(row.editorial_notes ?? '').match(/Título original: ([^;]+)/) ?? [])[1] ?? null, antes: { comedian: row.comedian ?? null, show: row.show ?? null } };
    const blocked = motivo => ({ ...info, estado: 'bloqueada', motivo });
    if (row.review_status !== 'pending') return blocked(`estado_${row.review_status}_no_pendiente`);
    if (row.published_event_id) return blocked('ya_publicada');
    const url = normalizeEventUrl(row.ticket_url);
    const sameFunction = items.filter(i => normalizeEventUrl(i.ticket_url) === url && i.event_date === String(row.event_date) && hhmm(i.event_time) === hhmm(row.event_time));
    if (sameFunction.length === 0) return { ...info, estado: 'no_reproducible', motivo: 'no_figura_en_los_datos_capturados' };
    // Una URL compartida NO prueba identidad (varias fuentes publican la misma función): se exige el ID de origen de la propia fila.
    if (empty(row.source_record_id)) return blocked('identidad_de_origen_no_verificable');
    const matches = sameFunction.filter(i => !empty(i.source_id ?? i.source_product_id) && String(i.source_id ?? i.source_product_id) === String(row.source_record_id));
    if (matches.length === 0) return blocked('identidad_de_origen_distinta');
    if (matches.length > 1) return blocked('coincidencia_ambigua');
    const item = matches[0];
    if (empty(row.venue) || empty(row.comuna) || row.venue !== item.venue || row.comuna !== item.comuna) return blocked('deriva_de_recinto_o_comuna');
    // El título que la fuente publica hoy debe ser el que la fila guardó: si cambió (p. ej. se reveló un invitado), no se atribuye
    // un nombre que la fila no tenía; queda para revisión.
    const itemTitle = titleKey((String(item.editorial_notes ?? '').match(/Título original: ([^;]+)/) ?? [])[1]);
    if (!itemTitle || !storedTitles(row.editorial_notes).includes(itemTitle)) return blocked('titulo_de_origen_cambio_desde_la_captura');
    if (Array.isArray(item.issues) && item.issues.length) return blocked(`observaciones_pendientes_en_origen:${item.issues.join('+')}`);
    const ident = idents.filter(i => normalizeEventUrl(i.source_url) === normalizeEventUrl(item.source_url) && i.event_date === item.event_date && hhmm(i.event_time) === hhmm(item.event_time))
      .find(i => i.status === 'confirmed' && i.provenance === 'catalogue_alias' && Array.isArray(i.names) && i.names.length && i.names.join(' + ') === item.comedian);
    if (!ident) return blocked('identificacion_no_confirmada_por_catalogo');
    // Espectáculo: el genérico por defecto, o un título que la propia fuente publicó (showIdentification con procedencia).
    const showEntry = (normalized?.showIdentification ?? []).find(i => normalizeEventUrl(i.source_url) === normalizeEventUrl(item.source_url) && i.event_date === item.event_date && hhmm(i.event_time) === hhmm(item.event_time));
    const showSource = item.show === TARGET_SHOW ? 'predeterminado' : (showEntry && showEntry.show === item.show && showEntry.provenance ? `${showEntry.provenance}${showEntry.kind ? `/${showEntry.kind}` : ''}` : null);
    if (empty(item.show) || String(item.show).length > 160 || !showSource) return blocked('espectaculo_no_justificado_por_la_fuente');
    if (empty(item.comedian) || String(item.comedian).length > 120 || /[\u0000-\u001f]/.test(item.comedian)) return blocked('nombre_no_valido');
    const despues = { comedian: item.comedian, show: item.show };
    const detail = { ...info, despues, guard_hash: row.guard_hash, inmutable_hash: row.inmutable_hash, updated_at: row.updated_at, notes_md5: md5(row.editorial_notes), cambios: ['comedian', 'show'] };
    if (row.comedian === despues.comedian && row.show === despues.show) return { ...detail, estado: 'ya_aplicada', motivo: 'sin_cambios', cambios: [] };
    if (!empty(row.comedian) || (!empty(row.show) && row.show !== despues.show)) return blocked('valores_existentes_distintos');
    const cambios = ['comedian', ...(empty(row.show) ? ['show'] : [])];
    return { ...detail, cambios, show_procedencia: showSource, estado: 'corregible', motivo: empty(row.show) ? 'artista_y_espectaculo_vacios_justificados_por_catalogo' : 'artista_vacio_justificado_por_catalogo_espectaculo_ya_coincide' };
  });
  // Dos filas de la misma función (URL + fecha + hora) no pueden recibir artistas distintos: se bloquean hasta resolver la ambigüedad.
  const groups = new Map();
  for (const r of rows.filter(x => x.estado === 'corregible')) {
    const src = byId.get(r.id);
    const key = `${normalizeEventUrl(src.ticket_url)}|${src.event_date}|${hhmm(src.event_time)}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  for (const group of groups.values()) if (new Set(group.map(r => r.despues.comedian)).size > 1) for (const r of group) { r.estado = 'bloqueada'; r.motivo = 'artistas_distintos_para_la_misma_funcion'; }
  const resumen = Object.fromEntries(['corregible', 'ya_aplicada', 'bloqueada', 'no_reproducible'].map(e => [e, rows.filter(r => r.estado === e).length]));
  return { alcance: scope.length, resumen, filas: rows };
}

const lit = value => {
  if (value === null || value === undefined) return 'null';
  const s = String(value);
  if (/[\u0000-\u001f]/.test(s)) throw new Error('Carácter de control en un literal SQL');
  return `'${s.replace(/'/g, "''")}'`;
};
const preflightSql = rows => `  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${STAGING_MARKER_VERSION}') then raise exception 'Preflight: no es el entorno de staging (falta la marca ${STAGING_MARKER_VERSION}); no se escribe nada'; end if;
  select count(*) into n_found from public.event_candidates where id = any (array[${rows.map(r => lit(r.id)).join(', ')}]::uuid[]);
  if n_found <> ${rows.length} then raise exception 'Preflight: el destino no contiene las % candidatas esperadas (encontradas %); no es el entorno de staging previsto, no se escribe nada', ${rows.length}, n_found; end if;
`;
const invariantSql = rows => `  -- Invariante: ninguna otra columna cambió (cubre los efectos de triggers sobre la propia tabla); si cambió, se revierte todo.
  select count(*) into n_bad from public.event_candidates c join (values
    ${rows.map(r => `(${lit(r.id)}, ${lit(r.inmutable_hash)})`).join(',\n    ')}
  ) as v(id, h) on c.id = v.id::uuid where ${immutableExpr('c')} <> v.h;
  if n_bad <> 0 then raise exception 'Invariante: % candidatas cambiaron columnas distintas de comedian, show y updated_at (se revierte todo)', n_bad; end if;
`;
const header = (title, meta) => `-- ${title}\n-- SOLO STAGING (${STAGING_REF}). Verificar el proyecto antes de ejecutar.\n${Object.entries(meta).map(([k, v]) => `-- ${k}: ${v}`).join('\n')}\n`;

/** Aplicación: todo-o-nada, CAS por fila con sello, idempotente. Termina en ROLLBACK salvo commit=true. */
export function buildApplySql(plan, { commit = false, rehearsal = false, meta = {} } = {}) {
  if (commit && rehearsal) throw new Error('El ensayo nunca puede confirmarse');
  const todo = plan.filas.filter(r => r.estado === 'corregible');
  const ya = plan.filas.filter(r => r.estado === 'ya_aplicada');
  if (!todo.length && !ya.length) throw new Error('No hay filas corregibles');
  const rows = [...todo, ...ya];
  const values = rows.map(r => `(${lit(r.id)}, ${lit(r.guard_hash)}, ${lit(r.despues.comedian)}, ${lit(r.despues.show)})`).join(',\n    ');
  return `${header('APLICAR corrección de artista y espectáculo', { filas: rows.length, corregibles: todo.length, ya_aplicadas: ya.length, modo: commit ? 'COMMIT' : 'ROLLBACK (ensayo)', ...meta })}
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
do $$
declare r record; n int; n_found int; n_bad int; n_ok int; n_upd int := 0; n_skip int := 0;
begin
${preflightSql(rows)}  for r in select * from (values
    ${values}
  ) as v(id, guard_hash, new_comedian, new_show) loop
    perform 1 from public.event_candidates where id = r.id::uuid for update;
    if not found then raise exception 'Candidata % no encontrada', r.id; end if;
    -- idempotencia: si ya tiene exactamente los valores objetivo, no se toca
    if exists (select 1 from public.event_candidates c where c.id = r.id::uuid and c.comedian is not distinct from r.new_comedian and c.show is not distinct from r.new_show) then
      n_skip := n_skip + 1; continue;
    end if;
    update public.event_candidates c
       set comedian = r.new_comedian, show = r.new_show, updated_at = now()
     where c.id = r.id::uuid
       and c.review_status = 'pending' and c.published_event_id is null
       and (c.comedian is null or btrim(c.comedian) = '') and (c.show is null or btrim(c.show) = '' or c.show = r.new_show)
       and ${guardExpr('c')} = r.guard_hash;
    get diagnostics n = row_count;
    if n <> 1 then raise exception 'Estado inesperado o modificación concurrente en la candidata % (se revierte todo)', r.id; end if;
    n_upd := n_upd + 1;
  end loop;
  if n_upd + n_skip <> ${rows.length} then raise exception 'Conteo inesperado (se revierte todo)'; end if;
${invariantSql(rows)}  raise notice 'actualizadas=%, ya_aplicadas=%', n_upd, n_skip;
${rehearsal ? `  -- ENSAYO: informa el resultado dentro de la transacción y la aborta a propósito; no se guarda nada.
  select count(*) into n_ok from public.event_candidates c join (values
    ${rows.map(r => `(${lit(r.id)}, ${lit(r.despues.comedian)}, ${lit(r.despues.show)})`).join(',\n    ')}
  ) as v(id, a, s) on c.id = v.id::uuid where c.comedian = v.a and c.show = v.s;
  raise exception 'ENSAYO OK: % de ${rows.length} candidatas quedaron con el artista y el espectáculo objetivo dentro de la transacción (actualizadas=%, ya_aplicadas=%) y 0 columnas ajenas cambiaron. Se aborta a propósito: NO se guardó nada.', n_ok, n_upd, n_skip;
` : ''}end $$;
${commit ? 'commit;' : 'rollback; -- ensayo: cambiar a COMMIT solo con autorización expresa (generar con --commit-sql)'}
`;
}

/** Reversión: restaura artista, espectáculo y updated_at originales solo si la fila sigue en el estado corregido. */
export function buildRevertSql(plan, { commit = false, meta = {} } = {}) {
  const rows = plan.filas.filter(r => r.estado === 'corregible' || r.estado === 'ya_aplicada');
  if (!rows.length) throw new Error('No hay filas que revertir');
  const values = rows.map(r => `(${lit(r.id)}, ${lit(r.antes.comedian)}, ${lit(r.antes.show)}, ${lit(r.updated_at)}, ${lit(r.despues.comedian)}, ${lit(r.despues.show)}, ${lit(r.notes_md5)})`).join(',\n    ');
  return `${header('REVERTIR corrección de artista y espectáculo', { filas: rows.length, modo: commit ? 'COMMIT' : 'ROLLBACK (ensayo)', ...meta })}
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
do $$
declare r record; n int; n_found int; n_bad int; n_ok int; n_upd int := 0; n_skip int := 0;
begin
${preflightSql(rows)}  for r in select * from (values
    ${values}
  ) as v(id, old_comedian, old_show, old_updated_at, cur_comedian, cur_show, notes_md5) loop
    perform 1 from public.event_candidates where id = r.id::uuid for update;
    if not found then raise exception 'Candidata % no encontrada', r.id; end if;
    if exists (select 1 from public.event_candidates c where c.id = r.id::uuid and c.comedian is not distinct from r.old_comedian and c.show is not distinct from r.old_show) then
      n_skip := n_skip + 1; continue;
    end if;
    update public.event_candidates c
       set comedian = r.old_comedian, show = r.old_show, updated_at = r.old_updated_at::timestamptz
     where c.id = r.id::uuid
       and c.review_status = 'pending' and c.published_event_id is null
       and c.comedian = r.cur_comedian and c.show = r.cur_show
       and md5(coalesce(c.editorial_notes, '')) = r.notes_md5;
    get diagnostics n = row_count;
    if n <> 1 then raise exception 'La candidata % cambió después de la corrección (se revierte todo)', r.id; end if;
    n_upd := n_upd + 1;
  end loop;
  if n_upd + n_skip <> ${rows.length} then raise exception 'Conteo inesperado (se revierte todo)'; end if;
${invariantSql(rows)}  raise notice 'revertidas=%, ya_revertidas=%', n_upd, n_skip;
end $$;
${commit ? 'commit;' : 'rollback; -- ensayo: cambiar a COMMIT solo con autorización expresa (generar con --commit-sql)'}
`;
}

/** Simula en memoria el efecto del SQL de aplicación sobre una instantánea (para pruebas e idempotencia). */
export function simulateApply(snapshot, plan, now = '2026-12-18T00:00:00.000Z') {
  const todo = new Map(plan.filas.filter(r => r.estado === 'corregible').map(r => [r.id, r]));
  return snapshot.map(row => {
    const t = todo.get(String(row.id).toLowerCase());
    if (!t) return { ...row };
    if (row.guard_hash !== t.guard_hash || !empty(row.comedian) || (!empty(row.show) && row.show !== t.despues.show)) throw new Error('CAS fallido');
    return { ...row, comedian: t.despues.comedian, show: t.despues.show, updated_at: now, guard_hash: sha256([row.id, now]).slice(0, 32) };
  });
}

export function renderReport(plan, meta = {}) {
  const L = [`# Informe de corrección compensatoria (staging) — ${meta.modo ?? 'DRY-RUN'}`, ''];
  for (const [k, v] of Object.entries(meta)) L.push(`- ${k}: ${v}`);
  L.push('', `Alcance: ${plan.alcance} · corregibles ${plan.resumen.corregible} · ya aplicadas ${plan.resumen.ya_aplicada} · bloqueadas ${plan.resumen.bloqueada} · no reproducibles ${plan.resumen.no_reproducible}`, '');
  L.push('| ID | Título original | Estado | Motivo | Artista antes → después | Espectáculo antes → después | Procedencia del espectáculo |', '|---|---|---|---|---|---|---|');
  for (const r of plan.filas) L.push(`| ${r.id} | ${r.titulo ?? '—'} | ${r.estado} | ${r.motivo} | ${r.antes?.comedian ?? '∅'} → ${r.despues?.comedian ?? '(sin cambio)'} | ${r.antes?.show ?? '∅'} → ${r.despues?.show ?? '(sin cambio)'} | ${r.show_procedencia ?? '—'} |`);
  L.push('', 'Campos tocados por el SQL: únicamente `comedian`, `show` y `updated_at`. No se modifican `editorial_notes` (observaciones históricas, duplicados y conflictos de horario se conservan), precios, fechas, recintos, enlaces ni estados de publicación.');
  return L.join('\n');
}

/**
 * Verificador INDEPENDIENTE del generador: valida un archivo SQL ya emitido antes de que alguien lo ejecute.
 * Rechaza producción, SQL sin las protecciones esperadas o con efectos fuera de alcance. No confía en quien lo generó.
 */
export function checkEmittedSql(sql, { kind = 'aplicar', expectedIds = null, expectedSha256 = null } = {}) {
  const problems = [];
  const text = String(sql);
  if (text.includes(PRODUCTION_REF)) problems.push('contiene la referencia de producción');
  if (!text.includes(`SOLO STAGING (${STAGING_REF})`)) problems.push('no declara el proyecto de staging');
  if (!/^begin;$/m.test(text)) problems.push('sin transacción explícita');
  if (!/set local lock_timeout/.test(text) || !/set local statement_timeout/.test(text)) problems.push('sin lock_timeout/statement_timeout');
  if (!/Preflight: el destino no contiene/.test(text)) problems.push('sin preflight de destino');
  if (!text.includes(`version = '${STAGING_MARKER_VERSION}'`) || !/Preflight: no es el entorno de staging/.test(text)) problems.push('sin comprobación de la marca de staging');
  if (!/Invariante: %/.test(text) || !text.includes(immutableExpr('c'))) problems.push('sin invariante de columnas ajenas');
  if (/ENSAYO OK/.test(text) && /\ncommit;/.test(text)) problems.push('un ensayo no puede terminar en commit');
  if (!/for update/.test(text)) problems.push('sin bloqueo de fila');
  if (!/n <> 1/.test(text)) problems.push('sin verificación de una fila por actualización');
  const code = text.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  if (/\b(delete|insert|truncate|drop|alter|grant|revoke|create|copy|call|execute|dblink|pg_read_file)\b/i.test(code.replace(/'[^']*'/g, "''"))) problems.push('contiene sentencias fuera de alcance');
  const sets = [...code.matchAll(/\bset (comedian|show|updated_at)[^\n]*/g)].map(m => m[0]);
  const wanted = kind === 'aplicar' ? 'set comedian = r.new_comedian, show = r.new_show, updated_at = now()' : 'set comedian = r.old_comedian, show = r.old_show, updated_at = r.old_updated_at::timestamptz';
  if (sets.length !== 1 || sets[0] !== wanted) problems.push('el UPDATE toca columnas distintas de comedian, show y updated_at');
  if (kind === 'aplicar' && !text.includes(guardExpr('c'))) problems.push('sin sello de concurrencia');
  const tail = text.trimEnd().split('\n').filter(l => !l.startsWith('--') || l.startsWith('rollback;')).pop() ?? '';
  if (!/^(rollback|commit);/.test(tail)) problems.push('no termina en rollback ni commit');
  if (expectedIds) {
    const found = [...new Set([...text.matchAll(/\('([0-9a-f-]{36})'/g)].map(m => m[1]))].sort();
    if (JSON.stringify(found) !== JSON.stringify([...expectedIds].sort())) problems.push('los IDs del SQL no coinciden con el plan');
  }
  if (expectedSha256 && sha256(text) !== expectedSha256) problems.push('el SQL no coincide con el hash registrado en el plan');
  return { ok: problems.length === 0, problems, commit: /\ncommit;/.test(text) };
}
