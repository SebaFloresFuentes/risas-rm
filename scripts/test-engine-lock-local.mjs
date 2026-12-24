// Cerrojo del motor (202612200001): pruebas con PostgreSQL REAL de Supabase en un contenedor SIN red.
//   node scripts/test-engine-lock-local.mjs                # cadena de producción reconstruida + datos sintéticos
//   node scripts/test-engine-lock-local.mjs --real <dump>  # copia restaurada de producción (pg_dump -Fc)
// Nunca conecta con Supabase ni escribe fuera del contenedor.
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const IMAGE = 'public.ecr.aws/supabase/postgres:17.12.0.000';
const name = `radarrisas-lock-test-${randomUUID().slice(0, 8)}`;
const realDump = process.argv.includes('--real') ? process.argv[process.argv.indexOf('--real') + 1] : null;
const f = (p) => readFileSync(new URL(p, root), 'utf8');
const MIG = f('supabase/migrations/202612200001_engine_lock_v1.sql');
const ROLLBACK = f('supabase/rollback/202612200001_engine_lock_v1_rollback.sql');
const UNLOCK = f('supabase/drafts/engine-unlock-v1_1.template.sql');
const ADMIN = '00000000-0000-4000-8000-0000000000a1', PLAIN = '00000000-0000-4000-8000-0000000000b2';
const AUTO = '00000000-0000-4000-8000-0000000000c3', VERIF = '00000000-0000-4000-8000-0000000000d4';
const results = [];
const check = (label, cond, detail = '') => { if (!cond) throw new Error(`FALLÓ: ${label} ${detail}`); results.push(label); };
const docker = (args, input) => spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
const psql = (user, text) => docker(['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', user, '-d', 'postgres'], text);
const ok = (text, user = 'postgres') => { const r = psql(user, text); if (r.status !== 0) throw new Error(`SQL falló: ${(r.stderr || '').slice(0, 1500)}`); return r.stdout.trim(); };
const claims = (sub, role) => `select set_config('request.jwt.claims', '${JSON.stringify({ sub, role })}', true)`;
// Ejecuta como un rol de aplicación con claims; devuelve {ok, out, err}.
const as = (role, sub, claimRole, body) => { const r = psql('postgres', `begin; set local role ${role}; ${claims(sub, claimRole)} \\g /dev/null\n${body};\nrollback;`); return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr }; };
const asAdmin = (body) => as('authenticated', ADMIN, 'authenticated', body);
const denied = (label, r, re = /permission denied|PT423|engine_locked_v1|42501|no autorizado|row-level security/i) => check(label, !r.ok && re.test(r.err), r.err.slice(0, 300));
const cfg = () => ok(`select mode||'|'||enabled||'|'||authorized_sources::text||'|rev'||revision from public.automatic_publishing_config`);
const histFp = () => ok(`select count(*)||'|'||md5(coalesce(string_agg(t::text, E'\\n' order by revision),'')) from public.automatic_publishing_config_history t`);
const DEFS = `select md5(coalesce(string_agg(p.oid::regprocedure::text||pg_get_functiondef(p.oid)||coalesce(p.proacl::text,'')||p.prosecdef::text||pg_get_userbyid(p.proowner), E'\\n' order by p.oid::regprocedure::text),'')) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f' and p.proname not like 'radarrisas_engine_lock%'`;
const EDIT = `select md5(coalesce((select string_agg(t::text, E'\\n' order by id) from public.events t),'')||coalesce((select string_agg(t::text, E'\\n' order by id) from public.event_candidates t),''))`;
const unlockSql = (ref) => UNLOCK.replace('<REFERENCIA v1_1-unlock-AAAAMMDD-N>', ref);
const stop = () => docker(['rm', '-f', name]);

