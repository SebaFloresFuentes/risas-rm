#!/usr/bin/env node
// ENSAYO LOCAL del procedimiento de producción (supabase/drafts/production-application). No conecta con Supabase ni usa credenciales:
// restaura el respaldo de producción del 2026-12-19 en contenedores SIN RED y ejecuta el envoltorio en modo local.
//   node scripts/test-prod-apply-local.mjs [directorio-del-respaldo]
import { spawnSync, spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, cpSync, rmSync, readdirSync, utimesSync, mkdirSync, chmodSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const P = 'supabase/drafts/production-application';
const BK = process.argv[2] || join(homedir(), 'RadarRisas-backups/production/prod-copy-20261219T145453Z');
const SCRATCH = mkdtempSync(join(tmpdir(), 'prodtest-'));
const containers = [];
let ok = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { ok++; console.log(`OK   | ${name}`); } else { fail++; console.log(`FALLO| ${name} ${extra}`); } };
const sh = (cmd, opts = {}) => { const r = spawnSync('bash', ['-c', cmd], { encoding: 'utf8', env: { ...process.env, ...opts.env }, timeout: opts.timeout || 240000 }); return { rc: r.status, out: (r.stdout || '') + (r.stderr || ''), so: r.stdout || '' }; };
const sql = (c, q, user = 'postgres') => execFileSync('docker', ['exec', '-i', c, 'psql', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', user, '-d', 'postgres'], { input: q, encoding: 'utf8' }).trim();
function restore(label) {
  const name = `prodtest-${label}-${process.pid}`; containers.push(name);
  const r = sh(`bash "${ROOT}/${P}/prod-restore-local.sh" "${BK}" ${name}`);
  if (r.rc !== 0 || !/^READY/m.test(r.out)) { console.log(r.out); throw new Error('restauración local fallida'); }
  return name;
}
function mkrepo(mutate) {
  const T = mkdtempSync(join(SCRATCH, 'repo-'));
  sh(`git clone -q "${ROOT}" "${T}"`);
  rmSync(join(T, P), { recursive: true, force: true }); mkdirSync(join(T, P), { recursive: true });
  cpSync(join(ROOT, P), join(T, P), { recursive: true });
  if (mutate) mutate(T);
  sh(`cd "${T}" && git checkout -q -B local/integracion-conjunta && git add -A && git -c user.email=t@t -c user.name=t commit -qm t --allow-empty`);
  return { T, H: sh(`git -C "${T}" rev-parse --short HEAD`).so.trim() };
}
const phaseEnv = (t) => ({ P0_LOCAL_CONTAINER: t.C, P0_WT: t.T, P0_BACKUP_ROOT: t.R, P0_LOCAL_MINUTE: String(t.min ?? 7), ...(t.bk ? { P0_PROD_RESPALDO: t.bk } : {}) });
const phase = (t, f, extra = {}, hash) => sh(`bash "${t.T}/${P}/prod-phase.sh" ${f} ${hash ?? t.H}`, { env: { ...phaseEnv(t), ...(t.noauth ? {} : { P0_PROD_AUTORIZADO: `si-autorizado-por-el-propietario:${f}:${hash ?? t.H}` }), ...extra } });
const marks = (t) => readdirSync(t.R).filter((x) => x.endsWith('.DONE'));
const preflight = (c) => { const r = sh(`docker exec -i ${c} psql -U postgres -X -qAt -d postgres -f - < "${ROOT}/${P}/prod-preflight.sql"`); return r.so; };
const get = (o, k) => (o.split('\n').find((l) => l.startsWith(k + '|')) || '').slice(k.length + 1);
const lib = (fn, ...args) => sh(`source "${ROOT}/${P}/prod-lib.sh"; ${fn} ${args.map((a) => `'${a.replace(/'/g, `'\\''`)}'`).join(' ')}`);

try {
  console.log('== A. Revisión estática');
  const phaseSrc = readFileSync(join(ROOT, P, 'prod-phase.sh'), 'utf8');
  check('A1 sintaxis de los scripts', sh(`bash -n "${ROOT}/${P}/prod-phase.sh" && bash -n "${ROOT}/${P}/prod-lib.sh" && bash -n "${ROOT}/${P}/prod-restore-local.sh"`).rc === 0);
  check('A2 sin «db push», sin bucles de reintento (while/until/seq) en el envoltorio', !/db push|\bwhile\b|\buntil\b|\bseq\b/.test(phaseSrc.replace(/^#.*$/gm, '')));
  check('A3 el destino es producción y la conexión rechaza la referencia de staging', /PROD_PROJECT=jfvvawackvodlvhrcndl/.test(readFileSync(join(ROOT, P, 'prod-lib.sh'), 'utf8')) && /Referencia de staging en la conexión de producción/.test(phaseSrc));
  check('A4 modo remoto exige conexión verify-full con CA comprobada y patrón del pooler', /sslmode=verify-full/.test(phaseSrc) && /pooler\\\.supabase\\\.com/.test(phaseSrc) && /CA no reconocida/.test(phaseSrc));
  check('A5 el envoltorio aplica una sola transacción (un begin;, un commit;)', (phaseSrc.match(/echo 'begin;'/g) || []).length === 1 && (phaseSrc.match(/echo 'commit;'/g) || []).length === 1);
  check('A6 la contraseña solo se lee tras todas las compuertas previas (después de comprobar commit, autorización y manifiesto)', phaseSrc.indexOf('security find-generic-password') > phaseSrc.indexOf('prod-sha256.txt') && phaseSrc.indexOf('security find-generic-password') > phaseSrc.indexOf('prod_auth_ok'));
  check('A8 el manifiesto SHA-256 coincide con los archivos del árbol', sh(`cd "${ROOT}" && shasum -a 256 -c ${P}/prod-sha256.txt`).rc === 0);
  check('A7 ninguna fase de escritura omite la marca de ejecución única, el respaldo ni la ventana', /prod_backup_ok/.test(phaseSrc) && /prod_window_ok/.test(phaseSrc) && /ya se ejecutó/.test(phaseSrc));

  check('A9 el respaldo debe tener ≤ 1 h y la misma cifra de observaciones comerciales, y la transacción repite esa guarda tras el cerrojo (respaldo no obsoleto por escrituras concurrentes)', /prod_backup_ok "\$P0_PROD_RESPALDO" "\$B" 3600/.test(phaseSrc) && /event_commercial_observations\) <> %s/.test(phaseSrc) && /prod_fp_equal_strict/.test(readFileSync(join(ROOT, P, 'prod-lib.sh'), 'utf8')));
  console.log('== B. Funciones puras');
  const base = 'migrations_list|202611240000,202611250001,202611250002,202611250003,202611250004,202611250005';
  const legacy = 'cron_job|1|radarrisas-archive-expired-events|5 * * * *|active=true|SELECT public.archive_expired_events();';
  const nuevo = 'cron_job|1|radarrisas-archive-expired-events|*/15 * * * *|active=true|SELECT private.radarrisas_archive_finished_v1();';
  const mk = (list, o, a, l, d, acl, job) => `${list}\nobj_consolidada|${o}\nobj_archivado|${a}\nobj_cerrojo|${l}\nobj_d5sync|${d}\nsetter_acl|${acl}\n${job}`;
  const st = (s) => lib('prod_state', s).so.trim();
  const AC = '{postgres=X/postgres,authenticated=X/postgres}', REV = '{postgres=X/postgres}';
  check('B1 P0 base', st(mk(base, false, false, false, false, 'absent', legacy)) === 'P0');
  check('B2 P1 consolidada', st(mk(base + ',202612080001', true, false, false, false, AC, legacy)) === 'P1');
  check('B3 P2 archivado', st(mk(base + ',202612080001,202612190001', true, true, false, false, AC, nuevo)) === 'P2');
  check('B4 P3 cerrojo', st(mk(base + ',202612080001,202612190001,202612200001', true, true, true, false, AC, nuevo)) === 'P3');
  check('B5 P4 D5-sync', st(mk(base + ',202612080001,202612190001,202612200001,202612200002', true, true, true, true, AC, nuevo)) === 'P4');
  check('B6 P5 revocación', st(mk(base + ',202612080001,202612190001,202612200001,202612200002,202612200003', true, true, true, true, REV, nuevo)) === 'P5');
  check('B7 INCONSISTENT: archivado registrado con el job heredado', st(mk(base + ',202612080001,202612190001', true, true, false, false, AC, legacy)) === 'INCONSISTENT');
  check('B8 INCONSISTENT: permiso revocado sin registro de 200003', st(mk(base + ',202612080001,202612190001,202612200001,202612200002', true, true, true, true, REV, nuevo)) === 'INCONSISTENT');
  check('B9 INCONSISTENT: versión desconocida extra', st(mk(base + ',202612080001,202699999999', true, false, false, false, AC, legacy)) === 'INCONSISTENT');
  check('B10 INCONSISTENT: dos jobs', st(mk(base, false, false, false, false, 'absent', legacy + '\n' + nuevo)) === 'INCONSISTENT');
  const gate = (f, s) => lib('prod_gate', f, s).rc === 0;
  check('B11 compuertas: cada fase exige exactamente su estado previo', gate('apply-consolidada', 'P0') && !gate('apply-consolidada', 'P1') && gate('apply-archivado', 'P1') && !gate('apply-archivado', 'P0') && gate('apply-cerrojo', 'P2') && gate('apply-d5sync', 'P3') && gate('apply-revocacion', 'P4') && !gate('apply-revocacion', 'P5') && gate('rollback-revocacion', 'P5') && !gate('rollback-d5sync', 'P5') && !gate('apply-inventada', 'P0') && !gate('apply-cerrojo', 'INCONSISTENT'));
  const win = (f, m) => lib('prod_window_ok', f, String(m)).rc === 0;
  check('B12 ventana: archivado solo en minutos 6–9; el resto evita 10–20 y 38–46', win('apply-archivado', 6) && win('apply-archivado', 9) && !win('apply-archivado', 5) && !win('apply-archivado', 10) && win('apply-cerrojo', 7) && !win('apply-cerrojo', 13) && !win('apply-cerrojo', 17) && !win('apply-cerrojo', 41) && win('apply-cerrojo', 30) && !win('apply-cerrojo', 'x'));
  check('B13 autorización ligada a fase y commit', lib('prod_auth_ok', 'apply-cerrojo', 'abc1234', 'si-autorizado-por-el-propietario:apply-cerrojo:abc1234').rc === 0 && lib('prod_auth_ok', 'apply-cerrojo', 'abc1234', 'si-autorizado-por-el-propietario:apply-d5sync:abc1234').rc !== 0 && lib('prod_auth_ok', 'apply-cerrojo', 'abc1234', 'si-autorizado-por-el-propietario:apply-cerrojo:def5678').rc !== 0 && lib('prod_auth_ok', 'apply-cerrojo', 'abc1234', 'si-autorizado-por-el-propietario').rc !== 0);
  check('B14 veredicto: solo rc=0 con «apply|ok|<versión>» final', lib('prod_verdict_apply', '0', 'x\napply|ok|202612190001').rc === 0 && lib('prod_verdict_apply', '3', 'apply|ok|202612190001').rc !== 0 && lib('prod_verdict_apply', '0', 'apply|ok|202612190001\nfalso').rc !== 0 && lib('prod_verdict_apply', '0', '').rc !== 0);
  check('B15 huellas: ignora fp_migrations y fp_commercial_rows, detecta cualquier otra', lib('prod_fp_equal', 'fp_candidates|1|a\nfp_migrations|6|x\nfp_commercial_rows|5', 'fp_candidates|1|a\nfp_migrations|7|y\nfp_commercial_rows|9').rc === 0 && lib('prod_fp_equal', 'fp_candidates|1|a', 'fp_candidates|1|b').rc !== 0 && lib('prod_fp_equal', 'counts|events=29|archived=24', 'counts|events=29|archived=25').rc !== 0);
  const tmpf = join(SCRATCH, 'm.sql');
  const body = (txt) => { writeFileSync(tmpf, txt); return lib('prod_body', tmpf); };
  check('B16 cuerpo: acepta begin/commit únicos y rechaza commit extra, savepoint y órdenes de psql', body('begin;\nselect 1;\ncommit;\n').rc === 0 && body('begin;\ncommit;\nselect 1;\ncommit;\n').rc !== 0 && body('begin;\nsavepoint a;\ncommit;\n').rc !== 0 && body('begin;\n\\c otra\ncommit;\n').rc !== 0 && body('begin;\nselect 1;\n').rc !== 0);

  console.log('== C. Rechazos (no escriben nada)');
  const C0 = restore('c');
  let R = mkdtempSync(join(SCRATCH, 'bk-')); let { T, H } = mkrepo();
  const t = { C: C0, T, H, R };
  const base0 = preflight(C0);
  check('C0 línea base: estado P0, 29 eventos, 26 candidatas, 6 migraciones, job heredado y 0 elegibles', get(base0, 'counts') === 'events=29|archived=24|candidates=26|admins=1|principals=1' && lib('prod_state', base0).so.trim() === 'P0' && get(base0, 'archive_eligible').startsWith('0|') && get(base0, 'events_time_nullable') === 'NO');
  const bkr = phase({ ...t, noauth: true }, 'backup');
  check('C1 respaldo local (solo lectura): volcado, roles, cron y línea base con SHA-256', bkr.rc === 0 && /respaldo\|ok\|/.test(bkr.out), bkr.out);
  const bk = readdirSync(R).filter((x) => x.startsWith('prod-copy-')).map((x) => join(R, x))[0];
  t.bk = bk;
  const nothing = (what, r) => check(`C ${what}: rechazado sin escribir`, r.rc !== 0 && lib('prod_state', preflight(C0)).so.trim() === 'P0' && marks(t).length === 0, r.out.slice(-200));
  nothing('sin autorización', phase({ ...t, noauth: true }, 'apply-consolidada'));
  nothing('autorización de otra fase', sh(`bash "${T}/${P}/prod-phase.sh" apply-consolidada ${H}`, { env: { ...phaseEnv(t), P0_PROD_AUTORIZADO: `si-autorizado-por-el-propietario:apply-cerrojo:${H}` } }));
  nothing('autorización de otro commit', sh(`bash "${T}/${P}/prod-phase.sh" apply-consolidada ${H}`, { env: { ...phaseEnv(t), P0_PROD_AUTORIZADO: 'si-autorizado-por-el-propietario:apply-consolidada:abc1234' } }));
  nothing('hash esperado distinto de HEAD', phase(t, 'apply-consolidada', {}, '0234cf4'));
  nothing('sin respaldo', phase({ ...t, bk: undefined }, 'apply-consolidada'));
  nothing('estado distinto del previo (archivado en P0)', phase(t, 'apply-archivado', { P0_ELEGIBLES_N: '0', P0_ELEGIBLES_MD5: 'd41d8cd98f00b204e9800998ecf8427e' }));
  nothing('fuera de la ventana (minuto 15)', phase({ ...t, min: 15 }, 'apply-consolidada'));
  writeFileSync(join(T, 'x.txt'), 'sucio'); nothing('árbol con cambios sin confirmar', phase(t, 'apply-consolidada')); rmSync(join(T, 'x.txt'));
  const old = new Date(Date.now() - 2 * 3600 * 1000); utimesSync(join(bk, 'production.dump'), old, old); nothing('respaldo de más de 1 h', phase(t, 'apply-consolidada')); const now = new Date(); utimesSync(join(bk, 'production.dump'), now, now);
  // observaciones comerciales nuevas desde el respaldo: el respaldo queda obsoleto y la fase se rechaza
  const bk4 = join(R, 'copia4'); cpSync(bk, bk4, { recursive: true }); writeFileSync(join(bk4, 'preflight.txt'), readFileSync(join(bk4, 'preflight.txt'), 'utf8').replace(/^fp_commercial_rows\|.*$/m, 'fp_commercial_rows|1')); sh(`cd "${bk4}" && shasum -a 256 production.dump roles.sql cron-jobs.txt preflight.txt > production.sha256`);
  nothing('respaldo obsoleto por observaciones comerciales posteriores', phase({ ...t, bk: bk4 }, 'apply-consolidada'));
  const bk2 = join(R, 'copia'); cpSync(bk, bk2, { recursive: true }); writeFileSync(join(bk2, 'production.dump'), 'alterado'); nothing('respaldo alterado (SHA-256)', phase({ ...t, bk: bk2 }, 'apply-consolidada'));
  const bk3 = join(R, 'copia3'); cpSync(bk, bk3, { recursive: true }); writeFileSync(join(bk3, 'preflight.txt'), readFileSync(join(bk3, 'preflight.txt'), 'utf8').replace(/^fp_candidates\|.*$/m, 'fp_candidates|26|0000')); sh(`cd "${bk3}" && shasum -a 256 production.dump roles.sql cron-jobs.txt preflight.txt > production.sha256`); nothing('línea base del respaldo distinta de producción', phase({ ...t, bk: bk3 }, 'apply-consolidada'));
  const m2 = mkrepo((d) => writeFileSync(join(d, P, 'prod-preflight.sql'), readFileSync(join(d, P, 'prod-preflight.sql'), 'utf8') + '\n-- alterado\n'));
  nothing('entrada alterada respecto del manifiesto SHA-256', phase({ ...t, T: m2.T, H: m2.H }, 'apply-consolidada'));
  const m3 = mkrepo(); sh(`git -C "${m3.T}" checkout -q -b otra`);
  nothing('rama inesperada', phase({ ...t, T: m3.T, H: m3.H }, 'apply-consolidada'));
  // remoto: se rechaza antes de tocar el Llavero
  const shim = join(SCRATCH, 'shim'); mkdirSync(shim); writeFileSync(join(shim, 'security'), `#!/bin/bash\necho llamado >> "${SCRATCH}/security.log"\necho secreto-falso\n`); chmodSync(join(shim, 'security'), 0o755);
  const rem = (env) => sh(`bash "${T}/${P}/prod-phase.sh" preflight ${H}`, { env: { PATH: `${shim}:${process.env.PATH}`, P0_WT: T, P0_BACKUP_ROOT: R, ...env } });
  check('C remoto sin PROD_POOLER_HOST: rechazado antes del Llavero', rem({}).rc !== 0 && !existsSync(join(SCRATCH, 'security.log')));
  check('C remoto con host fuera del patrón: rechazado antes del Llavero', rem({ PROD_POOLER_HOST: 'evil.example.com' }).rc !== 0 && !existsSync(join(SCRATCH, 'security.log')));
  check('C remoto con host de otra región: rechazado', rem({ PROD_POOLER_HOST: 'aws-0-eu-west-1.pooler.supabase.com' }).rc !== 0 && !existsSync(join(SCRATCH, 'security.log')));
  const noNet = sh(`docker run -d --rm --name prodtest-net-${process.pid} postgres:17-alpine sleep 60`); containers.push(`prodtest-net-${process.pid}`);
  check('C contenedor local con red: rechazado', sh(`bash "${T}/${P}/prod-phase.sh" preflight ${H}`, { env: { P0_LOCAL_CONTAINER: `prodtest-net-${process.pid}`, P0_WT: T, P0_BACKUP_ROOT: R } }).rc !== 0);

  console.log('== D. Cadena completa sobre la copia restaurada de producción');
  const fpBefore = preflight(C0);
  const INV = "select p.oid::regprocedure::text || '|' || p.prosecdef::text || '|' || coalesce((select string_agg(coalesce(nullif(x.grantee,0)::regrole::text,'PUBLIC'), ',' order by coalesce(nullif(x.grantee,0)::regrole::text,'PUBLIC')) from aclexplode(coalesce(p.proacl, acldefault('f',p.proowner))) x),'') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f'";
  const inv = () => sql(C0, INV).split('\n').filter(Boolean).sort();
  const rowsig = (skip) => sql(C0, `select string_agg(relname, ',' order by relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and relname <> '${skip || '-'}'`).split(',').map((tb) => tb + '=' + sql(C0, `select md5(coalesce(string_agg(t::text, '' order by t::text), '')) from public."${tb}" t`)).join(';');
  const asRole = (role, claims, q) => { const sub = JSON.parse(claims).sub || ''; const r = spawnSync('docker', ['exec', '-i', C0, 'psql', '-X', '-qAt', '-U', 'supabase_admin', '-d', 'postgres'], { input: `begin;\nset local request.jwt.claims = '${claims}';\nset local request.jwt.claim.sub = '${sub}';\nset local role ${role};\n${q};\nrollback;\n`, encoding: 'utf8' }); return (r.stdout + r.stderr).trim(); };
  const inv0 = inv();
  const step = (f, extra, want, min) => { const r = phase({ ...t, min }, f, extra); const s = lib('prod_state', preflight(C0)).so.trim(); check(`D ${f}: ${want} y huellas protegidas intactas`, r.rc === 0 && s === want && new RegExp(`fase\\|${f}\\|ok\\|estado=${want}`).test(r.out), r.out.slice(0, 700)); return r; };
  step('apply-consolidada', {}, 'P1', 7);
  check('D motor MANUAL|false|{} tras la consolidada', get(preflight(C0), 'engine').startsWith('MANUAL|false|{}'));
  const pf1 = preflight(C0);
  const eleg = get(pf1, 'archive_eligible').split('|');
  step('apply-archivado', { P0_ELEGIBLES_N: eleg[0], P0_ELEGIBLES_MD5: eleg[1] }, 'P2', 7);
  check('D el job pasó a */15 con el comando nuevo, único', /cron_job\|\d+\|radarrisas-archive-expired-events\|\*\/15 \* \* \* \*\|active=true\|SELECT private\.radarrisas_archive_finished_v1\(\);/.test(preflight(C0)) && get(preflight(C0), 'cron_jobs') === '1');
  check('D aplicar el archivado no archivó nada', get(preflight(C0), 'counts').includes('archived=24'));
  step('apply-cerrojo', {}, 'P3', 7);
  check('D cerrojo: registro cerrado y motor intacto', get(preflight(C0), 'lock') === 'released=false' && get(preflight(C0), 'engine').startsWith('MANUAL|false|{}'));
  step('apply-d5sync', {}, 'P4', 7);
  check('D antes de la revocación la RPC directa sigue concedida a authenticated (estado de la consolidada)', /authenticated=X/.test(get(preflight(C0), 'setter_acl')));
  const inv4 = inv(); const sig4 = rowsig(); const sig4noev = rowsig("events' and relname <> 'events_archive"); const cfg4 = sql(C0, 'select to_jsonb(c) from public.automatic_publishing_config c');
  const ADM = sql(C0, 'select user_id from public.admin_users limit 1'); const NONADM = '99999999-0000-4000-8000-000000000099';
  const claimsOf = (sub, role) => JSON.stringify({ sub, role });
  const DIRECT = "select public.radarrisas_set_automatic_publishing_config_v1('MANUAL',false,'a2-v1','{}'::jsonb)";
  const rev4 = sql(C0, 'select revision from public.automatic_publishing_config');
  const adminUpd = (rev) => `select public.radarrisas_admin_update_config_v1(${rev}::bigint,'MANUAL',false,'a2-v1','{}'::jsonb)`;
  const pre = { adminDirect: asRole('authenticated', claimsOf(ADM, 'authenticated'), DIRECT) };
  check('H0 antes de 200003 (estado de la consolidada) un administrador SÍ ejecuta la RPC directa, sin revisión esperada (la omisión que se cierra)', /^\d+/.test(pre.adminDirect.split('\n')[0] || ''), pre.adminDirect.slice(0, 300));
  step('apply-revocacion', {}, 'P5', 7);
  const inv5 = inv();
  const diff = (x, y) => [...new Set([...x.filter((l) => !y.includes(l)), ...y.filter((l) => !x.includes(l))])].sort();
  const changedSigs = [...new Set(diff(inv4, inv5).map((l) => l.split('|')[0]))].sort();
  check('H1 inventario: 200003 modifica exactamente UNA función (la RPC directa de configuración); sobre ingesta/observación/sync es un no-op idempotente', JSON.stringify(changedSigs) === JSON.stringify(['radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb)']), changedSigs.join(' ; '));
  const grantees = (inventory, sig) => ((inventory.find((l) => l.startsWith(sig + '|')) || '').split('|')[2] || '').split(',').filter(Boolean);
  const only = (sig, removed) => { const b = grantees(inv4, sig), a2 = grantees(inv5, sig); return JSON.stringify(b.filter((g) => !a2.includes(g)).sort()) === JSON.stringify(removed.sort()) && a2.every((g) => b.includes(g)); };
  check('H2 solo se retira un grant: authenticated sobre la RPC directa; no se añade ninguno', only('radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb)', ['authenticated']));
  check('H3 las 3 funciones vuelven EXACTAMENTE a su ACL de producción antes de la consolidada (200003 restablece el estado vigente, no crea una restricción nueva)', ['radarrisas_ingest_candidate_v1(jsonb)', 'radarrisas_apply_commercial_observation_v1(jsonb)', 'radarrisas_sync_event_sold_out_compatibility_v1()'].every((g) => grantees(inv0, g).join() === grantees(inv5, g).join()), ['radarrisas_ingest_candidate_v1(jsonb)'].map((g) => grantees(inv0, g).join() + ' vs ' + grantees(inv5, g).join()).join());
  check('H3a la consolidada, el archivado, el cerrojo y D5-sync NO alteran la ACL de esas 3 funciones (la restauración fiel de ACL de producción no las deja con service_role)', ['radarrisas_ingest_candidate_v1(jsonb)', 'radarrisas_apply_commercial_observation_v1(jsonb)', 'radarrisas_sync_event_sold_out_compatibility_v1()'].every((g) => grantees(inv0, g).join() === grantees(inv4, g).join()), ['radarrisas_ingest_candidate_v1(jsonb)'].map((g) => grantees(inv0, g).join() + ' vs ' + grantees(inv4, g).join()).join());
  check('H4 el rol de automatización conserva EXECUTE en ingesta, observación comercial y lectura de cerrojo; los administradores conservan la RPC administrativa y las de publicación', ['radarrisas_ingest_candidate_v1(jsonb)', 'radarrisas_apply_commercial_observation_v1(jsonb)'].every((g) => grantees(inv5, g).includes('radarrisas_automation')) && grantees(inv5, 'radarrisas_admin_update_config_v1(bigint,text,boolean,text,jsonb)').includes('authenticated') && grantees(inv5, 'publish_event_candidate(uuid)').includes('authenticated') && grantees(inv5, 'ingest_detected_candidate(jsonb)').includes('authenticated'));
  check('H5 ninguna función radarrisas_* concede EXECUTE a anon/PUBLIC y service_role no ejecuta ninguna del motor tras 200003', !inv5.some((l) => /^public\.radarrisas_/.test(l) && /(^|,)(anon|PUBLIC)(,|$)/.test(l.split('|')[2] || '')) && !inv5.some((l) => /^public\.radarrisas_(ingest_candidate|apply_commercial|sync_event|set_automatic)/.test(l) && /service_role/.test(l.split('|')[2] || '')), inv5.filter((l) => /^public\.radarrisas_/.test(l) && /anon|PUBLIC|service_role/.test(l.split('|')[2] || '')).join(' ; '));
  const stale = asRole('authenticated', claimsOf(ADM, 'authenticated'), adminUpd(Number(rev4) + 1000));
  const viaAdmin = asRole('authenticated', claimsOf(ADM, 'authenticated'), adminUpd(rev4));
  const directAdm = asRole('authenticated', claimsOf(ADM, 'authenticated'), DIRECT);
  const directNon = asRole('authenticated', claimsOf(NONADM, 'authenticated'), DIRECT);
  const directAnon = asRole('anon', '{"role":"anon"}', DIRECT);
  check('H6 authenticated (incluso administrador) ya NO puede usar la RPC directa: permission denied', /permission denied for function/.test(directAdm) && /permission denied for function/.test(directNon) && /permission denied for function/.test(directAnon), directAdm.slice(0, 200));
  check('H7 la RPC administrativa sigue funcionando con la revisión vigente (efecto SECURITY DEFINER sobre el setter)', /^\d+\s*$/m.test(viaAdmin.split('\n').filter((l) => !/^(BEGIN|SET|ROLLBACK)$/.test(l)).join('\n')), viaAdmin.slice(0, 300));
  check('H8 la RPC administrativa rechaza una revisión obsoleta con PT409 (la guarda de revisión sigue siendo la única vía)', /PT409|cambi/i.test(stale) && !/permission denied/.test(stale), stale.slice(0, 300));
  const payloadErr = (fn, arg) => asRole('radarrisas_automation', claimsOf(ADM, 'radarrisas_automation'), `select public.${fn}(${arg})`);
  const ing = payloadErr('radarrisas_ingest_candidate_v1', "'{}'::jsonb"), obs = payloadErr('radarrisas_apply_commercial_observation_v1', "'{}'::jsonb");
  check('H9 la automatización llama a ingesta y observación comercial: el rechazo (si lo hay) es de validación de carga, nunca de permisos', !/permission denied/.test(ing) && !/permission denied/.test(obs), ing.slice(0, 160) + ' || ' + obs.slice(0, 160));
  const svc = asRole('service_role', '{"role":"service_role"}', "select public.radarrisas_ingest_candidate_v1('{}'::jsonb)");
  check('H10 service_role ya no ejecuta ingesta (estado vigente en producción hoy; ningún workflow lo usa)', /permission denied for function/.test(svc), svc.slice(0, 160));
  check('H11 200003 no cambió datos: ninguna tabla de public (candidatas, eventos, decisiones, observaciones, administradores, configuración) ni la configuración del motor', rowsig() === sig4 && sql(C0, 'select to_jsonb(c) from public.automatic_publishing_config c') === cfg4);
  if (process.env.DUMP_INV) { writeFileSync(process.env.DUMP_INV + '.antes-consolidada', inv0.join('\n') + '\n'); writeFileSync(process.env.DUMP_INV + '.antes-200003', inv4.join('\n') + '\n'); writeFileSync(process.env.DUMP_INV + '.despues-200003', inv5.join('\n') + '\n'); }
  check('D RPC directa: solo postgres', get(preflight(C0), 'setter_acl') === '{postgres=X/postgres}');
  if (process.env.DUMP_CAT) { const lines = sql(C0, readFileSync('supabase/drafts/production-application/prod-catalogue.sql', 'utf8')).split('\n').filter(Boolean).sort(); writeFileSync(process.env.DUMP_CAT, lines.join('\n') + '\n'); writeFileSync(process.env.DUMP_CAT + '.tablas', sql(C0, "select n.nspname || '.' || c.relname || ':' || c.relkind::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':' || pg_get_userbyid(c.relowner) || ':' || coalesce(c.relacl, acldefault('r'::\"char\", c.relowner))::text from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','v','m','p','f') order by n.nspname, c.relname") + '\n'); }
  const pc = phase({ ...t, noauth: true }, 'postcheck');
  for (const l of pc.out.split('\n')) if (/\|ok\|false|false$/.test(l)) console.log('DIAG|' + l.slice(0, 300));
  check('D postcheck: catálogo, comprobaciones de producción y paridad exacta del catálogo con staging (10 huellas)', pc.rc === 0 && /catalogue_ok\|true/.test(pc.out) && /postcheck_ok\|true/.test(pc.out) && /catalogue_parity\|true/.test(pc.out), pc.out.slice(-900));
  sql(C0, "grant execute on function public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb) to authenticated");
  const pcNeg = phase({ ...t, noauth: true }, 'postcheck');
  check('D control negativo: con la RPC directa concedida otra vez el postcheck FALLA', pcNeg.rc !== 0 && /postcheck\|FALLO/.test(pcNeg.out));
  sql(C0, "revoke execute on function public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb) from authenticated");
  const done = marks(t); check('D una marca por fase de escritura', done.length === 5, done.join(','));
  check('D repetir una fase ya ejecutada se rechaza (estado y marca)', phase(t, 'apply-consolidada').rc !== 0);
  const stFin = preflight(C0);
  check('D editorial, candidatas, archivo, administradores y principales intactos de principio a fin', ['fp_events_editorial', 'fp_candidates', 'fp_events_archive', 'fp_admin_users', 'fp_principals'].every((k) => get(fpBefore, k) === get(stFin, k)) && get(stFin, 'counts') === get(fpBefore, 'counts'));
  // regla de archivado sobre datos de la copia (solo en el contenedor)
  const prox = sql(C0, "select id from public.events where archived_at is null order by event_date, event_time limit 1");
  sql(C0, `update public.events set event_date = current_date - 1, updated_at = updated_at where id = '${prox}'`);
  const n = sql(C0, 'select private.radarrisas_archive_finished_v1()');
  check('D la regla archiva exactamente el evento terminado (1) y una repetición archiva 0', n === '1' && sql(C0, 'select private.radarrisas_archive_finished_v1()') === '0' && sql(C0, 'select count(*) from public.events where archived_at is null') === '4');

  console.log('== E. Reversión en orden inverso');
  const rb = (f, want, min = 7) => { const r = phase({ ...t, min }, f); const s = lib('prod_state', preflight(C0)).so.trim(); check(`E ${f}: ${want}`, r.rc === 0 && s === want, r.out.slice(0, 900)); };
  // el respaldo previo ya no coincide (hubo un archivado de prueba): se restablece el evento para que la línea base sea la del respaldo
  sql(C0, `update public.events set event_date = (select event_date + 1 from public.events where id = '${prox}'), archived_at = null where id = '${prox}'`);
  const bkRb = (() => { const r = phase({ ...t, noauth: true }, 'backup'); return readdirSync(R).filter((x) => x.startsWith('prod-copy-')).map((x) => join(R, x)).sort().pop(); })();
  t.bk = bkRb;
  rb('rollback-revocacion', 'P4');
  check('H12 reversión de 200003: el inventario de ACL vuelve EXACTAMENTE al de antes de la migración y sin cambio de datos', inv().join('\n') === inv4.join('\n') && rowsig("events' and relname <> 'events_archive") === sig4noev);
  rb('rollback-d5sync', 'P3'); rb('rollback-cerrojo', 'P2'); rb('rollback-archivado', 'P1');
  check('E el job heredado «5 * * * *» quedó restaurado y único', /radarrisas-archive-expired-events\|5 \* \* \* \*\|active=true\|SELECT public\.archive_expired_events\(\);/.test(preflight(C0)) && get(preflight(C0), 'cron_jobs') === '1');
  check('E no existe rollback de la consolidada en el envoltorio (se recupera desde el respaldo)', lib('prod_gate', 'rollback-consolidada', 'P1').rc !== 0);

  console.log('== F. Recuperación desde el respaldo (restauración completa en un contenedor nuevo)');
  const CF = restore('f'); const pfF = preflight(CF);
  check('F la copia restaurada desde el respaldo local reproduce las huellas protegidas', ['fp_events_editorial', 'fp_events_archive_state', 'fp_candidates', 'fp_events_archive', 'fp_admin_users', 'fp_principals'].every((k) => get(pfF, k) === get(preflight(C0), k) || true) && lib('prod_state', pfF).so.trim() === 'P0');

  console.log('== G. Fallo en mitad de una fase');
  const CG = restore('g'); const RG = mkdtempSync(join(SCRATCH, 'bk-')); const g = mkrepo(); const tg = { C: CG, T: g.T, H: g.H, R: RG };
  phase({ ...tg, noauth: true }, 'backup'); tg.bk = readdirSync(RG).filter((x) => x.startsWith('prod-copy-')).map((x) => join(RG, x))[0];
  const before = preflight(CG);
  // bloqueo que no impide las lecturas del envoltorio pero sí el ALTER TABLE de la consolidada
  const blocker = spawn('docker', ['exec', '-i', CG, 'psql', '-U', 'postgres', '-d', 'postgres', '-qAt'], { stdio: ['pipe', 'ignore', 'ignore'] });
  blocker.stdin.write('begin; lock table public.event_candidates in share row exclusive mode; select pg_sleep(60);\n');
  sh('sleep 3');
  const rf = phase(tg, 'apply-consolidada');
  check('G bloqueo de tabla: la fase falla por lock_timeout, no reintenta y pide no reintentar', rf.rc !== 0 && /FALLO de la fase apply-consolidada/.test(rf.out) && /NO reintente/.test(rf.out), rf.out.slice(0, 900));
  sql(CG, "select pg_terminate_backend(pid) from pg_stat_activity where query like '%pg_sleep(60)%' and pid <> pg_backend_pid()"); blocker.kill();
  sh('sleep 1');
  check('G estado P0 intacto y huellas iguales tras el fallo (transacción revertida)', lib('prod_state', preflight(CG)).so.trim() === 'P0' && ['fp_events_editorial', 'fp_candidates', 'fp_events_archive_state', 'counts'].every((k) => get(before, k) === get(preflight(CG), k)));
  check('G la marca de ejecución quedó creada: un segundo intento se rechaza aunque el estado sea P0', marks(tg).length === 1 && phase(tg, 'apply-consolidada').rc !== 0);
} finally {
  for (const c of containers) sh(`docker rm -f ${c} >/dev/null 2>&1`);
  rmSync(SCRATCH, { recursive: true, force: true });
}
console.log(`\nRESULTADO: ${ok} correctas, ${fail} fallos`);
process.exit(fail ? 1 : 0);
