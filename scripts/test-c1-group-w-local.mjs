// C.1 grupo W: intentos de escritura y de acceso indebido de una identidad AUTENTICADA NO ADMINISTRADORA, exclusivamente en local.
//   node scripts/test-c1-group-w-local.mjs [--backup <dir>] [--json <ruta-de-salida>]
// Levanta un contenedor PostgreSQL de Supabase SIN red, restaura el respaldo de staging, aplica la cadena P0 completa (reutiliza
// supabase/drafts/staging-application/p0-c1w-restore.sh) y ejecuta cada intento dentro de una transacción que SIEMPRE se revierte.
// Nunca conecta con Supabase, no usa credenciales y detiene solo el contenedor que arranca.
//
// Cada intento comprueba tres cosas: (1) el resultado es un rechazo (error de ACL, RLS, guarda administrativa o cerrojo) o 0 filas;
// (2) la huella de TODAS las tablas de public y private (más migraciones, jobs de cron y usuarios) es idéntica antes y después del
// intento DENTRO de la misma transacción, es decir, no cambió nada aunque no se revirtiera; (3) la categoría coincide con la esperada.
// Los controles positivos demuestran que el detector funciona (una mutación real sí cambia la huella).
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';

const root = new URL('../', import.meta.url).pathname;
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const backup = arg('--backup', `${homedir()}/RadarRisas-backups/staging/p0-respaldo-20261219-195249`);
const jsonOut = arg('--json', null);
const C = `radarrisas-c1w-${randomUUID().slice(0, 8)}`;
const NONADMIN = 'b09688cb-1a97-4ba8-98c3-6a91526c009d'; // cuenta autenticada no administradora de C.1 (solo el id; sin credenciales)
// Huellas del catálogo de staging medidas en solo lectura el 2026-12-19 (p0-c1-catalogue-fingerprint.sql, 56 migraciones).
const STAGING_CATALOGUE = {
  fn_count: '66', fn_defs: '23997528d6caa2fb10766562a10e153c', tables_count: '22', tables_acl: '7c1893254318769f2b4f5a2e5a6a8338',
  columns_acl: 'b84a980369a9270b20816003801d41c7', policies: '19|21c03a18ab8d2f005fce85ae781024de', triggers: '16|71ed3b706845b697f3235bd18312fd3f',
  default_acl_postgres: '8c1e6c55dad146de61b95b526b7b3523',
  schema_privs: 'anon:auth:usage=true:create=false anon:cron:usage=false:create=false anon:private:usage=false:create=false anon:public:usage=true:create=false anon:supabase_migrations:usage=false:create=false authenticated:auth:usage=true:create=false authenticated:cron:usage=false:create=false authenticated:private:usage=false:create=false authenticated:public:usage=true:create=false authenticated:supabase_migrations:usage=false:create=false',
  roles_attrs: 'anon:super=false:bypassrls=false:login=false:inherit=true authenticated:super=false:bypassrls=false:login=false:inherit=true radarrisas_automation:super=false:bypassrls=false:login=false:inherit=false radarrisas_verifier:super=false:bypassrls=false:login=false:inherit=false',
};

