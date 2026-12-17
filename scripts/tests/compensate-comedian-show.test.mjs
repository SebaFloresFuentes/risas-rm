import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkEmittedSql, sha256, STAGING_REF, PRODUCTION_REF, TARGET_SHOW, assertStaging, buildApplySql, buildRevertSql, buildSnapshotSql, guardExpr, planCompensation, renderReport, simulateApply, validateScope } from '../lib/compensate-comedian-show.mjs';

const ID = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const H = n => String(n).padStart(32, 'a').slice(-32);
const url = n => `https://comedypass.online/tienda/ignacio-socias-${n}-de-enero-1930-hrs-comedy-restobar`;
const row = (n, over = {}) => ({ id: ID(n), comedian: null, show: null, review_status: 'pending', published_event_id: null, event_date: '2027-01-12', event_time: '19:30:00', venue: 'Comedy Restobar', comuna: 'Providencia', price_from: 14000, ticket_url: url(n), source_url: url(n), editorial_notes: `Título original: IGNACIO SOCIAS ${n} DE ENERO; Pendiente: comedian_not_confirmed; Historia: possible_match; ticket_url_time_conflict`, updated_at: '2026-12-16T20:00:00+00:00', source_record_id: String(1000 + n), guard_hash: H(n), inmutable_hash: H(n + 500), ...over });
const item = (n, over = {}) => ({ editorial_notes: `Título original: IGNACIO SOCIAS ${n} DE ENERO; ID fuente: x`, comedian: 'Ignacio Socias', show: TARGET_SHOW, event_date: '2027-01-12', event_time: '19:30', venue: 'Comedy Restobar', comuna: 'Providencia', ticket_url: url(n), source_url: url(n), source_product_id: String(1000 + n), source_id: null, ...over });
const ident = (n, over = {}) => ({ source: 'Comedy Pass', source_url: url(n), event_date: '2027-01-12', event_time: '19:30', status: 'confirmed', names: ['Ignacio Socias'], provenance: 'catalogue_alias', ...over });
const norm = (ns, over = {}) => ({ generatedAt: 'x', candidates: ns.map(n => item(n)), needsVerification: [], comedianIdentification: ns.map(n => ident(n)), ...over });
const plan1 = (snapshot, normalized, scopeIds = snapshot.map(r => r.id)) => planCompensation({ scopeIds, snapshot, normalized });
const state = (p, n) => p.filas.find(r => r.id === ID(n));

