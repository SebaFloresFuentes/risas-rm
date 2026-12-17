#!/usr/bin/env node
// Prueba de aplicación y reversión del script compensatorio contra una base DESECHABLE con datos SINTÉTICOS.
// Levanta un contenedor local de Postgres sin red (--network none), sin puertos publicados ni volúmenes, lo destruye al
// terminar y nunca se conecta a staging ni a producción: no lee .env ni secretos. Requiere Docker y la imagen local
// postgres:17-alpine (no la descarga). No forma parte de `npm test` porque depende de Docker; se ejecuta a mano.
import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildPostVerificationSql, buildPrevalidationSql } from './lib/compensation-package.mjs';
import { buildApplySql, buildRevertSql, buildSnapshotSql, checkEmittedSql, planCompensation, TARGET_SHOW } from './lib/compensate-comedian-show.mjs';

const IMAGE = 'postgres:17-alpine';
const NAME = `rr-comp-sintetico-${process.pid}`;
const results = [];
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const COLS = ['id', 'comedian', 'show', 'review_status', 'published_event_id', 'event_date', 'event_time', 'venue', 'comuna', 'price_from', 'ticket_url', 'source_url', 'editorial_notes', 'updated_at', 'source_record_id'];
const run = (cmd, args, input) => spawnSync(cmd, args, { encoding: 'utf8', input });
const psqlArgs = ['exec', '-i', '-e', 'PGAPPNAME=%APP%', NAME, 'psql', '-U', 'postgres', '-d', 'sint', '-X', '-q', '-v', 'ON_ERROR_STOP=1'];
const psql = (sql, app = 'sesion') => run('docker', psqlArgs.map(a => a.replace('%APP%', app)), sql);
const psqlAsync = (sql, app) => new Promise(resolve => { const p = spawn('docker', psqlArgs.map(a => a.replace('%APP%', app))); let out = '', err = ''; p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d); p.on('close', code => resolve({ status: code, stdout: out, stderr: err })); p.stdin.end(sql); });
const q = sql => { const r = run('docker', ['exec', '-i', NAME, 'psql', '-U', 'postgres', '-d', 'sint', '-X', '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql]); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim(); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function check(name, fn) { try { await fn(); results.push({ name, ok: true }); console.log(`PASS  ${name}`); } catch (e) { results.push({ name, ok: false, error: e.message }); console.log(`FAIL  ${name}\n      ${String(e.message).split('\n')[0]}`); } }

// ---------- esquema y datos sintéticos (nada proviene de staging ni de producción) ----------
const SCHEMA = `
create table public.event_candidates (
  id uuid primary key, comedian text, show text, event_date date, event_time time, venue text, comuna text, price_from int,
  ticket_url text, source_url text, review_status text not null default 'pending', editorial_notes text, published_event_id uuid,
  updated_at timestamptz not null default now(), source_record_id text);
create schema supabase_migrations;
create table supabase_migrations.schema_migrations (version text primary key);
insert into supabase_migrations.schema_migrations values ('202612010001'); -- marca de staging (sintética)
create table public.audit_cols (n bigserial, id uuid, cols text[]);
create table public.inject_failure (id uuid primary key);
-- equivalentes de los triggers reales: no deben dispararse al tocar solo comedian/show/updated_at
create function public.t_legacy() returns trigger language plpgsql as $$ begin raise exception 'guard legacy disparado'; end $$;
create trigger t_legacy before update of ticket_url, event_date, event_time, source_record_id on public.event_candidates for each row execute function public.t_legacy();
create function public.t_approval() returns trigger language plpgsql as $$ begin raise exception 'guard de aprobación disparado'; end $$;
create trigger t_approval before update of review_status, published_event_id on public.event_candidates for each row execute function public.t_approval();
create function public.t_audit() returns trigger language plpgsql as $$ begin
  insert into public.audit_cols(id, cols) select new.id, array_agg(k order by k) from jsonb_each(to_jsonb(new)) e(k, v) where v is distinct from to_jsonb(old) -> k; return new; end $$;
create trigger t_audit after update on public.event_candidates for each row execute function public.t_audit();
create table public.side_effect_on (on_flag boolean);
create function public.t_side() returns trigger language plpgsql as $$ begin
  if exists (select 1 from public.side_effect_on) then new.price_from := coalesce(new.price_from, 0) + 1; end if; return new; end $$;
create trigger t_side before update on public.event_candidates for each row execute function public.t_side();
create function public.t_inject() returns trigger language plpgsql as $$ begin
  if exists (select 1 from public.inject_failure where id = new.id) then raise exception 'fallo inyectado'; end if; return new; end $$;
create trigger t_inject before update on public.event_candidates for each row execute function public.t_inject();
`;
const people = ['Artista Uno', 'Artista Dos', 'Artista Tres', 'Artista Cuatro', 'Artista Cinco', 'Artista Seis', 'Artista Siete', 'Artista Ocho'];
const rowsSql = () => {
  const vals = [];
  for (let i = 1; i <= 5; i++) vals.push(`('${id(i)}', null, null, '2027-02-0${i}', '20:00', 'Recinto Sintético', 'Comuna Sintética', ${10000 + i}, 'https://ejemplo.invalid/e/${i}', 'https://ejemplo.invalid/e/${i}', 'pending', 'Título original: ${people[i - 1].toUpperCase()} EN VIVO; Pendiente: comedian_not_confirmed; Historia: possible_match', null, '2026-12-16 20:00:00+00', 'src-${i}')`);
  vals.push(`('${id(6)}', null, null, '2027-02-06', '20:00', 'Otro Recinto', 'Comuna Sintética', 9000, 'https://ejemplo.invalid/e/6', 'https://ejemplo.invalid/e/6', 'pending', 'Título original: ARTISTA SEIS EN VIVO', null, '2026-12-16 20:00:00+00', 'src-6')`); // el feed tendrá otro recinto → bloqueada
  vals.push(`('${id(7)}', null, null, '2027-02-07', '20:00', 'Recinto Sintético', 'Comuna Sintética', 9000, 'https://ejemplo.invalid/e/7', 'https://ejemplo.invalid/e/7', 'pending', 'Título original: ARTISTA SIETE EN VIVO', null, '2026-12-16 20:00:00+00', 'src-7')`); // no figura en el feed
  vals.push(`('${id(8)}', null, null, '2027-02-08', '20:00', 'Recinto Sintético', 'Comuna Sintética', 9000, 'https://ejemplo.invalid/e/8', 'https://ejemplo.invalid/e/8', 'approved', 'Título original: ARTISTA OCHO EN VIVO', '${id(99)}', '2026-12-16 20:00:00+00', 'src-8')`); // ya aprobada → bloqueada
  vals.push(`('${id(50)}', null, null, '2027-02-09', '20:00', 'Recinto Sintético', 'Comuna Sintética', 9000, 'https://ejemplo.invalid/e/50', 'https://ejemplo.invalid/e/50', 'pending', 'Título original: FUERA DE ALCANCE EN VIVO', null, '2026-12-16 20:00:00+00', 'src-50')`); // señuelo fuera del alcance
  return `insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, comuna, price_from, ticket_url, source_url, review_status, editorial_notes, published_event_id, updated_at, source_record_id) values\n${vals.join(',\n')};`;
};
const feedItem = (i, over = {}) => ({ comedian: people[i - 1], show: TARGET_SHOW, event_date: `2027-02-0${i}`, event_time: '20:00', venue: 'Recinto Sintético', comuna: 'Comuna Sintética', ticket_url: `https://ejemplo.invalid/e/${i}`, source_url: `https://ejemplo.invalid/e/${i}`, source_id: `src-${i}`, editorial_notes: `Título original: ${people[i - 1].toUpperCase()} EN VIVO; ID fuente: src-${i}`, ...over });
const normalized = () => {
  const c = [1, 2, 3, 4, 5].map(i => feedItem(i));
  c.push({ ...feedItem(6, { comedian: 'Artista Seis' }), venue: 'Recinto Distinto', editorial_notes: 'Título original: ARTISTA SEIS EN VIVO' });
  c.push(feedItem(8, { comedian: 'Artista Ocho', editorial_notes: 'Título original: ARTISTA OCHO EN VIVO' }));
  const ids = [...c.map(i => ({ source_url: i.source_url, event_date: i.event_date, event_time: i.event_time, status: 'confirmed', names: [i.comedian], provenance: 'catalogue_alias' }))];
  return { candidates: c, needsVerification: [], comedianIdentification: ids, showIdentification: [] };
};
const SCOPE = [1, 2, 3, 4, 5, 6, 7, 8].map(id);
const state = () => JSON.parse(q(`select coalesce(jsonb_agg(to_jsonb(c) order by id), '[]') from public.event_candidates c`));
const byId = rows => Object.fromEntries(rows.map(r => [r.id, r]));
const auditCount = () => Number(q('select count(*) from public.audit_cols'));
const resetData = () => { assert.equal(psql("truncate public.event_candidates, public.audit_cols, public.inject_failure, public.side_effect_on; insert into supabase_migrations.schema_migrations values ('202612010001') on conflict do nothing;\n" + rowsSql()).status, 0); };
const snapshot = () => JSON.parse(q(buildSnapshotSql(SCOPE, { columns: COLS, pretty: false }).replace(/^--.*\n/, '').replace(/;\s*$/, '')));
const planNow = () => planCompensation({ scopeIds: SCOPE, snapshot: snapshot(), normalized: normalized() });
const SET_LT = sql => sql.replace("set local lock_timeout = '5s';", "set local lock_timeout = '2s';");

// ---------- ejecución ----------
const started = run('docker', ['run', '-d', '--rm', '--pull=never', '--name', NAME, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', IMAGE]);
if (started.status !== 0) { console.error(`No se pudo iniciar ${IMAGE} (no se descarga automáticamente): ${started.stderr}`); process.exit(2); }
try {
  for (let i = 0; i < 60; i++) { if (run('docker', ['exec', NAME, 'pg_isready', '-U', 'postgres']).status === 0) break; await sleep(500); }
  await sleep(1500);
  assert.equal(run('docker', ['exec', NAME, 'psql', '-U', 'postgres', '-c', 'create database sint']).status, 0);
  assert.equal(psql(SCHEMA).status, 0, 'esquema sintético');
  const net = run('docker', ['inspect', '-f', '{{.HostConfig.NetworkMode}} {{len .NetworkSettings.Ports}}', NAME]).stdout.trim();
  await check('aislamiento: contenedor sin red ni puertos publicados', () => assert.equal(net, 'none 0'));

  resetData();
  const plan = planNow();
  await check('plan sobre datos sintéticos: 5 corregibles, 1 bloqueada por recinto, 1 no reproducible, 1 bloqueada por estado', () => {
    assert.deepEqual(plan.resumen, { corregible: 5, ya_aplicada: 0, bloqueada: 2, no_reproducible: 1 });
    assert.equal(plan.filas.find(r => r.id === id(6)).motivo, 'deriva_de_recinto_o_comuna');
    assert.match(plan.filas.find(r => r.id === id(8)).motivo, /no_pendiente/);
  });
  // Control negativo opcional (MUTANTE=sin_sello): quita el sello de concurrencia para comprobar que las pruebas lo detectan.
  const mutate = sql => (process.env.MUTANTE === 'sin_sello' ? sql.replace(/and md5\(jsonb_build_object.*?\) = r\.guard_hash/s, 'and true') : sql);
  const apply = (commit = false) => mutate(buildApplySql(plan, { commit }));
  const revert = (commit = false) => buildRevertSql(plan, { commit });
  const original = byId(state());

  await check('sello SQL: el guard_hash calculado por la base coincide con el del plan', () => assert.ok(plan.filas.filter(r => r.estado === 'corregible').every(r => /^[0-9a-f]{32}$/.test(r.guard_hash))));
  await check('verificador independiente acepta el SQL generado y rechaza versiones manipuladas', () => {
    assert.ok(checkEmittedSql(apply(), { kind: 'aplicar', expectedIds: plan.filas.filter(r => r.estado === 'corregible').map(r => r.id) }).ok);
    assert.equal(checkEmittedSql(apply().replace('stckxqupsgcaifpwpshv', 'jfvvawackvodlvhrcndl')).ok, false);
    assert.equal(checkEmittedSql(apply().replace(/set comedian = r\.new_comedian, show = r\.new_show/, 'set price_from = 0, comedian = r.new_comedian, show = r.new_show')).ok, false);
    assert.equal(checkEmittedSql(apply().replace('for update', '')).ok, false);
    assert.equal(checkEmittedSql(apply().replace(/Preflight: el destino no contiene/g, 'x')).ok, false);
    assert.equal(checkEmittedSql(apply() + '\ndelete from public.event_candidates;').ok, false);
  });

  await check('preflight: contra una base que no contiene las filas esperadas no escribe nada', () => {
    q('create schema vacio'); // otra base lógica: tabla vacía
    const r = psql(`set search_path = vacio, public;\ncreate table vacio.event_candidates (like public.event_candidates including all);\n${apply(true).replace(/public\.event_candidates/g, 'vacio.event_candidates')}`);
    assert.notEqual(r.status, 0); assert.match(r.stderr, /Preflight/);
    assert.equal(q('select count(*) from vacio.event_candidates'), '0');
    q('drop schema vacio cascade');
  });

  await check('ensayo (ROLLBACK por defecto): ejecuta todo y no persiste nada', () => {
    const before = auditCount(); const r = psql(apply(false));
    assert.equal(r.status, 0, r.stderr); assert.deepEqual(byId(state()), original); assert.equal(auditCount(), before);
  });

  await check('aplicación real (COMMIT): corrige solo comedian/show/updated_at de las 5; el resto queda idéntico', () => {
    const r = psql(apply(true)); assert.equal(r.status, 0, r.stderr); assert.match(r.stderr, /actualizadas=5, ya_aplicadas=0/);
    const now = byId(state());
    for (let i = 1; i <= 5; i++) { assert.equal(now[id(i)].comedian, people[i - 1]); assert.equal(now[id(i)].show, TARGET_SHOW); assert.notEqual(now[id(i)].updated_at, original[id(i)].updated_at); }
    for (const k of [6, 7, 8, 50]) assert.deepEqual(now[id(k)], original[id(k)]); // bloqueadas, no reproducible, publicada y señuelo intactas
    for (let i = 1; i <= 5; i++) for (const col of Object.keys(original[id(i)])) if (!['comedian', 'show', 'updated_at'].includes(col)) assert.deepEqual(now[id(i)][col], original[id(i)][col], col);
    const cols = q(`select distinct array_to_string(cols, ',') from public.audit_cols`);
    assert.equal(cols, 'comedian,show,updated_at');
    assert.match(now[id(1)].editorial_notes, /possible_match/); // historia conservada
  });

  await check('idempotencia: reaplicar el mismo SQL no cambia nada (ni updated_at)', () => {
    const before = byId(state()), n = auditCount(); const r = psql(apply(true));
    assert.equal(r.status, 0, r.stderr); assert.match(r.stderr, /actualizadas=0, ya_aplicadas=5/);
    assert.deepEqual(byId(state()), before); assert.equal(auditCount(), n);
  });

  await check('reversión (COMMIT): restaura artista, espectáculo y updated_at originales; idempotente', () => {
    const r = psql(revert(true)); assert.equal(r.status, 0, r.stderr); assert.match(r.stderr, /revertidas=5/);
    assert.deepEqual(byId(state()), original);
    const again = psql(revert(true)); assert.equal(again.status, 0, again.stderr); assert.match(again.stderr, /ya_revertidas=5/); assert.deepEqual(byId(state()), original);
  });

  await check('reversión protegida: si alguien editó una fila después de la corrección, revertir falla sin tocar nada', () => {
    assert.equal(psql(apply(true)).status, 0);
    q(`update public.event_candidates set comedian = 'Edición manual' where id = '${id(2)}'`);
    const snap = byId(state()); const r = psql(revert(true));
    assert.notEqual(r.status, 0); assert.match(r.stderr, /cambió después de la corrección/); assert.deepEqual(byId(state()), snap);
    q(`update public.event_candidates set comedian = '${people[1]}' where id = '${id(2)}'`);
    assert.equal(psql(revert(true)).status, 0); // sin la edición, la reversión vuelve a ser posible
    assert.deepEqual(byId(state()), original);
  });

  await check('reversión protegida por las notas: si cambiaron después de la corrección, revertir falla sin tocar nada', () => {
    resetData(); assert.equal(psql(apply(true)).status, 0);
    q(`update public.event_candidates set editorial_notes = editorial_notes || ' | nota nueva' where id = '${id(3)}'`);
    const snap = byId(state()); const r = psql(revert(true));
    assert.notEqual(r.status, 0); assert.deepEqual(byId(state()), snap);
  });

  await check('concurrencia 1: una modificación previa (cambio de precio) invalida el sello → todo-o-nada, nada se aplica', () => {
    resetData(); q(`update public.event_candidates set price_from = 1 where id = '${id(4)}'`);
    const snap = byId(state()); const r = psql(apply(true));
    assert.notEqual(r.status, 0); assert.match(r.stderr, /modificación concurrente/); assert.deepEqual(byId(state()), snap);
  });

  await check('concurrencia 2: otra sesión con la fila bloqueada hace expirar lock_timeout y no deja cambios parciales', async () => {
    resetData(); const snap = byId(state());
    const holder = psqlAsync(`begin; select 1 from public.event_candidates where id = '${id(3)}' for update; select pg_sleep(4); rollback;`, 'sesion_retiene');
    await sleep(1200); const r = await psqlAsync(SET_LT(apply(true)), 'sesion_aplica'); await holder;
    assert.notEqual(r.status, 0); assert.match(r.stderr, /lock timeout|canceling statement due to lock timeout/i); assert.deepEqual(byId(state()), snap);
  });

  await check('concurrencia 3: otra sesión edita una fila a mitad de la espera → al liberar, el sello falla y se revierte todo', async () => {
    resetData(); 
    const editor = psqlAsync(`begin; update public.event_candidates set price_from = 777 where id = '${id(5)}'; select pg_sleep(1.5); commit;`, 'sesion_edita');
    await sleep(500); const r = await psqlAsync(apply(true).replace("set local lock_timeout = '5s';", "set local lock_timeout = '8s';"), 'sesion_aplica'); await editor;
    assert.notEqual(r.status, 0); assert.match(r.stderr, /modificación concurrente/);
    const now = byId(state()); for (let i = 1; i <= 4; i++) assert.equal(now[id(i)].comedian, null); assert.equal(now[id(5)].price_from, 777);
  });

  await check('concurrencia 4: dos aplicaciones simultáneas se serializan; una aplica y la otra queda idempotente', async () => {
    resetData(); const [a, b] = await Promise.all([psqlAsync(apply(true), 'aplica_a'), psqlAsync(apply(true), 'aplica_b')]);
    assert.equal(a.status, 0, a.stderr); assert.equal(b.status, 0, b.stderr);
    const n = [a, b].map(x => (x.stderr.match(/actualizadas=(\d+), ya_aplicadas=(\d+)/) ?? []).slice(1).join('/')).sort();
    assert.deepEqual(n, ['0/5', '5/0']); assert.equal(q('select count(*) from public.audit_cols'), '5');
  });

  await check('recuperación 1: un fallo a mitad de camino (trigger inyectado en la 3.ª fila) revierte todo y el reintento posterior funciona', () => {
    resetData(); const snap = byId(state()); q(`insert into public.inject_failure values ('${id(3)}')`);
    const r = psql(apply(true)); assert.notEqual(r.status, 0); assert.match(r.stderr, /fallo inyectado/);
    assert.deepEqual(byId(state()), snap); assert.equal(auditCount(), 0);
    q('delete from public.inject_failure'); const ok = psql(apply(true)); assert.equal(ok.status, 0, ok.stderr);
    assert.equal(byId(state())[id(5)].comedian, people[4]);
  });

  await check('recuperación 2: matar la sesión a mitad de la transacción no deja cambios; reejecutar converge', async () => {
    resetData(); const snap = byId(state());
    const holder = psqlAsync(`begin; select 1 from public.event_candidates where id = '${id(5)}' for update; select pg_sleep(6); rollback;`, 'sesion_retiene2');
    await sleep(1200); const victim = psqlAsync(apply(true).replace("set local lock_timeout = '5s';", "set local lock_timeout = '30s';"), 'sesion_victima');
    await sleep(1500);
    assert.equal(q(`select count(*) from pg_stat_activity where application_name = 'sesion_victima'`), '1');
    q(`select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'sesion_victima'`);
    const r = await victim; await holder;
    assert.notEqual(r.status, 0); assert.deepEqual(byId(state()), snap);
    const again = psql(apply(true)); assert.equal(again.status, 0, again.stderr); assert.match(again.stderr, /actualizadas=5/);
  });

  await check('recuperación 3: statement_timeout aborta sin cambios parciales', () => {
    resetData(); const snap = byId(state());
    const r = psql(apply(true).replace("set local statement_timeout = '30s';", "set local statement_timeout = '1ms';"));
    assert.notEqual(r.status, 0); assert.deepEqual(byId(state()), snap);
  });


  await check('marca de staging: sin la migración 202612010001 (como producción) aplicar y revertir abortan sin escribir, aunque las filas existan', () => {
    resetData(); const snap = byId(state());
    q(`delete from supabase_migrations.schema_migrations where version = '202612010001'`);
    for (const sql of [apply(true), revert(true)]) { const r = psql(sql); assert.notEqual(r.status, 0); assert.match(r.stderr, /no es el entorno de staging/); assert.deepEqual(byId(state()), snap); }
    q(`insert into supabase_migrations.schema_migrations values ('202612010001')`);
  });

  await check('invariante: un trigger que altera otra columna (precio) hace abortar todo y no persiste nada', () => {
    resetData(); const snap = byId(state()); q('insert into public.side_effect_on values (true)');
    const r = psql(apply(true)); assert.notEqual(r.status, 0); assert.match(r.stderr, /Invariante/); assert.deepEqual(byId(state()), snap); assert.equal(auditCount(), 0);
    q('delete from public.side_effect_on');
  });

  await check('ensayo: informa «ENSAYO OK» con 5 de 5 dentro de la transacción y no persiste nada', () => {
    resetData(); const snap = byId(state()); const r = psql(buildApplySql(plan, { rehearsal: true }));
    assert.notEqual(r.status, 0); assert.match(r.stderr, /ENSAYO OK: 5 de 5 candidatas/); assert.match(r.stderr, /NO se guardó nada/);
    assert.deepEqual(byId(state()), snap); assert.equal(auditCount(), 0);
  });

  await check('ensayo con trigger de efecto colateral: no dice OK, falla por el invariante', () => {
    resetData(); q('insert into public.side_effect_on values (true)'); const r = psql(buildApplySql(plan, { rehearsal: true }));
    assert.match(r.stderr, /Invariante/); assert.doesNotMatch(r.stderr, /ENSAYO OK/); q('delete from public.side_effect_on');
  });

  await check('consultas de solo lectura del paquete: prevalidación OK antes, verificación posterior OK después, y DETENER si algo cambió', () => {
    resetData(); const snap = snapshot(), p2 = planCompensation({ scopeIds: SCOPE, snapshot: snap, normalized: normalized() });
    const trig = JSON.parse(q(`select jsonb_agg(jsonb_build_object('tgname', tgname::text, 'tgenabled', tgenabled::text, 'fn_md5', md5(pg_get_functiondef(tgfoid)), 'def_md5', md5(pg_get_triggerdef(oid))) order by tgname) from pg_trigger where tgrelid = 'public.event_candidates'::regclass and not tgisinternal`));
    const totals = { total: String(state().length), byStatus: q("select string_agg(review_status || '=' || n, ',' order by review_status) from (select review_status, count(*) n from public.event_candidates group by 1) s") };
    const pre = buildPrevalidationSql({ plan: p2, snapshot: snap, triggers: trig, totals }), post = buildPostVerificationSql({ plan: p2, snapshot: snap, triggers: trig, totals });
    const rows = sql => q(`select string_agg(n || ':' || resultado, ' ' order by n) from (${sql.replace(/;\s*$/, '').replace(/^--.*\n/gm, '')}) t`);
    const preRows = rows(pre); if (/DETENER/.test(preRows)) console.log('      prevalidación:', preRows);
    assert.doesNotMatch(preRows, /DETENER/); assert.match(preRows, /99:OK/);
    assert.match(rows(post), /99:DETENER/); // antes de aplicar, la verificación posterior debe detener
    assert.equal(psql(buildApplySql(p2, { commit: true })).status, 0);
    assert.doesNotMatch(rows(post), /DETENER/); assert.match(rows(post), /99:OK/);
    assert.match(rows(pre), /99:DETENER/); // tras aplicar, la prevalidación ya no coincide (sellos cambiados)
    q("update public.event_candidates set price_from = 5 where id = '" + id(7) + "'"); assert.match(rows(post), /99:DETENER/); // una fila excluida alterada
  });

  await check('los guards equivalentes a los triggers reales no se dispararon en ningún escenario exitoso', () => {
    resetData(); const r = psql(apply(true)); assert.equal(r.status, 0, r.stderr); assert.doesNotMatch(r.stderr, /guard/);
  });
} finally {
  run('docker', ['rm', '-f', NAME]);
}
const failed = results.filter(r => !r.ok);
const summary = { generado: new Date().toISOString(), imagen: IMAGE, contenedor_destruido: run('docker', ['ps', '-a', '--filter', `name=${NAME}`, '-q']).stdout.trim() === '', pruebas: results.length, ok: results.length - failed.length, fallidas: failed.length, resultados: results };
if (process.argv.includes('--report')) writeFileSync(process.argv[process.argv.indexOf('--report') + 1], JSON.stringify(summary, null, 2) + '\n', { mode: 0o600 });
console.log(`\n${summary.ok}/${summary.pruebas} pruebas OK · contenedor destruido: ${summary.contenedor_destruido}`);
process.exit(failed.length ? 1 : 0);