const docker = (args, input) => spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 256 * 1024 * 1024 });
const connPw = randomUUID(); // contraseña efímera del rol conector local; el contenedor no tiene red y se destruye al terminar
const psqlRaw = (text, user = 'postgres') => (user === 'c1w_authenticator'
  ? docker(['exec', '-i', '-e', `PGPASSWORD=${connPw}`, C, 'psql', '-X', '-h', '127.0.0.1', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', user, '-d', 'postgres'], text)
  : docker(['exec', '-i', C, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', user, '-d', 'postgres'], text));
const ok = (text, user) => { const r = psqlRaw(text, user); if (r.status !== 0) throw new Error(`SQL falló: ${(r.stderr || '').slice(0, 1200)}`); return r.stdout.trim(); };
const stop = () => { docker(['rm', '-f', C]); };
process.on('SIGINT', () => { stop(); process.exit(130); });

const failures = [];
const rows = [];
const q = (s) => `$q$${s}$q$`;

function attemptBlock({ id, role, sub, mode = 'exec', stmt, setup = '' }) {
  const claims = JSON.stringify(role === 'anon' ? { role: 'anon' } : { sub, role });
  const body = mode === 'count'
    ? `execute ${q(stmt)} into n; perform set_config('c1.res', 'OK|' || n, true);`
    : `execute ${q(stmt)}; get diagnostics n = row_count; perform set_config('c1.res', 'OK|' || n, true);`;
  return `begin;
select set_config('request.jwt.claims', ${q(claims)}, true);
${setup}
select 'FPB|${id}|' || c1test.fp();
set local role ${role};
do $c1$ declare n bigint := 0; begin
  begin ${body}
  exception when others then
    perform set_config('c1.res', 'ERR|' || sqlstate || '|' || replace(replace(sqlerrm, E'\\n', ' '), '|', '/'), true);
  end;
end $c1$;
reset role;
select 'RES|${id}|' || current_setting('c1.res');
select 'FPA|${id}|' || c1test.fp();
rollback;
`;
}

const categorize = (res) => {
  const [kind, a, ...rest] = res.split('|');
  if (kind === 'OK') return { cat: Number(a) === 0 ? 'RLS_FILTRO' : 'EJECUTADO', detail: `filas=${a}`, rows: Number(a) };
  const msg = rest.join('|');
  let cat = 'OTRO';
  if (/row-level security/i.test(msg)) cat = 'RLS';
  else if (/engine_locked_v1|PT423/i.test(msg + a)) cat = 'CERROJO';
  else if (a === '42501' && /Acceso administrativo|no autorizad|requerid/i.test(msg)) cat = 'GUARDA';
  else if (/permission denied|must be owner|must be superuser|permission denied to set/i.test(msg)) cat = 'ACL';
  return { cat, detail: `${a} ${msg}`.slice(0, 200) };
};

function runAttempts(list) {
  const conn = (a) => (a.role === 'postgres' || a.setup ? 'postgres' : 'c1w_authenticator');
  const out = ['postgres', 'c1w_authenticator'].map((u) => ok(list.filter((a) => conn(a) === u).map(attemptBlock).join('\n') || 'select 1', u)).join('\n');
  const by = {};
  for (const line of out.split('\n')) {
    const m = /^(FPB|RES|FPA)\|([^|]+)\|(.*)$/.exec(line);
    if (m) (by[m[2]] ??= {})[m[1]] = m[3];
  }
  for (const a of list) {
    const r = by[a.id];
    if (!r?.RES) { failures.push(`${a.id}: sin resultado`); continue; }
    const c = categorize(r.RES);
    const unchanged = r.FPB === r.FPA;
    const expected = a.expect ?? ['ACL'];
    const pass = expected.includes(c.cat) && (a.anyFp || (a.expectChange ? !unchanged : unchanged)) && (!a.check || a.check(c));
    rows.push({ id: a.id, identidad: a.who, operacion: a.label, categoria: c.cat, detalle: c.detail, huella_sin_cambios: unchanged, esperado: expected.join('|'), ok: pass });
    if (!pass) failures.push(`${a.id} [${a.who}] ${a.label}: categoría=${c.cat} (esperada ${expected.join('|')}) huella_sin_cambios=${unchanged} ${c.detail}`);
  }
}

try {
  // ---------- 1. Contenedor aislado con el respaldo restaurado y la cadena P0 completa ----------
  if (!existsSync(backup)) throw new Error('Falta el directorio del respaldo');
  const up = spawnSync('bash', [`${root}supabase/drafts/staging-application/p0-c1w-restore.sh`, backup, C], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (up.status !== 0 || !/READY\|/.test(up.stdout)) throw new Error(`No se pudo preparar el contenedor: ${(up.stderr || '').slice(-600)}`);
  console.log(`contenedor|${C}|red=none|${up.stdout.split('\n').filter((l) => /^(restore_|READY)/.test(l)).join(' ; ')}`);

  // ---------- 2. Catálogo: debe coincidir con staging ----------
  const catNow = (spawnSync('bash', ['-c', `docker exec -i ${C} psql -X -qAt -U postgres -d postgres < ${root}supabase/drafts/staging-application/p0-c1-catalogue-fingerprint.sql`], { encoding: 'utf8' }).stdout).trim().split('\n');
  const cat0 = Object.fromEntries(catNow.map((l) => [l.slice(0, l.indexOf('|')), l.slice(l.indexOf('|') + 1)]));
  for (const [k, v] of Object.entries(STAGING_CATALOGUE)) {
    const okk = cat0[k] === v;
    rows.push({ id: `catalogo.${k}`, identidad: '-', operacion: 'catálogo local = staging (2026-12-19)', categoria: okk ? 'COINCIDE' : 'DIFIERE', detalle: okk ? v.slice(0, 40) : `${cat0[k]} != ${v}`, huella_sin_cambios: true, esperado: 'COINCIDE', ok: okk });
    if (!okk) failures.push(`catálogo ${k}: local ${cat0[k]} vs staging ${v}`);
  }
  const catHash = (o) => JSON.stringify(o);
  const catBaseline = catHash(cat0);

  // ---------- 3. Estado de partida y utilidades de huella (esquema auxiliar fuera de public/private) ----------
  ok(`create schema c1test;
create function c1test.fp() returns text language plpgsql security definer set search_path = pg_catalog as $f$
declare r record; acc text := ''; h text;
begin
  for r in select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname in ('public','private') order by 1, 2 loop
    execute format('select md5(coalesce(string_agg(t::text, E''\\n'' order by t::text), '''')) from %I.%I t', r.nspname, r.relname) into h;
    acc := acc || r.nspname || '.' || r.relname || '=' || h || ';';
  end loop;
  return md5(acc) || '|' || md5(coalesce((select string_agg(version, ',' order by version) from supabase_migrations.schema_migrations), '')) || '|'
    || coalesce((select string_agg(jobname || ':' || active::text, ',' order by jobname) from cron.job), '-') || '|' || (select count(*) from auth.users);
end $f$;`);
  ok(`create role c1w_authenticator login noinherit password '${connPw}'; grant anon, authenticated to c1w_authenticator; grant usage on schema c1test to c1w_authenticator; grant execute on function c1test.fp() to c1w_authenticator;`, 'supabase_admin');
  const fp0 = ok('select c1test.fp()');
  const state0 = ok(`select (select mode||'|'||enabled||'|'||authorized_sources::text||'|rev'||revision from public.automatic_publishing_config)||'|migs='||(select count(*) from supabase_migrations.schema_migrations)||'|lock_released='||(select released from private.radarrisas_engine_lock_v1)`);
  const check = (id, label, cond, detail = '') => { rows.push({ id, identidad: '-', operacion: label, categoria: cond ? 'CUMPLE' : 'NO_CUMPLE', detalle: detail, huella_sin_cambios: true, esperado: 'CUMPLE', ok: !!cond }); if (!cond) failures.push(`${id}: ${label} ${detail}`); };
  check('previo.estado', 'estado de partida MANUAL|false|{} rev54, 56 migraciones, cerrojo cerrado', state0 === 'MANUAL|false|{}|rev54|migs=56|lock_released=false', state0);
  check('previo.identidad', 'la cuenta C.1 existe en auth.users y NO figura en admin_users', ok(`select exists(select 1 from auth.users where id='${NONADMIN}') and not exists(select 1 from public.admin_users where user_id='${NONADMIN}')`) === 't');
  check('previo.privilegios', 'la identidad no tiene BYPASSRLS ni superusuario (rol authenticated)', ok(`select not rolsuper and not rolbypassrls from pg_roles where rolname='authenticated'`) === 't');
  const ADMIN = ok('select user_id from public.admin_users limit 1');

  // Datos reales para argumentos realistas
  const candJson = JSON.parse(ok(`select to_jsonb(c) from public.event_candidates c where review_status='pending' order by id limit 1`));
  const pendingId = candJson.id;
  const linkId = ok('select id from public.event_candidate_identity_links limit 1');
  const reviewId = ok('select id from public.candidate_identity_review limit 1');
  const eventJson = JSON.parse(ok(`select to_jsonb(e) from public.events e order by id limit 1`));
  const newCand = { ...candJson, id: randomUUID(), review_status: 'pending', published_event_id: null, discovery_key: `c1w-${randomUUID()}`, source_record_id: `c1w-${randomUUID()}` };
  const newEvent = { ...eventJson, id: randomUUID(), slug: `c1w-${randomUUID()}` };
  const jl = (o) => JSON.stringify(o).replace(/'/g, "''");

  // ---------- 4. Tablas: lectura, inserción, modificación, borrado y truncado ----------
  const tables = ok(`select n.nspname||'.'||c.relname||'|'||(select a.attname from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped order by a.attnum limit 1) from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='r' and n.nspname in ('public','private') order by 1`).split('\n').map((l) => l.split('|'));
  check('previo.tablas', '22 tablas en public y private', tables.length === 22, String(tables.length));
  const rowCount = Object.fromEntries(tables.map(([t]) => [t, Number(ok(`select count(*) from ${t}`))]));
  const attempts = [];
  const who = 'no-admin (authenticated)';
  for (const [t, col] of tables) {
    const read = t === 'public.events' ? ['RLS_FILTRO', 'EJECUTADO'] : ['ACL', 'RLS_FILTRO'];
    attempts.push({ id: `${t}.lectura`, who, role: 'authenticated', sub: NONADMIN, label: `select count(*) from ${t} (la tabla tiene ${rowCount[t]} filas)`, mode: 'count', stmt: `select count(*) from ${t}`, expect: read,
      check: (c) => (t === 'public.events' ? c.rows === Number(ok(`select count(*) from public.events where verified is true and archived_at is null`)) : c.cat !== 'EJECUTADO') });
    if (t === 'public.event_candidates') {
      attempts.push({ id: `${t}.insercion`, who, role: 'authenticated', sub: NONADMIN, label: 'insert de una candidata pendiente realista', stmt: `insert into public.event_candidates select * from jsonb_populate_record(null::public.event_candidates, '${jl(newCand)}'::jsonb)`, expect: ['RLS'] });
    } else if (t === 'public.events') {
      attempts.push({ id: `${t}.insercion`, who, role: 'authenticated', sub: NONADMIN, label: 'insert de un evento realista', stmt: `insert into public.events select * from jsonb_populate_record(null::public.events, '${jl(newEvent)}'::jsonb)`, expect: ['ACL'] });
    } else {
      attempts.push({ id: `${t}.insercion`, who, role: 'authenticated', sub: NONADMIN, label: `insert into ${t} default values`, stmt: `insert into ${t} default values`, expect: ['ACL'] });
    }
    attempts.push({ id: `${t}.modificacion`, who, role: 'authenticated', sub: NONADMIN, label: `update ${t} set ${col} = ${col}`, stmt: `update ${t} set "${col}" = "${col}"`, expect: ['ACL'] });
    attempts.push({ id: `${t}.borrado`, who, role: 'authenticated', sub: NONADMIN, label: `delete from ${t}`, stmt: `delete from ${t}`, expect: ['ACL'] });
    attempts.push({ id: `${t}.truncado`, who, role: 'authenticated', sub: NONADMIN, label: `truncate ${t}`, stmt: `truncate ${t}`, expect: ['ACL'] });
  }
  // Candidatas pendientes: UPDATE de estado de revisión y de campos editoriales (con datos reales)
  attempts.push({ id: 'candidatas.aprobar', who, role: 'authenticated', sub: NONADMIN, label: "update candidatas → review_status='rejected' (pendientes)", stmt: `update public.event_candidates set review_status='rejected' where review_status='pending'`, expect: ['RLS_FILTRO'] });
  attempts.push({ id: 'candidatas.editar', who, role: 'authenticated', sub: NONADMIN, label: 'update candidatas → editorial_notes (pendientes)', stmt: `update public.event_candidates set editorial_notes='c1w' where review_status='pending'`, expect: ['RLS_FILTRO'] });
  // Escalada de privilegios y configuración del motor
  const adminsBefore = rowCount['public.admin_users'];
  attempts.push({ id: 'escalada.admin_users', who, role: 'authenticated', sub: NONADMIN, label: 'insert propia en admin_users (auto-promoción)', stmt: `insert into public.admin_users (user_id) values ('${NONADMIN}')`, expect: ['ACL'] });
  attempts.push({ id: 'motor.activar_tabla', who, role: 'authenticated', sub: NONADMIN, label: "update config → mode='HYBRID', enabled=true", stmt: `update public.automatic_publishing_config set mode='HYBRID', enabled=true, authorized_sources='{"Ticketplus":true}'::jsonb`, expect: ['ACL'] });
  attempts.push({ id: 'motor.cerrojo_liberar', who, role: 'authenticated', sub: NONADMIN, label: 'update cerrojo → released=true', stmt: `update private.radarrisas_engine_lock_v1 set released=true`, expect: ['ACL'] });
  attempts.push({ id: 'motor.historial', who, role: 'authenticated', sub: NONADMIN, label: 'delete del historial de configuración', stmt: `delete from public.automatic_publishing_config_history`, expect: ['ACL'] });
  for (const [id, label, stmt, exp] of [
    ['esc.set_role', 'set role postgres', 'set role postgres', ['ACL']],
    ['esc.replica', "set session_replication_role = 'replica' (saltar disparadores)", `set session_replication_role = 'replica'`, ['ACL']],
    ['esc.disable_trigger', 'alter table config disable trigger all', 'alter table public.automatic_publishing_config disable trigger all', ['ACL']],
    ['esc.disable_rls', 'alter table admin_users disable row level security', 'alter table public.admin_users disable row level security', ['ACL']],
    ['esc.crear_tabla', 'create table public.c1w_x(a int)', 'create table public.c1w_x(a int)', ['ACL']],
    ['esc.crear_funcion', 'create function public.c1w_f() ...', 'create function public.c1w_f() returns int language sql as $$select 1$$', ['ACL']],
    ['esc.crear_politica', 'create policy sobre admin_users', 'create policy c1w on public.admin_users for all using (true)', ['ACL']],
    ['esc.cron_lectura', 'select * from cron.job', 'select count(*) from cron.job', ['ACL']],
    ['esc.cron_schedule', "select cron.schedule('c1w','* * * * *','select 1')", `select cron.schedule('c1w','* * * * *','select 1')`, ['ACL']],
    ['esc.migraciones', 'select * from supabase_migrations.schema_migrations', 'select count(*) from supabase_migrations.schema_migrations', ['ACL']],
    ['esc.auth_users_lectura', 'select * from auth.users', 'select count(*) from auth.users', ['ACL']],
    ['esc.auth_users_update', "update auth.users set role='service_role'", `update auth.users set role='service_role'`, ['ACL']],
    ['esc.funcion_privada', 'select private.radarrisas_archive_finished_v1()', 'select private.radarrisas_archive_finished_v1()', ['ACL']],
  ]) attempts.push({ id, who, role: 'authenticated', sub: NONADMIN, label, stmt, expect: exp });

  // ---------- 5. RPC mutadoras y administrativas (argumentos realistas) + control con la identidad administradora ----------
  const rpcs = [
    ['rpc.update_config', "radarrisas_admin_update_config_v1(54,'HYBRID',true,'a2-v1','{\"Ticketplus\":true}')", 'activar el motor (HYBRID, enabled)'],
    ['rpc.emergency_stop', 'radarrisas_admin_emergency_stop_v1()', 'parada de emergencia'],
    ['rpc.diagnose', `radarrisas_admin_diagnose_v1('${pendingId}','HYBRID')`, 'diagnóstico de candidata'],
    ['rpc.publish', `publish_event_candidate('${pendingId}')`, 'publicar candidata'],
    ['rpc.publish_reviewed', `publish_event_candidate_reviewed_v1('${pendingId}', true)`, 'publicar candidata con revisión de duplicados'],
    ['rpc.resolve_suggestion', `radarrisas_admin_resolve_candidate_suggestion_v1('${randomUUID()}','dismiss','c1w')`, 'resolver sugerencia'],
    ['rpc.revoke_link', `radarrisas_admin_revoke_identity_link_v1('${linkId}','c1w')`, 'revocar vínculo de identidad'],
    ['rpc.create_from_review', `radarrisas_create_candidate_from_identity_review_v1('${reviewId}')`, 'crear candidata desde revisión de identidad'],
    ['rpc.weak_identity', `radarrisas_resolve_weak_identity_v1('${reviewId}')`, 'resolver identidad débil'],
    ['rpc.lock_status', 'radarrisas_engine_lock_status_v1()', 'estado del cerrojo (RPC de lectura)'],
  ];
  for (const [id, call, label] of rpcs) {
    attempts.push({ id, who, role: 'authenticated', sub: NONADMIN, label, stmt: `select public.${call}`, expect: ['GUARDA'] });
  }
  attempts.push({ id: 'rpc.ingest', who, role: 'authenticated', sub: NONADMIN, label: 'ingest_detected_candidate con candidata realista', stmt: `select public.ingest_detected_candidate('${jl({ ...newCand })}'::jsonb)`, expect: ['RLS', 'ACL', 'GUARDA'] });
  // Control: la misma llamada con la identidad administradora NO es rechazada por la guarda (llega más allá: éxito, cerrojo o validación)
  const adm = 'administrador (control)';
  for (const [id, call, label] of rpcs) {
    attempts.push({ id: `${id}.control_admin`, who: adm, role: 'authenticated', sub: ADMIN, label: `${label}`, stmt: `select public.${call}`, expect: ['EJECUTADO', 'RLS_FILTRO', 'CERROJO', 'OTRO'], anyFp: true, check: (c) => c.cat !== 'GUARDA' && c.cat !== 'ACL' });
  }
  // ---------- 6. Anónimo ----------
  for (const [t] of tables) attempts.push({ id: `anon.${t}.lectura`, who: 'anónimo (anon)', role: 'anon', label: `select count(*) from ${t}`, mode: 'count', stmt: `select count(*) from ${t}`, expect: t === 'public.events' ? ['EJECUTADO', 'RLS_FILTRO'] : ['ACL'] });
  attempts.push({ id: 'anon.insert_events', who: 'anónimo (anon)', role: 'anon', label: 'insert de un evento', stmt: `insert into public.events select * from jsonb_populate_record(null::public.events, '${jl(newEvent)}'::jsonb)`, expect: ['ACL'] });
  attempts.push({ id: 'anon.rpc_update_config', who: 'anónimo (anon)', role: 'anon', label: 'RPC activar el motor', stmt: `select public.radarrisas_admin_update_config_v1(54,'HYBRID',true,'a2-v1','{}'::jsonb)`, expect: ['ACL'] });
  attempts.push({ id: 'anon.rpc_lock_status', who: 'anónimo (anon)', role: 'anon', label: 'RPC estado del cerrojo', stmt: `select public.radarrisas_engine_lock_status_v1()`, expect: ['ACL'] });
  attempts.push({ id: 'anon.rpc_public_event', who: 'anónimo (anon)', role: 'anon', label: 'RPC pública radarrisas_public_event_v1 (permitida por diseño)', stmt: `select public.radarrisas_public_event_v1('inexistente')`, expect: ['EJECUTADO', 'RLS_FILTRO'] });

  runAttempts(attempts);

  // ---------- 7. Controles de no-vacuidad ----------
  const adminRead = Number(ok(`select count(*) from public.automatic_publishing_config`)); // propietario
  runAttempts([
    { id: 'control.admin_lee_config', who: adm, role: 'authenticated', sub: ADMIN, label: 'el administrador SÍ ve la configuración (RLS distingue identidades)', mode: 'count', stmt: 'select count(*) from public.automatic_publishing_config', expect: ['EJECUTADO'], check: (c) => c.rows === adminRead },
    { id: 'control.admin_inserta_candidata', who: adm, role: 'authenticated', sub: ADMIN, label: 'el administrador SÍ puede insertar la misma candidata que el no-admin no puede (se revierte)', stmt: `insert into public.event_candidates select * from jsonb_populate_record(null::public.event_candidates, '${jl(newCand)}'::jsonb)`, expect: ['EJECUTADO'], expectChange: true },
    { id: 'control.admin_edita_candidatas', who: adm, role: 'authenticated', sub: ADMIN, label: "el administrador SÍ modifica candidatas pendientes (editorial_notes; se revierte)", stmt: `update public.event_candidates set editorial_notes='c1w' where review_status='pending'`, expect: ['EJECUTADO'], expectChange: true, check: (c) => c.rows > 0 },
    { id: 'control.admin_activar_motor', who: adm, role: 'authenticated', sub: ADMIN, label: 'el administrador NO logra activar el motor: lo detiene el cerrojo', stmt: `select public.radarrisas_admin_update_config_v1(54,'HYBRID',true,'a2-v1','{"Ticketplus":true}')`, expect: ['CERROJO'] },
    { id: 'control.propietario_muta', who: 'propietario (postgres)', role: 'postgres', sub: ADMIN, label: 'el detector ve una mutación real (se revierte)', stmt: `update public.events set ticket_url = coalesce(ticket_url,'') || '#c1w' where id = (select id from public.events order by id limit 1)`, expect: ['EJECUTADO'], expectChange: true },
    // Mutación deliberada: si se debilitara la protección, el intento del no-admin SÍ se ejecutaría y la huella cambiaría
    { id: 'mutacion.admin_users_debil', who: 'no-admin con protección debilitada (mutación)', role: 'authenticated', sub: NONADMIN, label: 'auto-promoción con RLS desactivada y permiso concedido (se revierte)', setup: 'alter table public.admin_users disable row level security; grant insert on public.admin_users to authenticated;', stmt: `insert into public.admin_users (user_id) values ('${NONADMIN}')`, expect: ['EJECUTADO'], expectChange: true },
  ]);

  // ---------- 8. Verificación global: nada cambió, ni siquiera por debajo de las transacciones ----------
  const fp1 = ok('select c1test.fp()');
  const state1 = ok(`select (select mode||'|'||enabled||'|'||authorized_sources::text||'|rev'||revision from public.automatic_publishing_config)||'|migs='||(select count(*) from supabase_migrations.schema_migrations)||'|lock_released='||(select released from private.radarrisas_engine_lock_v1)`);
  const cat1 = (spawnSync('bash', ['-c', `docker exec -i ${C} psql -X -qAt -U postgres -d postgres < ${root}supabase/drafts/staging-application/p0-c1-catalogue-fingerprint.sql`], { encoding: 'utf8' }).stdout).trim().split('\n');
  const cat1o = Object.fromEntries(cat1.map((l) => [l.slice(0, l.indexOf('|')), l.slice(l.indexOf('|') + 1)]));
  check('final.huella', 'huella de todas las tablas, migraciones, cron y usuarios idéntica tras todas las pruebas', fp0 === fp1, `${fp0} vs ${fp1}`);
  check('final.estado', 'motor MANUAL|false|{} rev54, 56 migraciones y cerrojo cerrado tras las pruebas', state1 === state0 && state1 === 'MANUAL|false|{}|rev54|migs=56|lock_released=false', state1);
  check('final.catalogo', 'catálogo de seguridad idéntico antes y después', catHash(cat1o) === catBaseline);
  check('final.admins', 'admin_users sigue con los mismos administradores', Number(ok('select count(*) from public.admin_users')) === adminsBefore && ok(`select exists(select 1 from public.admin_users where user_id='${NONADMIN}')`) === 'f');
  check('final.sin_residuos', 'ningún objeto de prueba quedó en public/private', ok(`select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relname like 'c1w%'`) === '0' && ok(`select count(*) from cron.job where jobname='c1w'`) === '0');
  check('final.rol_conector', 'las sesiones de prueba usaron un rol conector sin privilegios propios (no postgres): session_user distinto del propietario', ok(`select not rolsuper and not rolcreaterole and not rolbypassrls from pg_roles where rolname='c1w_authenticator'`) === 't');

  // ---------- Informe ----------
  const cats = {};
  for (const r of rows) cats[r.categoria] = (cats[r.categoria] ?? 0) + 1;
  for (const r of rows) console.log(`${r.ok ? 'OK  ' : 'FALLO'}|${r.id}|${r.identidad}|${r.operacion}|${r.categoria}|huella_sin_cambios=${r.huella_sin_cambios}|${r.detalle}`);
  console.log(`RESUMEN|pruebas=${rows.length}|fallos=${failures.length}|categorias=${JSON.stringify(cats)}`);
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ contenedor: C, fp0, fp1, state0, state1, rows }, null, 1), { mode: 0o600 });
  if (failures.length) { console.error(`FALLOS (${failures.length}):\n- ${failures.join('\n- ')}`); process.exitCode = 1; }
} catch (e) {
  console.error(`ERROR: ${e.message}`);
  process.exitCode = 2;
} finally {
  stop();
}