try {
  docker(['run', '-d', '--name', name, '--network', 'none', '-e', 'POSTGRES_PASSWORD=probe', IMAGE]);
  for (let i = 0; i < 90; i++) { if (psql('postgres', 'select 1').status === 0) break; spawnSync('sleep', ['2']); }
  spawnSync('sleep', ['6']);
  ok(`do $$ begin if not exists (select 1 from pg_roles where rolname='radarrisas_automation') then create role radarrisas_automation nologin; end if; end $$;
      grant radarrisas_automation to postgres with admin option; create schema if not exists supabase_migrations;
      create or replace function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
      create or replace function auth.uid() returns uuid language sql stable as $f$ select nullif(auth.jwt()->>'sub','')::uuid $f$;
      grant usage on schema auth to postgres; create extension if not exists pg_cron;`, 'supabase_admin');
  if (realDump) {
    check('el volcado existe', existsSync(realDump));
    spawnSync('docker', ['cp', realDump, `${name}:/tmp/p.dump`]);
    docker(['exec', name, 'pg_restore', '-U', 'postgres', '-d', 'postgres', '--no-owner', '--role=postgres', '/tmp/p.dump']);
    check('copia restaurada: 29 eventos', ok('select count(*) from public.events') === '29');
  } else {
    ok(f('supabase/baseline/202611240000_production_public_schema.sql'));
    for (const m of ['202611250001_add_event_commercial_availability', '202611250002_add_automation_rpcs', '202611250003_harden_automation_privileges', '202611250004_add_automation_auth_hook', '202611250005_fix_legacy_archive_rpc']) ok(f(`supabase/migrations/${m}.sql`));
    ok(`insert into public.events (comedian, show, event_date, event_time, venue, comuna, slug, verified, ticket_url) select 'E'||g,'S'||g,date '2027-02-01'+g,'20:00','V','Providencia','e-'||g,true,'https://t.test/'||g from generate_series(1,5) g;`);
  }
  ok(f('supabase/consolidated/202612080001_production_consolidation.sql'));
  ok(`insert into auth.users(id,email) values ('${ADMIN}','a@e.test'),('${PLAIN}','b@e.test'),('${AUTO}','c@e.test'),('${VERIF}','d@e.test');
      insert into public.admin_users(user_id) values ('${ADMIN}');
      insert into private.radarrisas_automation_principals(user_id,label) values ('${AUTO}','test-auto');
      insert into private.radarrisas_verifier_principals(user_id,label) values ('${VERIF}','test-verif');`);
  check('estado previo: MANUAL|false|{} rev1', cfg() === 'MANUAL|false|{}|rev1', cfg());
  const defsBefore = ok(DEFS), editBefore = ok(EDIT), histBefore = histFp();
  const tableCount = ok(`select count(*) from pg_class where relnamespace in ('public'::regnamespace,'private'::regnamespace) and relkind='r'`);

  // ---- Antes del cerrojo: el administrador SÍ puede activar (justifica la migración) ----
  const pre = asAdmin(`select public.radarrisas_admin_update_config_v1(1,'HYBRID',true,'a2-v1','{"Ticketplus":true}'::jsonb)`);
  check('sin cerrojo un administrador podría activar el motor (riesgo real)', pre.ok);
  ok(`update public.automatic_publishing_config set mode='MANUAL',enabled=false,authorized_sources='{}'::jsonb,revision=1 where singleton; delete from public.automatic_publishing_config_history where revision>1;`);
  // (la prueba anterior se revirtió en rollback; se restablece defensivamente)
  check('estado restablecido', cfg() === 'MANUAL|false|{}|rev1', cfg());

  // ---- Instalación ----
  ok(MIG);
  check('cerrojo instalado y cerrado', ok(`select released from private.radarrisas_engine_lock_v1`) === 'f');
  check('configuración e historial intactos tras instalar', cfg() === 'MANUAL|false|{}|rev1' && histFp() === histBefore);
  check('ningún objeto previo cambia (funciones, ACL, propietarios)', ok(DEFS) === defsBefore);
  check('datos editoriales intactos (eventos y candidatas)', ok(EDIT) === editBefore);
  check('solo se añadió 1 tabla', Number(ok(`select count(*) from pg_class where relnamespace in ('public'::regnamespace,'private'::regnamespace) and relkind='r'`)) === Number(tableCount) + 1);
  check('instalar no archiva ni publica', ok(`select count(*) from public.events`) === (realDump ? '29' : '5'));

  // ---- Intentos de activación por administradores (RPC, todas las variantes) ----
  for (const [label, args] of [['modo', `'HYBRID',false,'a2-v1','{}'`], ['modo EXTENDED', `'EXTENDED',false,'a2-v1','{}'`], ['interruptor', `'MANUAL',true,'a2-v1','{}'`], ['fuente', `'MANUAL',false,'a2-v1','{"Ticketplus":true}'`], ['todo', `'HYBRID',true,'a2-v1','{"Ticketplus":true,"Comedy Pass":true}'`]]) {
    denied(`admin RPC administrativa no activa (${label})`, asAdmin(`select public.radarrisas_admin_update_config_v1(1,${args}::jsonb)`), /PT423|engine_locked_v1/);
  }
  denied('admin no activa por RPC de bajo nivel', asAdmin(`select public.radarrisas_set_automatic_publishing_config_v1('HYBRID',true,'a2-v1','{"Ticketplus":true}'::jsonb)`), /engine_locked_v1|PT423/);
  denied('usuario sin permisos no usa la RPC de bajo nivel (guardia de administrador)', as('authenticated', PLAIN, 'authenticated', `select public.radarrisas_set_automatic_publishing_config_v1('HYBRID',true,'a2-v1','{"Ticketplus":true}'::jsonb)`), /Acceso administrativo|42501/);
  check('configuración e historial sin cambios tras los intentos', cfg() === 'MANUAL|false|{}|rev1' && histFp() === histBefore);

  // ---- Roles de aplicación: ninguna vía de escritura directa ----
  const writes = ['update public.automatic_publishing_config set enabled=true', `insert into public.automatic_publishing_config(singleton,mode,enabled,policy_version) values (false,'HYBRID',true,'a2-v1')`, 'delete from public.automatic_publishing_config', 'truncate public.automatic_publishing_config', 'truncate public.automatic_publishing_config_history', `update public.automatic_publishing_config_history set enabled=true`, `update private.radarrisas_engine_lock_v1 set released=true`, `delete from private.radarrisas_engine_lock_v1`];
  for (const [role, sub, cr] of [['anon', null, 'anon'], ['authenticated', ADMIN, 'authenticated'], ['authenticated', PLAIN, 'authenticated'], ['service_role', null, 'service_role'], ['radarrisas_automation', AUTO, 'radarrisas_automation'], ['radarrisas_verifier', VERIF, 'radarrisas_verifier']]) {
    const who = `${role}${sub === ADMIN ? '(admin)' : sub === PLAIN ? '(sin permisos)' : ''}`;
    for (const w of writes) denied(`${who} no puede: ${w.slice(0, 55)}`, as(role, sub, cr, w));
  }
  const priv = ok(`select count(*) from (select r, c from unnest(array['anon','authenticated','service_role','radarrisas_automation','radarrisas_verifier']) r, (values ('public.automatic_publishing_config'),('public.automatic_publishing_config_history'),('private.radarrisas_engine_lock_v1')) t(c)
      where has_table_privilege(r,c,'insert') or has_table_privilege(r,c,'update') or has_table_privilege(r,c,'delete') or has_table_privilege(r,c,'truncate') or has_table_privilege(r,c,'references') or has_table_privilege(r,c,'trigger')) q`);
  check('auditoría: ningún rol de aplicación tiene INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER sobre config, historial ni cerrojo', priv === '0', priv);
  check('auditoría: propietario postgres y RLS activa en el cerrojo sin políticas', ok(`select pg_get_userbyid(relowner)||'|'||relrowsecurity||'|'||(select count(*) from pg_policies where tablename='radarrisas_engine_lock_v1') from pg_class where oid='private.radarrisas_engine_lock_v1'::regclass`) === 'postgres|true|0');
  check('auditoría: el cerrojo no es legible por roles de aplicación', ok(`select count(*) from unnest(array['anon','authenticated','service_role','radarrisas_automation','radarrisas_verifier']) r where has_table_privilege(r,'private.radarrisas_engine_lock_v1','select') or has_schema_privilege(r,'private','usage')`) === '0');
  check('auditoría SECURITY DEFINER: solo 1 función nueva (estado), search_path vacío, propietario postgres; el disparador es INVOKER', ok(`select string_agg(proname||':'||prosecdef||':'||pg_get_userbyid(proowner)||':'||coalesce(proconfig::text,''), ',' order by proname) from pg_proc where proname in ('radarrisas_engine_lock_status_v1','radarrisas_engine_lock_guard_v1')`) === 'radarrisas_engine_lock_guard_v1:false:postgres:{"search_path=\\"\\""},radarrisas_engine_lock_status_v1:true:postgres:{"search_path=\\"\\""}');
  check('auditoría: escritores de la configuración entre funciones DEFINER/EXECUTE de roles de aplicación', ok(`select string_agg(distinct p.proname, ',' order by p.proname) from pg_proc p where p.prosrc ~* '(update|insert into|delete from|truncate)\\s+(table\\s+)?public\\.automatic_publishing_config(\\s|;|$)' and p.pronamespace in ('public'::regnamespace,'private'::regnamespace)`) === 'radarrisas_set_automatic_publishing_config_v1');
  check('auditoría: la RPC de bajo nivel solo es ejecutable por authenticated (con guardia interna de administrador)', ok(`select count(*) from unnest(array['anon','authenticated','service_role','radarrisas_automation','radarrisas_verifier']) r where has_function_privilege(r,'public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb)','execute')`) === '1');
  // (authenticated conserva EXECUTE por diseño de la consolidada; la guardia interna exige admin y el cerrojo impide activar)

  // ---- Propietario y superusuario (límite honesto) ----
  denied('propietario: UPDATE a HYBRID rechazado por el disparador', { ...psql('postgres', `update public.automatic_publishing_config set mode='HYBRID' where singleton`), ok: false, err: psql('postgres', `update public.automatic_publishing_config set mode='HYBRID' where singleton`).stderr }, /PT423|engine_locked_v1/);
  for (const sql of ['delete from public.automatic_publishing_config', 'truncate public.automatic_publishing_config', 'truncate public.automatic_publishing_config_history', 'delete from private.radarrisas_engine_lock_v1', `update public.automatic_publishing_config set enabled=true`, `update public.automatic_publishing_config set authorized_sources='{"Ticketplus":true}'::jsonb`]) {
    const r = psql('postgres', sql); check(`propietario rechazado: ${sql.slice(0, 60)}`, r.status !== 0 && /PT423|engine_locked_v1/.test(r.stderr), r.stderr.slice(0, 200));
  }
  const rep = psql('supabase_admin', `set session_replication_role = replica; update public.automatic_publishing_config set mode='HYBRID' where singleton`);
  check('superusuario con session_replication_role=replica sigue bloqueado (ENABLE ALWAYS)', rep.status !== 0 && /PT423|engine_locked_v1/.test(rep.stderr), rep.stderr.slice(0, 200));
  const dis = psql('supabase_admin', `begin; alter table public.automatic_publishing_config disable trigger radarrisas_engine_lock_config_row_v1; update public.automatic_publishing_config set mode='HYBRID' where singleton; rollback`);
  check('LÍMITE DOCUMENTADO: el superusuario/propietario puede desactivar el disparador (no es protección absoluta)', dis.status === 0);
  check('...y el estado lo detecta (triggers<6, ok=false)', JSON.parse(ok(`begin; alter table public.automatic_publishing_config disable trigger radarrisas_engine_lock_config_row_v1; ${claims(ADMIN, 'authenticated')} \\g /dev/null\nset local role authenticated; select public.radarrisas_engine_lock_status_v1(); rollback`).split('\n').find((l) => l.startsWith('{'))).ok === false);

  // ---- Estado y comprobación ----
  const status = JSON.parse(asAdmin('select public.radarrisas_engine_lock_status_v1()').out.split('\n').find((l) => l.startsWith('{')));
  check('estado: ok, cerrado, 1 fila, 6 disparadores', status.ok === true && status.locked === true && status.released === false && status.config_rows === 1 && status.triggers === 6, JSON.stringify(status));
  for (const [role, sub, cr, label] of [['radarrisas_automation', AUTO, 'radarrisas_automation', 'automatización'], ['radarrisas_verifier', VERIF, 'radarrisas_verifier', 'verificador']]) {
    const r = as(role, sub, cr, 'select public.radarrisas_engine_lock_status_v1()->>\'ok\''); check(`estado consultable por ${label} (solo lectura)`, r.ok && r.out.split('\n').pop() === 'true', r.err);
  }
  denied('usuario sin permisos no consulta el estado', as('authenticated', PLAIN, 'authenticated', 'select public.radarrisas_engine_lock_status_v1()'));
  denied('anon no consulta el estado', as('anon', null, 'anon', 'select public.radarrisas_engine_lock_status_v1()'));
  denied('service_role no consulta el estado', as('service_role', null, 'service_role', 'select public.radarrisas_engine_lock_status_v1()'));
  denied('principal con rol de automatización pero sin registro no consulta', as('radarrisas_automation', PLAIN, 'radarrisas_automation', 'select public.radarrisas_engine_lock_status_v1()'));

  // ---- La función de estado detecta la ausencia o desactivación de CADA protección ----
  const statusIn = (prefix) => { const r = psql('supabase_admin', `begin; ${prefix}; set local role authenticated; ${claims(ADMIN, 'authenticated')} \\g /dev/null\nselect public.radarrisas_engine_lock_status_v1(); rollback`); const line = r.stdout.split('\n').find((l) => l.startsWith('{')); return line ? JSON.parse(line) : { ok: null, err: r.stderr }; };
  for (const [tbl, trg] of [['public.automatic_publishing_config', 'radarrisas_engine_lock_config_row_v1'], ['public.automatic_publishing_config', 'radarrisas_engine_lock_config_trunc_v1'], ['public.automatic_publishing_config_history', 'radarrisas_engine_lock_history_row_v1'], ['public.automatic_publishing_config_history', 'radarrisas_engine_lock_history_trunc_v1'], ['private.radarrisas_engine_lock_v1', 'radarrisas_engine_lock_self_row_v1'], ['private.radarrisas_engine_lock_v1', 'radarrisas_engine_lock_self_trunc_v1']]) {
    const s = statusIn(`alter table ${tbl} disable trigger ${trg}`); check(`estado detecta disparador desactivado: ${trg}`, s.ok === false && s.triggers === 5 && s.reasons.includes('lock_triggers_missing_or_disabled'), JSON.stringify(s));
    const o = statusIn(`alter table ${tbl} enable replica trigger ${trg}`); check(`estado detecta disparador degradado a réplica: ${trg}`, o.ok === false && o.triggers === 5, JSON.stringify(o));
  }
  const dropped = statusIn('drop trigger radarrisas_engine_lock_config_row_v1 on public.automatic_publishing_config'); check('estado detecta disparador eliminado', dropped.ok === false && dropped.triggers === 5);
  const noRec = statusIn('alter table private.radarrisas_engine_lock_v1 disable trigger radarrisas_engine_lock_self_row_v1; delete from private.radarrisas_engine_lock_v1'); check('estado detecta registro del cerrojo ausente', noRec.ok === false && noRec.locked === false && noRec.reasons.includes('lock_record_missing'), JSON.stringify(noRec));
  const noCfgS = statusIn('alter table public.automatic_publishing_config disable trigger radarrisas_engine_lock_config_row_v1; delete from public.automatic_publishing_config'); check('estado detecta configuración ausente', noCfgS.ok === false && noCfgS.config_rows === 0 && noCfgS.reasons.includes('config_rows_not_one'), JSON.stringify(noCfgS));
  const dup = statusIn(`alter table public.automatic_publishing_config disable trigger radarrisas_engine_lock_config_row_v1; update public.automatic_publishing_config set mode='HYBRID'`); check('estado detecta configuración alterada', dup.ok === false && dup.reasons.includes('config_not_manual_false_empty'), JSON.stringify(dup));

  // ---- Configuración ausente / cerrojo ausente: fallo cerrado ----
  const noCfg = psql('supabase_admin', `begin; alter table public.automatic_publishing_config disable trigger radarrisas_engine_lock_config_row_v1; delete from public.automatic_publishing_config; set local role authenticated; ${claims(ADMIN, 'authenticated')} \\g /dev/null\nselect public.radarrisas_engine_lock_status_v1(); savepoint s; select public.radarrisas_admin_emergency_stop_v1(); rollback`);
  check('config ausente: el estado informa ok=false y la parada/actualización fallan cerrado (55000)', /"ok": false/.test(noCfg.stdout) && /config_rows_not_one/.test(noCfg.stdout) && /Configuración ausente/.test(noCfg.stderr), noCfg.stdout.slice(0, 200) + noCfg.stderr.slice(0, 200));
  const noLock = psql('supabase_admin', `begin; alter table private.radarrisas_engine_lock_v1 disable trigger radarrisas_engine_lock_self_row_v1; delete from private.radarrisas_engine_lock_v1; select public.radarrisas_admin_emergency_stop_v1()`.replace('select public.radarrisas_admin_emergency_stop_v1()', `set local role authenticated; ${claims(ADMIN, 'authenticated')} \\g /dev/null\nselect public.radarrisas_admin_emergency_stop_v1()`) + '; rollback');
  check('cerrojo ausente: incluso la configuración segura se rechaza (fallo cerrado)', noLock.status !== 0 && /falta el registro del cerrojo/.test(noLock.stderr), noLock.stderr.slice(0, 200));
  check('tras las pruebas destructivas revertidas todo sigue íntegro', cfg() === 'MANUAL|false|{}|rev1' && ok('select count(*) from private.radarrisas_engine_lock_v1') === '1');

  // ---- Parada de emergencia con el cerrojo cerrado ----
  ok(`begin; alter table public.automatic_publishing_config disable trigger radarrisas_engine_lock_config_row_v1;
      update public.automatic_publishing_config set mode='HYBRID', enabled=true, authorized_sources='{"Ticketplus":true}'::jsonb, revision=2 where singleton;
      alter table public.automatic_publishing_config enable always trigger radarrisas_engine_lock_config_row_v1; commit;`, 'supabase_admin');
  check('estado heredado simulado (activo) detectado por el estado', JSON.parse(asAdmin('select public.radarrisas_engine_lock_status_v1()').out.split('\n').find((l) => l.startsWith('{'))).ok === false);
  const stopR = asAdmin('select public.radarrisas_admin_emergency_stop_v1()');
  const stopCommit = psql('postgres', `begin; set local role authenticated; ${claims(ADMIN, 'authenticated')} \\g /dev/null\nselect public.radarrisas_admin_emergency_stop_v1(); commit;`);
  check('la parada de emergencia funciona con el cerrojo cerrado', stopR.ok && stopCommit.status === 0 && cfg() === 'MANUAL|false|{}|rev3', cfg() + stopCommit.stderr);
  check('la parada deja historial coherente (solo MANUAL desde la revisión 3)', ok(`select count(*) from public.automatic_publishing_config_history where revision=3 and mode='MANUAL' and not enabled`) === '1');
  const hist3 = histFp();

  // ---- Compatibilidad: aprobación editorial manual, ingesta, archivado ----
  const cid = ok(`insert into public.event_candidates (comedian, show, event_date, event_time, venue, venue_address, comuna, ticket_provider, ticket_url, source_url, review_status, editorial_notes)
    values ('Rodrigo Salinas','Humor en Vivo','2027-03-10','20:00','Sala Test','Calle 1','Providencia','Ticketplus','https://t.test/cerrojo-1','https://s.test/cerrojo-1','pending','nota') returning id`).split('\n')[0];
  const appr = psql('postgres', `begin; set local role authenticated; ${claims(ADMIN, 'authenticated')} \\g /dev/null\nselect public.publish_event_candidate_reviewed_v1('${cid}'::uuid, true); commit;`);
  check('la aprobación editorial manual sigue funcionando con el cerrojo cerrado', appr.status === 0 && ok(`select count(*) from public.events where comedian='Rodrigo Salinas'`) === '1', appr.stderr.slice(0, 300));
  check('la aprobación no altera la configuración', cfg() === 'MANUAL|false|{}|rev3');
  const ing = psql('postgres', `begin; set local role radarrisas_automation; ${claims(AUTO, 'radarrisas_automation')} \\g /dev/null\nselect public.radarrisas_ingest_candidate_v1('{"idempotency_key":"lock-test-1","comedian":"Pedro Ruminot","show":"Gira Nacional","event_date":"2027-04-01","event_time":"20:30","venue":"Sala","venue_address":"Dir","comuna":"Santiago","price_from":10000,"ticket_provider":"Ticketplus","ticket_url":"https://t.test/auto-lock","source_url":"https://s.test/auto-lock","editorial_notes":"x"}'::jsonb); commit;`);
  check('la ingesta de la automatización autorizada sigue funcionando', ing.status === 0 && ok(`select count(*) from public.event_candidates where comedian='Pedro Ruminot' and review_status='pending'`) === '1', ing.stderr.slice(0, 300));
  const arch = psql('postgres', `begin; set local role radarrisas_automation; ${claims(AUTO, 'radarrisas_automation')} \\g /dev/null\nselect public.radarrisas_archive_finished_performances_v2(); rollback`);
  check('el archivado de la automatización sigue funcionando', arch.status === 0, arch.stderr.slice(0, 300));
  check('ninguna automatización puede activar el motor', ['radarrisas_automation', 'radarrisas_verifier'].every((r) => !as(r, r === 'radarrisas_automation' ? AUTO : VERIF, r, `select public.radarrisas_admin_update_config_v1(3,'HYBRID',true,'a2-v1','{}'::jsonb)`).ok));
  check('cero publicaciones automáticas: decisiones=0 y eventos publicados solo por la aprobación manual', ok('select count(*) from public.automatic_publishing_decisions') === '0');

  // ---- Concurrencia: intentos de activación simultáneos + parada + aprobación ----
  const attempt = (n) => new Promise((resolve) => {
    const p = spawn('docker', ['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres', '-d', 'postgres'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let err = ''; p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => resolve({ code, err }));
    const body = n % 3 === 0 ? `select public.radarrisas_admin_emergency_stop_v1()` : `select public.radarrisas_admin_update_config_v1((select revision from public.automatic_publishing_config),'${n % 2 ? 'HYBRID' : 'EXTENDED'}',true,'a2-v1','{"Ticketplus":true}'::jsonb)`;
    p.stdin.end(`begin; set local role authenticated; ${claims(ADMIN, 'authenticated')} \\g /dev/null\n${body}; commit;`);
  });
  const conc = await Promise.all(Array.from({ length: 24 }, (_, i) => attempt(i)));
  check('concurrencia (24 sesiones): ninguna activación prospera', conc.filter((r, i) => i % 3 !== 0).every((r) => r.code !== 0 && /PT423|engine_locked_v1|La configuración cambió/.test(r.err)), JSON.stringify(conc.filter((r, i) => i % 3 !== 0 && r.code === 0)).slice(0, 200));
  check('concurrencia: la configuración queda MANUAL|false|{}', /^MANUAL\|false\|\{\}\|rev\d+$/.test(cfg()), cfg());
  check('concurrencia: historial solo con MANUAL|false|{} desde la revisión 3', ok(`select count(*) from public.automatic_publishing_config_history where revision>=3 and (mode<>'MANUAL' or enabled or authorized_sources<>'{}'::jsonb)`) === '0');
  void hist3;

  // ---- Idempotencia y reversión ----
  const again = psql('postgres', MIG); check('segunda aplicación rechazada', again.status !== 0 && /ya está instalado/.test(again.stderr));
  const preRoll = { cfg: cfg(), hist: histFp(), defs: ok(DEFS), edit: ok(EDIT) };
  ok(ROLLBACK);
  check('reversión: el cerrojo, los disparadores y la función de estado desaparecen', ok(`select (to_regclass('private.radarrisas_engine_lock_v1') is null)::text||'|'||(select count(*) from pg_trigger where tgname like 'radarrisas_engine_lock%')||'|'||(to_regprocedure('public.radarrisas_engine_lock_status_v1()') is null)::text||'|'||(to_regprocedure('private.radarrisas_engine_lock_guard_v1()') is null)::text`) === 'true|0|true|true');
  check('reversión: configuración, historial, funciones y datos intactos', cfg() === preRoll.cfg && histFp() === preRoll.hist && ok(DEFS) === preRoll.defs && ok(EDIT) === preRoll.edit);
  ok(ROLLBACK); results.push('reversión repetida sin error (idempotente)');
  ok(MIG); check('reaplicar tras revertir funciona', ok(`select released from private.radarrisas_engine_lock_v1`) === 'f');

  // ---- Desbloqueo versionado simulado para v1.1 ----
  const bad = psql('postgres', unlockSql('mala-ref')); check('el desbloqueo con referencia inválida se rechaza', bad.status !== 0 && /radarrisas_engine_lock_release_ck|violates check/.test(bad.stderr));
  check('el desbloqueo con la plantilla sin completar se rechaza', psql('postgres', UNLOCK).status !== 0);
  const adminOpen = as('authenticated', ADMIN, 'authenticated', `update private.radarrisas_engine_lock_v1 set released=true, release_ref='v1_1-unlock-20261230-1', released_at=now()`);
  denied('un administrador no puede abrir el cerrojo', adminOpen);
  ok(`update public.automatic_publishing_config set revision=revision where singleton`);
  ok(unlockSql('v1_1-unlock-20261230-1'));
  const st = JSON.parse(asAdmin('select public.radarrisas_engine_lock_status_v1()').out.split('\n').find((l) => l.startsWith('{')));
  check('con el cerrojo abierto el estado deja de ser ok (v1.0 ya no vigente)', st.ok === false && st.released === true && st.reasons.includes('lock_released'));
  const act = psql('postgres', `begin; set local role authenticated; ${claims(ADMIN, 'authenticated')} \\g /dev/null\nselect public.radarrisas_admin_update_config_v1((select revision from public.automatic_publishing_config),'HYBRID',true,'a2-v1','{"Ticketplus":true}'::jsonb); rollback`);
  check('tras el desbloqueo autorizado, la RPC administrativa SÍ puede cambiar la configuración (simulado y revertido)', act.status === 0, act.stderr.slice(0, 200));
  ok(`update private.radarrisas_engine_lock_v1 set released=false, release_ref=null, released_at=null where singleton`);
  check('re-cierre del cerrojo: estado ok de nuevo', JSON.parse(asAdmin('select public.radarrisas_engine_lock_status_v1()').out.split('\n').find((l) => l.startsWith('{'))).ok === true);
  check('configuración final MANUAL|false|{}', /^MANUAL\|false\|\{\}\|rev\d+$/.test(cfg()));

  console.log(`OK: ${results.length} comprobaciones${realDump ? ' (copia restaurada de producción)' : ''}`);
  for (const r of results) console.log(' -', r);
} catch (error) {
  console.error(String(error.message).slice(0, 3000));
  console.error(`(${results.length} comprobaciones previas correctas)`);
  process.exitCode = 1;
} finally { stop(); }