test('positivo: artista y espectáculo vacíos con identidad, URL, fecha, hora, recinto y comuna coincidentes → corregible', () => {
  const p = plan1([row(1), row(2)], norm([1, 2]));
  assert.deepEqual(p.resumen, { corregible: 2, ya_aplicada: 0, bloqueada: 0, no_reproducible: 0 });
  assert.deepEqual(state(p, 1).despues, { comedian: 'Ignacio Socias', show: TARGET_SHOW });
  assert.deepEqual(state(p, 1).cambios, ['comedian', 'show']);
});
test('no reproducible: la candidata no figura en los datos capturados y queda intacta', () => {
  const p = plan1([row(1), row(9)], norm([1]));
  assert.equal(state(p, 9).estado, 'no_reproducible');
  assert.equal(state(p, 9).despues, undefined);
  assert.ok(!buildApplySql(p).includes(ID(9)));
});
test('bloqueos: alcance, estado, publicación, identidad, deriva, observaciones, catálogo y valores previos', () => {
  const cases = [
    ['no pendiente', row(1, { review_status: 'approved' }), norm([1]), /no_pendiente/],
    ['publicada', row(1, { published_event_id: ID(77) }), norm([1]), /ya_publicada/],
    ['sin identidad en la fila', row(1, { source_record_id: null }), norm([1]), /identidad_de_origen_no_verificable/],
    ['identidad distinta', row(1, { source_record_id: '5' }), norm([1]), /identidad_de_origen_distinta/],
    ['recinto derivó', row(1, { venue: 'Otro' }), norm([1]), /deriva_de_recinto_o_comuna/],
    ['comuna derivó', row(1, { comuna: 'Maipú' }), norm([1]), /deriva_de_recinto_o_comuna/],
    ['observaciones en origen', row(1), { ...norm([]), needsVerification: [item(1, { issues: ['venue_not_confirmed'] })], comedianIdentification: [ident(1)] }, /observaciones_pendientes_en_origen/],
    ['identificación no por catálogo', row(1), norm([1], { comedianIdentification: [ident(1, { provenance: 'title_names_en_venue', status: 'inferred' })] }), /identificacion_no_confirmada_por_catalogo/],
    ['sin identificación', row(1), norm([1], { comedianIdentification: [] }), /identificacion_no_confirmada_por_catalogo/],
    ['nombres ≠ artista del plan', row(1), norm([1], { comedianIdentification: [ident(1, { names: ['Otro'] })] }), /identificacion_no_confirmada_por_catalogo/],
    ['espectáculo distinto', row(1), norm([1], { candidates: [item(1, { show: 'Otro show' })] }), /espectaculo_no_justificado_por_la_fuente/],
    ['artista previo distinto', row(1, { comedian: 'Alguien' }), norm([1]), /valores_existentes_distintos/],
    ['espectáculo previo distinto', row(1, { show: 'Show manual' }), norm([1]), /valores_existentes_distintos/],
    ['coincidencia ambigua', row(1), norm([1], { candidates: [item(1), item(1)] }), /coincidencia_ambigua/],
  ];
  for (const [name, r, n, re] of cases) { const s = plan1([r], n).filas[0]; assert.equal(s.estado, 'bloqueada', name); assert.match(s.motivo, re, name); }
  // URL compartida con otra fecha u hora: no es la misma función
  assert.equal(plan1([row(1)], norm([1], { candidates: [item(1, { event_date: '2027-01-13' })] })).filas[0].estado, 'no_reproducible');
  assert.equal(plan1([row(1)], norm([1], { candidates: [item(1, { event_time: '20:30' })] })).filas[0].estado, 'no_reproducible');
});
test('espectáculo: título publicado por la fuente se acepta con procedencia; artista vacío con espectáculo ya coincidente corrige solo el artista', () => {
  const nz = norm([1], { candidates: [item(1, { show: 'Por La Chucha' })], showIdentification: [{ source_url: url(1), event_date: '2027-01-12', event_time: '19:30', show: 'Por La Chucha', provenance: 'title_quotes', kind: 'official' }] });
  const p = plan1([row(1)], nz);
  assert.equal(p.filas[0].estado, 'corregible'); assert.equal(p.filas[0].despues.show, 'Por La Chucha'); assert.match(p.filas[0].show_procedencia, /title_quotes\/official/);
  const partial = plan1([row(1, { show: 'Por La Chucha' })], nz).filas[0];
  assert.equal(partial.estado, 'corregible'); assert.deepEqual(partial.cambios, ['comedian']);
  assert.match(buildApplySql(plan1([row(1, { show: 'Por La Chucha' })], nz)), /c\.show = r\.new_show/);
  assert.equal(plan1([row(1, { show: 'Otro' })], nz).filas[0].motivo, 'valores_existentes_distintos');
  // sin procedencia en la identificación del espectáculo → bloqueada
  assert.equal(plan1([row(1)], norm([1], { candidates: [item(1, { show: 'Inventado' })], showIdentification: [{ source_url: url(1), event_date: '2027-01-12', event_time: '19:30', show: 'Inventado', provenance: null, kind: null }] })).filas[0].motivo, 'espectaculo_no_justificado_por_la_fuente');
});
test('misma URL en varias fuentes: la identidad la fija el ID de origen de la fila; artistas distintos para una misma función se bloquean', () => {
  const club = item(1, { source_id: 'club-1', source_product_id: null, comedian: 'El Manu' });
  const tick = item(1, { source_id: 'tick-1', source_product_id: null, comedian: 'Manu Bustos' });
  const nz = { generatedAt: 'x', candidates: [club, tick], needsVerification: [], comedianIdentification: [ident(1, { names: ['El Manu'] }), ident(1, { names: ['Manu Bustos'] })] };
  // ident() es por URL: con dos entradas idénticas en URL/fecha/hora la primera gana; se prueba solo la identidad por ID
  const a = plan1([row(1, { source_record_id: 'club-1' })], { ...nz, comedianIdentification: [ident(1, { names: ['El Manu'] })] });
  assert.equal(a.filas[0].estado, 'corregible'); assert.equal(a.filas[0].despues.comedian, 'El Manu');
  assert.equal(plan1([row(1, { source_record_id: 'otra' })], nz).filas[0].motivo, 'identidad_de_origen_distinta');
  assert.equal(plan1([row(1, { source_record_id: 'club-1' })], { ...nz, candidates: [club, { ...club }] }).filas[0].motivo, 'coincidencia_ambigua');
  // dos filas de la misma función con artistas distintos → ambas bloqueadas
  const r1 = row(1, { id: ID(1), source_record_id: 'club-1' }), r2 = row(1, { id: ID(2), source_record_id: 'tick-1', guard_hash: H(2) });
  const nz2 = { ...nz, comedianIdentification: [ident(1, { names: ['El Manu'] })] };
  const mixed = plan1([r1, r2], { ...nz2, candidates: [club, { ...tick, comedian: 'Manu Bustos' }], comedianIdentification: [ident(1, { names: ['El Manu'] }), ident(1, { names: ['Manu Bustos'] })] });
  assert.ok(mixed.filas.every(r => r.estado !== 'corregible'));
  // mismo artista en ambas fuentes → ambas corregibles
  const same = plan1([r1, r2], { generatedAt: 'x', candidates: [club, { ...tick, comedian: 'El Manu' }], needsVerification: [], comedianIdentification: [ident(1, { names: ['El Manu'] })] });
  assert.deepEqual(same.filas.map(r => r.estado), ['corregible', 'corregible']);
});
test('título de origen: si la fuente cambió el título desde que se creó la fila, no se atribuye el nombre nuevo', () => {
  const changed = norm([1], { candidates: [item(1, { editorial_notes: 'Título original: IGNACIO SOCIAS Y ANDRES POZO 1 DE ENERO' })] });
  assert.equal(plan1([row(1)], changed).filas[0].motivo, 'titulo_de_origen_cambio_desde_la_captura');
  // diferencias de espacios y mayúsculas no cuentan como cambio
  const spaced = norm([1], { candidates: [item(1, { editorial_notes: 'Título original:  ignacio  socias 1 de enero' })] });
  assert.equal(plan1([row(1)], spaced).filas[0].estado, 'corregible');
});
test('el alcance es cerrado: IDs inválidos, repetidos, sin fila o filas fuera de alcance', () => {
  assert.throws(() => validateScope([]), /inválida/);
  assert.throws(() => validateScope(['no-uuid']), /UUID/);
  assert.throws(() => validateScope([ID(1), ID(1)]), /duplicados/);
  assert.throws(() => validateScope(Array.from({ length: 101 }, (_, i) => ID(i + 1))), /inválida/);
  assert.throws(() => plan1([row(1), row(2)], norm([1, 2]), [ID(1)]), /fuera del alcance/);
  assert.equal(plan1([row(1)], norm([1]), [ID(1), ID(2)]).filas[1].motivo, 'fila_no_encontrada_en_instantanea');
  assert.throws(() => plan1([{ ...row(1), guard_hash: 'zz' }], norm([1])), /Sello/);
  const incomplete = { ...row(1) }; delete incomplete.guard_hash; assert.throws(() => plan1([incomplete], norm([1])), /Instantánea incompleta/);
  assert.throws(() => plan1([row(1), row(1)], norm([1]), [ID(1)]), /repetido/);
});
test('idempotencia: tras aplicar, replanificar no produce cambios y el SQL no actualiza filas ya aplicadas', () => {
  const snap = [row(1), row(2)], n = norm([1, 2]);
  const p = plan1(snap, n);
  const after = simulateApply(snap, p);
  const p2 = plan1(after, n);
  assert.deepEqual(p2.resumen, { corregible: 0, ya_aplicada: 2, bloqueada: 0, no_reproducible: 0 });
  assert.ok(p2.filas.every(r => r.cambios.length === 0));
  assert.throws(() => simulateApply(after, p), /CAS fallido/); // reaplicar el plan viejo falla cerrado
  const sql = buildApplySql(p2);
  assert.match(sql, /is not distinct from r\.new_comedian/); // la rama de omisión existe
  assert.match(sql, /corregibles: 0/);
});
test('protección concurrente: el SQL compara el sello de cada fila, el estado y los campos vacíos, y es todo-o-nada', () => {
  const sql = buildApplySql(plan1([row(1), row(2)], norm([1, 2])));
  assert.ok(sql.includes(guardExpr('c')));
  assert.match(sql, /for update/);
  assert.match(sql, /c\.review_status = 'pending' and c\.published_event_id is null/);
  assert.match(sql, /c\.comedian is null or btrim\(c\.comedian\) = ''/);
  assert.match(sql, /raise exception 'Estado inesperado o modificación concurrente/);
  assert.match(sql, /n <> 1/);
  assert.match(sql, /set local lock_timeout/);
  // el sello cubre notas, estado, fechas, recinto, precio, enlaces y updated_at
  for (const col of ['editorial_notes', 'review_status', 'published_event_id', 'event_date', 'event_time', 'venue', 'comuna', 'price_from', 'ticket_url', 'source_url', 'updated_at']) assert.ok(guardExpr('c').includes(`'${col}'`), col);
});
test('seguridad del SQL: solo comedian, show y updated_at; ensayo por defecto; COMMIT solo si se pide', () => {
  const p = plan1([row(1)], norm([1]));
  const dry = buildApplySql(p), real = buildApplySql(p, { commit: true });
  assert.match(dry, /\nrollback;/); assert.ok(!/\ncommit;/.test(dry));
  assert.match(real, /\ncommit;/); assert.ok(!/\nrollback;/.test(real));
  const sets = [...dry.matchAll(/set (comedian[^\n]*)/g)].map(m => m[1]);
  assert.equal(sets.length, 1); assert.match(sets[0], /^comedian = r\.new_comedian, show = r\.new_show, updated_at = now\(\)$/);
  for (const bad of ['price_from =', 'ticket_url =', 'venue =', 'comuna =', 'event_date =', 'event_time =', 'review_status =', 'published_event_id =', 'editorial_notes =', 'source_url =']) assert.ok(!new RegExp(`set[^;]*\\b${bad}`, 'i').test(dry.replace(/and .*/g, '')), bad);
  assert.ok(!/delete |insert |truncate|drop |alter |grant /i.test(dry + buildRevertSql(p)));
});
test('SQL: los literales se escapan y los valores peligrosos se rechazan', () => {
  const p = plan1([row(1)], norm([1], { candidates: [item(1, { comedian: "D'Arcy; drop table x;--" })], comedianIdentification: [ident(1, { names: ["D'Arcy; drop table x;--"] })] }));
  const sql = buildApplySql(p);
  assert.ok(sql.includes("'D''Arcy; drop table x;--'"));
  const q = plan1([row(1)], norm([1], { candidates: [item(1, { comedian: 'A\nB' })], comedianIdentification: [ident(1, { names: ['A\nB'] })] }));
  assert.equal(q.filas[0].estado, 'bloqueada');
  assert.throws(() => buildApplySql(plan1([row(1)], norm([9]))), /No hay filas corregibles/);
});
test('reversión: restaura artista, espectáculo y updated_at solo si el estado corregido y las notas no cambiaron', () => {
  const p = plan1([row(1, { comedian: null })], norm([1]));
  const sql = buildRevertSql(p);
  assert.match(sql, /set comedian = r\.old_comedian, show = r\.old_show, updated_at = r\.old_updated_at::timestamptz/);
  assert.match(sql, /c\.comedian = r\.cur_comedian and c\.show = r\.cur_show/);
  assert.match(sql, /md5\(coalesce\(c\.editorial_notes, ''\)\) = r\.notes_md5/);
  assert.ok(sql.includes("null, null, '2026-12-16T20:00:00+00:00'"));
  assert.match(sql, /\nrollback;/);
  assert.match(sql, /is not distinct from r\.old_comedian/); // idempotente
});
test('las observaciones históricas, duplicados y conflictos de horario se conservan (notas intactas)', () => {
  const snap = [row(1)];
  const after = simulateApply(snap, plan1(snap, norm([1])));
  assert.equal(after[0].editorial_notes, snap[0].editorial_notes);
  assert.match(after[0].editorial_notes, /Historia: possible_match/); assert.match(after[0].editorial_notes, /ticket_url_time_conflict/);
  for (const k of ['price_from', 'venue', 'comuna', 'ticket_url', 'source_url', 'event_date', 'event_time', 'review_status', 'published_event_id']) assert.equal(after[0][k], snap[0][k], k);
});
test('SQL de respaldo: solo lectura, con el sello y los IDs validados', () => {
  const sql = buildSnapshotSql([ID(1), ID(2)]);
  assert.match(sql, /^-- SOLO LECTURA/); assert.match(sql, /where c\.id = any \(array\['/);
  assert.ok(!/update |insert |delete /i.test(sql));
  assert.throws(() => buildSnapshotSql(["x'); drop table y;--"]), /UUID/);
});
test('staging exclusivo: producción y proyectos desconocidos se rechazan', () => {
  assert.doesNotThrow(() => assertStaging(STAGING_REF));
  assert.throws(() => assertStaging(PRODUCTION_REF), /staging/);
  assert.throws(() => assertStaging('otro'), /no reconocido/);
});
test('informe: separa corregibles, bloqueadas y no reproducibles', () => {
  const p = plan1([row(1), row(2, { review_status: 'approved' }), row(3)], norm([1, 2]));
  const rep = renderReport(p, { modo: 'DRY-RUN' });
  assert.match(rep, /corregibles 1 · ya aplicadas 0 · bloqueadas 1 · no reproducibles 1/);
  assert.match(rep, /únicamente `comedian`, `show` y `updated_at`/);
});
test('CLI: dry-run por defecto (no escribe nada), rechaza producción, exige out-dir para emitir SQL y nunca usa red ni secretos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'comp-'));
  const f = (n, v) => { writeFileSync(join(dir, n), JSON.stringify(v)); return join(dir, n); };
  const scope = f('scope.json', [ID(1)]), snap = f('snap.json', [row(1)]), nz = f('n.json', norm([1]));
  const run = (...a) => spawnSync('node', ['scripts/compensate-comedian-show-staging.mjs', ...a], { encoding: 'utf8' });
  const before = readdirSync(dir).length;
  const dry = run('--scope', scope, '--snapshot', snap, '--normalized', nz);
  assert.equal(dry.status, 0); assert.match(dry.stdout, /DRY-RUN: no se escribió SQL/); assert.equal(readdirSync(dir).length, before);
  assert.equal(run('--scope', scope, '--snapshot', snap, '--normalized', nz, '--project-ref', PRODUCTION_REF).status, 2);
  assert.equal(run('--scope', scope, '--snapshot', snap, '--normalized', nz, '--emit-sql').status, 2);
  assert.equal(run('--scope', scope, '--snapshot', snap, '--normalized', nz, '--commit-sql').status, 2);
  const out = join(dir, 'out');
  const emit = run('--scope', scope, '--snapshot', snap, '--normalized', nz, '--out-dir', out, '--emit-sql');
  assert.equal(emit.status, 0);
  assert.deepEqual(readdirSync(out).sort(), ['aplicar.sql', 'informe.md', 'plan.json', 'respaldo-instantanea.json', 'revertir.sql']);
  assert.equal(statSync(out).mode & 0o077, 0);
  assert.match(readFileSync(join(out, 'aplicar.sql'), 'utf8'), /\nrollback;/);
  const src = ['scripts/compensate-comedian-show-staging.mjs', 'scripts/lib/compensate-comedian-show.mjs'].map(p => readFileSync(p, 'utf8').split('\n').filter(l => !l.trim().startsWith('//')).join('\n')).join('\n');
  for (const forbidden of ['node:https', 'node:http', 'fetch(', 'process.env', '.env', '@supabase', 'createClient', 'service_role', 'SUPABASE']) assert.ok(!src.includes(forbidden), forbidden);
});

test('ensayo: informa dentro de la transacción y se aborta a propósito; nunca puede confirmarse', () => {
  const p = plan1([row(1), row(2)], norm([1, 2]));
  const e = buildApplySql(p, { rehearsal: true });
  assert.match(e, /raise exception 'ENSAYO OK: % de 2 candidatas/); assert.match(e, /\nrollback;/); assert.ok(!/\ncommit;/.test(e));
  assert.ok(checkEmittedSql(e, { kind: 'aplicar', expectedIds: p.filas.map(r => r.id) }).ok);
  assert.throws(() => buildApplySql(p, { rehearsal: true, commit: true }), /nunca puede confirmarse/);
  assert.equal(checkEmittedSql(e.replace('rollback;', 'commit;')).ok, false);
});
test('marca de staging e invariante de columnas ajenas están en aplicar y revertir', () => {
  const p = plan1([row(1)], norm([1]));
  for (const sql of [buildApplySql(p), buildRevertSql(p)]) {
    assert.match(sql, /schema_migrations where version = '202612010001'/); assert.match(sql, /Preflight: no es el entorno de staging/);
    assert.match(sql, /Invariante: % candidatas cambiaron columnas distintas/); assert.ok(sql.includes("(to_jsonb(c) - 'comedian' - 'show' - 'updated_at')"));
    assert.ok(sql.includes(H(501)));
  }
  assert.equal(checkEmittedSql(buildApplySql(p).replace(/version = '202612010001'/, "version = 'x'")).ok, false);
  assert.equal(checkEmittedSql(buildApplySql(p).replace('Invariante: %', 'x')).ok, false);
  assert.throws(() => plan1([{ ...row(1), inmutable_hash: undefined }], norm([1])), /Instantánea incompleta|Sello/);
});
test('verificador independiente: acepta el SQL emitido y rechaza producción, columnas extra, sentencias ajenas y SQL alterado', () => {
  const p = plan1([row(1), row(2)], norm([1, 2]));
  const ids = p.filas.map(r => r.id);
  const good = buildApplySql(p), rev = buildRevertSql(p);
  assert.deepEqual(checkEmittedSql(good, { kind: 'aplicar', expectedIds: ids }), { ok: true, problems: [], commit: false });
  assert.equal(checkEmittedSql(rev, { kind: 'revertir', expectedIds: ids }).ok, true);
  assert.equal(checkEmittedSql(buildApplySql(p, { commit: true })).commit, true);
  const bad = {
    produccion: good.replace(STAGING_REF, PRODUCTION_REF), extra_columna: good.replace('set comedian = r.new_comedian', 'set price_from = 0, comedian = r.new_comedian'),
    sin_preflight: good.replace('Preflight: el destino no contiene', 'x'), sin_bloqueo: good.replace('for update', ''), sin_sello: good.replace(guardExpr('c'), 'true'),
    sentencia_ajena: `${good}\ndelete from public.event_candidates;`, sin_transaccion: good.replace('begin;', ''), sin_cierre: good.replace(/\nrollback;.*$/s, '\n'),
    otros_ids: good.replaceAll(ID(1), ID(9)),
  };
  for (const [name, sql] of Object.entries(bad)) assert.equal(checkEmittedSql(sql, { kind: 'aplicar', expectedIds: ids }).ok, false, name);
  assert.equal(checkEmittedSql(good, { expectedSha256: 'x'.repeat(64) }).ok, false);
  assert.equal(checkEmittedSql(good, { kind: 'aplicar', expectedSha256: sha256(good) }).ok, true);
  // el destino se protege también en la base: el preflight exige exactamente las filas esperadas
  assert.match(good, /if n_found <> 2 then raise exception 'Preflight/);
  assert.match(rev, /if n_found <> 2 then raise exception 'Preflight/);
});
test('CLI --check-sql: verifica un SQL ya emitido de forma independiente del generador (exit 3 si se altera)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'chk-'));
  const f = (n, v) => { writeFileSync(join(dir, n), typeof v === 'string' ? v : JSON.stringify(v)); return join(dir, n); };
  const scope = f('scope.json', [ID(1)]), snap = f('snap.json', [row(1)]), nz = f('n.json', norm([1]));
  const run = (...a) => spawnSync('node', ['scripts/compensate-comedian-show-staging.mjs', ...a], { encoding: 'utf8' });
  const out = join(dir, 'out');
  assert.equal(run('--scope', scope, '--snapshot', snap, '--normalized', nz, '--out-dir', out, '--emit-sql').status, 0);
  const planPath = join(out, 'plan.json');
  assert.ok(JSON.parse(readFileSync(planPath, 'utf8')).sql_sha256.aplicar);
  assert.equal(run('--check-sql', join(out, 'aplicar.sql'), '--plan', planPath).status, 0);
  assert.equal(run('--check-sql', join(out, 'revertir.sql'), '--kind', 'revertir', '--plan', planPath).status, 0);
  const tampered = f('t.sql', readFileSync(join(out, 'aplicar.sql'), 'utf8').replace('rollback;', 'commit;'));
  const r = run('--check-sql', tampered, '--plan', planPath);
  assert.equal(r.status, 3); assert.match(r.stdout, /no coincide con el hash/);
  assert.equal(run('--check-sql', f('p.sql', readFileSync(join(out, 'aplicar.sql'), 'utf8').replace(STAGING_REF, PRODUCTION_REF))).status, 3);
  assert.equal(run('--check-sql', join(out, 'aplicar.sql'), '--project-ref', PRODUCTION_REF).status, 2);
});

test('paquete de ejecución: genera los 6 SQL + respaldo, SHA256SUMS exacto (shasum -c), ensayo sin COMMIT y rechaza un plan distinto de lo autorizado', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pkg-'));
  const f = (n, v) => { writeFileSync(join(dir, n), JSON.stringify(v)); return join(dir, n); };
  const scope = f('scope.json', [ID(1), ID(2)]), snap = f('snap.json', [row(1), row(2)]), nz = f('n.json', norm([1, 2]));
  const trig = f('t.json', [{ tgname: 'g1', tgenabled: 'O', fn_md5: H(1), def_md5: H(2) }]);
  const run = (...a) => spawnSync('node', ['scripts/build-compensation-package-staging.mjs', ...a], { encoding: 'utf8' });
  const base = ['--scope', scope, '--snapshot', snap, '--normalized', nz, '--triggers', trig];
  const out = join(dir, 'pkg');
  const ok = run(...base, '--expect', 'corregible=2', '--out-dir', out); assert.equal(ok.status, 0, ok.stderr);
  const names = readdirSync(out).sort();
  for (const n of ['01-prevalidacion-SOLO-LECTURA.sql', '02-respaldo-actualizado-SOLO-LECTURA.sql', '03-ensayo-ROLLBACK.sql', '04-aplicar-COMMIT.sql', '05-revertir-COMMIT.sql', '06-verificacion-posterior-SOLO-LECTURA.sql', 'SHA256SUMS.txt', 'respaldo-original-completo.json']) assert.ok(names.includes(n), n);
  assert.ok(names.includes('PROCEDENCIA.md')); assert.match(readFileSync(join(out, 'PROCEDENCIA.md'), 'utf8'), /Commit del código generador: `[0-9a-f]{40}`/);
  assert.match(JSON.parse(readFileSync(join(out, 'plan.json'), 'utf8')).meta.procedencia.commit, /^[0-9a-f]{40}$/);
  const sums = spawnSync('shasum', ['-a', '256', '-c', 'SHA256SUMS.txt'], { cwd: out, encoding: 'utf8' }); assert.equal(sums.status, 0, sums.stdout + sums.stderr);
  assert.ok(!/\ncommit;/.test(readFileSync(join(out, '03-ensayo-ROLLBACK.sql'), 'utf8'))); assert.match(readFileSync(join(out, '04-aplicar-COMMIT.sql'), 'utf8'), /\ncommit;/);
  for (const n of ['01-prevalidacion-SOLO-LECTURA.sql', '06-verificacion-posterior-SOLO-LECTURA.sql']) assert.doesNotMatch(readFileSync(join(out, n), 'utf8').split('\n').filter(l => !l.startsWith('--')).join('\n'), /\b(insert|update|delete|truncate|drop|alter|create|commit)\b/i);
  const bad = run(...base, '--expect', 'corregible=3', '--out-dir', join(dir, 'pkg2')); assert.equal(bad.status, 2); assert.match(bad.stderr, /difiere de lo autorizado/);
  assert.equal(run(...base, '--expect', 'corregible=2', '--out-dir', out).status, 2); // no sobrescribe una carpeta con contenido
  assert.equal(run(...base, '--expect', 'corregible=2', '--project-ref', PRODUCTION_REF, '--out-dir', join(dir, 'pkg3')).status, 2);
});
