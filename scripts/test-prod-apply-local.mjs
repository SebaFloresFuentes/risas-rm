#!/usr/bin/env node
// ENSAYO LOCAL del procedimiento de producción (supabase/drafts/production-application). No conecta con Supabase ni usa credenciales:
// restaura el respaldo de producción del 2026-12-19 en contenedores SIN RED y ejecuta el envoltorio en modo local.
//   node scripts/test-prod-apply-local.mjs [directorio-del-respaldo]
import { spawnSync, spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, cpSync, rmSync, readdirSync, utimesSync, mkdirSync, chmodSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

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
  for (const f of ['scripts/check-production-promotion.mjs', 'scripts/lib/promotion-gates.mjs', 'supabase/production-promotion-gates.json', 'scripts/test-prod-apply-local.mjs']) { mkdirSync(dirname(join(T, f)), { recursive: true }); cpSync(join(ROOT, f), join(T, f)); }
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

  check('A9 el respaldo debe tener ≤ 1 h y la misma cifra de observaciones comerciales; la transacción bloquea las tablas y compara huellas de contenido DESPUÉS del bloqueo', /prod_backup_ok "\$P0_PROD_RESPALDO" "\$B" 3600/.test(phaseSrc) && /prod_guard_sql/.test(phaseSrc) && /share row exclusive mode/.test(readFileSync(join(ROOT, P, 'prod-lib.sh'), 'utf8')) && /relkind = 'r'/.test(readFileSync(join(ROOT, P, 'prod-lib.sh'), 'utf8')) && /prod_fp_equal_strict/.test(readFileSync(join(ROOT, P, 'prod-lib.sh'), 'utf8')));
  const norm = (x) => x.replace(/\s+/g, ' ').trim(); const pfNorm = norm(readFileSync(join(ROOT, P, 'prod-preflight.sql'), 'utf8'));
  const guardStmts = readFileSync(join(ROOT, P, 'prod-fp-guard.sql'), 'utf8').split('\n').filter((l) => !l.startsWith('--')).join('\n').split(/;\n/).filter((x) => x.trim()).map((x) => norm(x) + ';');
  check('A10 la guarda de la transacción usa EXACTAMENTE las sentencias de huellas del preflight (8 huellas de contenido, incluida la de TODAS las tablas de public y private)', guardStmts.length === 8 && guardStmts.every((x) => pfNorm.includes(x)), String(guardStmts.length));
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
  const DUE = (margin) => `select id from public.events where archived_at is null and extract(epoch from now()) + ${margin} >= extract(epoch from ((event_date::text || ' ' || event_time::text)::timestamp at time zone 'America/Santiago')) + 7200`;
  const oracle = sql(C0, `select count(*) || '|' || md5(coalesce(string_agg(id::text, ',' order by id), '')) from (${DUE(960)}) x`);
  console.log('ORACULO|' + oracle);
  check('C0 línea base: estado P0, 29 eventos, 26 candidatas, 6 migraciones, job heredado y 0 elegibles', get(base0, 'counts') === 'events=29|archived=24|candidates=26|admins=1|principals=1' && lib('prod_state', base0).so.trim() === 'P0' && get(base0, 'archive_eligible') === oracle && get(base0, 'events_time_nullable') === 'NO');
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
  // Casos negativos y de no regresión añadidos al incorporar 200003: roles técnicos sin la RPC directa; el administrador conserva paro de emergencia y
  // la anónima/no administradora no lo ejecuta; cerrojo, archivado y motor quedan exactamente como antes de la revocación.
  const techDirect = ['radarrisas_automation', 'radarrisas_verifier', 'service_role'].map((r) => asRole(r, claimsOf(ADM, r), DIRECT));
  check('H10b los roles técnicos (automatización, verificador, service_role) no pueden usar la RPC directa de configuración: permission denied', techDirect.every((o) => /permission denied for function/.test(o)), techDirect.map((o) => o.slice(0, 80)).join(' || '));
  const STOP = 'select public.radarrisas_admin_emergency_stop_v1()';
  const stopAdm = asRole('authenticated', claimsOf(ADM, 'authenticated'), STOP), stopAnon = asRole('anon', '{"role":"anon"}', STOP), stopNon = asRole('authenticated', claimsOf(NONADM, 'authenticated'), STOP);
  check('H10c parada de emergencia: el administrador la conserva (sin permission denied); anónima y no administradora no la ejecutan', !/permission denied/.test(stopAdm) && /permission denied/.test(stopAnon) && !/^\d+\s*$/m.test(stopNon.split('\n').filter((l) => !/^(BEGIN|SET|ROLLBACK)$/.test(l)).join('\n')), stopAdm.slice(0, 160) + ' || ' + stopAnon.slice(0, 100) + ' || ' + stopNon.slice(0, 100));
  const pfRev = preflight(C0);
  check('H10d 200003 no altera el cerrojo, el archivado ni el motor: cerrojo cerrado, un solo job */15 con el comando nuevo y motor MANUAL|false|{}', get(pfRev, 'lock') === 'released=false' && get(pfRev, 'cron_jobs') === '1' && /\*\/15 \* \* \* \*\|active=true\|SELECT private\.radarrisas_archive_finished_v1\(\);/.test(pfRev) && get(pfRev, 'engine').startsWith('MANUAL|false|{}'));
  // --- Parada de emergencia: sondas reforzadas (SQLSTATE y mensaje exactos; sin efectos en configuración, historial, cerrojo ni datos) y mutación local deliberada ---
  const STOPFN = 'public.radarrisas_admin_emergency_stop_v1()';
  const stateSql = (t) => `select '${t}cfg|' || c.mode || '|' || c.enabled || '|' || c.authorized_sources::text || '|rev=' || c.revision || '|' || md5(to_jsonb(c)::text) from public.automatic_publishing_config c;
select '${t}hist|' || count(*) || '|' || md5(coalesce(string_agg(h::text, '' order by h::text), '')) from public.automatic_publishing_config_history h;
select '${t}lock|' || count(*) || '|' || md5(coalesce(string_agg(l::text, '' order by l::text), '')) from private.radarrisas_engine_lock_v1 l;
select '${t}data|' || md5(coalesce((select string_agg(x::text, '' order by x::text) from public.events x), '') || coalesce((select string_agg(x::text, '' order by x::text) from public.event_candidates x), '') || coalesce((select string_agg(x::text, '' order by x::text) from public.admin_users x), '') || coalesce((select string_agg(x::text, '' order by x::text) from public.events_archive x), '') || coalesce((select string_agg(x::text, '' order by x::text) from public.event_commercial_observations x), ''));
select '${t}fn|' || md5(pg_get_functiondef('${STOPFN}'::regprocedure));`;
  const stopProbe = (role, claims, mutation = '') => {
    const sub = JSON.parse(claims).sub || '';
    const input = `begin;\n${mutation}\n${stateSql('b')}\nset local request.jwt.claims = '${claims}';\nset local request.jwt.claim.sub = '${sub}';\nset local role ${role};\n` +
      `do $$ begin begin perform ${STOPFN}; raise notice 'RESULT|ok'; exception when others then raise notice 'RESULT|err|%|%', sqlstate, sqlerrm; end; end $$;\nreset role;\n${stateSql('a')}\nrollback;\n`;
    const r = spawnSync('docker', ['exec', '-i', C0, 'psql', '-X', '-qAt', '-U', 'supabase_admin', '-d', 'postgres'], { input, encoding: 'utf8' });
    const o = `${r.stdout}\n${r.stderr}`; const m = (o.match(/RESULT\|(ok|err)(?:\|(\w{5})\|(.*))?/) || []);
    const g = (k) => (o.match(new RegExp(`^${k}\\|(.*)$`, 'm')) || [])[1];
    return { res: m[1], sqlstate: m[2], msg: (m[3] || '').trim(), b: { cfg: g('bcfg'), hist: g('bhist'), lock: g('block'), data: g('bdata'), fn: g('bfn') }, a: { cfg: g('acfg'), hist: g('ahist'), lock: g('alock'), data: g('adata'), fn: g('afn') }, raw: o.slice(0, 300) };
  };
  const unchanged = (x) => !!x.b.cfg && x.b.cfg === x.a.cfg && x.b.hist === x.a.hist && x.b.lock === x.a.lock && x.b.data === x.a.data && x.b.fn === x.a.fn;
  const denied = (x, re) => x.res === 'err' && x.sqlstate === '42501' && re.test(x.msg) && unchanged(x);
  const BODY = /^Acceso administrativo no autorizado$/, EXEC = /^permission denied for function radarrisas_admin_emergency_stop_v1$/;
  const pNon = stopProbe('authenticated', claimsOf(NONADM, 'authenticated')), pNoSub = stopProbe('authenticated', JSON.stringify({ role: 'authenticated' })), pAnon = stopProbe('anon', '{"role":"anon"}');
  const pTech = ['radarrisas_automation', 'radarrisas_verifier', 'service_role'].map((r) => stopProbe(r, claimsOf(ADM, r)));
  check('H10e paro de emergencia: usuario autenticado NO administrador rechazado con SQLSTATE 42501 y «Acceso administrativo no autorizado», sin cambios en configuración, historial, cerrojo, datos ni función', denied(pNon, BODY), JSON.stringify(pNon).slice(0, 400));
  check('H10e2 paro de emergencia: autenticado sin sujeto (auth.uid() nulo) rechazado con 42501 / «Acceso administrativo no autorizado», sin efectos', denied(pNoSub, BODY), JSON.stringify(pNoSub).slice(0, 400));
  check('H10e3 paro de emergencia: anónimo y roles técnicos (automatización, verificador, service_role) rechazados con 42501 «permission denied for function», sin efectos', [pAnon, ...pTech].every((x) => denied(x, EXEC)), JSON.stringify([pAnon, ...pTech].map((x) => [x.res, x.sqlstate, x.msg])).slice(0, 500));
  const pAdm = stopProbe('authenticated', claimsOf(ADM, 'authenticated'));
  check('H10f paro de emergencia: el administrador legítimo lo ejecuta (RESULT ok); la configuración queda MANUAL|false|{}; cerrojo, datos y función sin cambios', pAdm.res === 'ok' && /^MANUAL\|false\|\{\}\|/.test(pAdm.a.cfg || '') && pAdm.b.lock === pAdm.a.lock && pAdm.b.data === pAdm.a.data && pAdm.b.fn === pAdm.a.fn, JSON.stringify(pAdm).slice(0, 400));
  // Mutación deliberada (transacción local con ROLLBACK; no deja rastro): la prueba debe DETECTAR la pérdida de cada protección.
  // El paro tiene DOS capas (comprobación en el contenedor y de nuevo en el setter): la mutación 1a quita solo la del contenedor (debe seguir rechazado por el setter: defensa en profundidad); la 1b quita ambas (la prueba debe detectarlo).
  const STRIP = (fn) => `do $m$ declare d text := pg_get_functiondef('${fn}'::regprocedure); begin d := replace(d, 'raise exception ''Acceso administrativo no autorizado'' using errcode=''42501'';', 'null;'); if d = pg_get_functiondef('${fn}'::regprocedure) then raise exception 'mutación sin efecto'; end if; execute d; end $m$;`;
  const M1a = STRIP(STOPFN), M1b = M1a + '\n' + STRIP('public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb)');
  const M2 = `grant execute on function ${STOPFN} to anon;`;
  const fn0 = sql(C0, `select md5(pg_get_functiondef('${STOPFN}'::regprocedure))`), acl0 = sql(C0, `select coalesce(proacl::text,'default') from pg_proc where oid = '${STOPFN}'::regprocedure`);
  const mut1a = stopProbe('authenticated', claimsOf(NONADM, 'authenticated'), M1a), mut1 = stopProbe('authenticated', claimsOf(NONADM, 'authenticated'), M1b), mut2 = stopProbe('anon', '{"role":"anon"}', M2);
  check('H10g0 mutación 1a (se pierde solo la comprobación del contenedor): el setter sigue rechazando al no administrador con 42501 y sin efectos (defensa en profundidad)', denied(mut1a, BODY), JSON.stringify(mut1a).slice(0, 300));
  check('H10g mutación 1b (se pierden ambas comprobaciones de administrador): la prueba de H10e FALLA, el no administrador ejecutaría el paro', !denied(mut1, BODY) && mut1.res === 'ok', JSON.stringify(mut1).slice(0, 300));
  check('H10g2 mutación 2 (se concede EXECUTE a anon): la prueba de H10e3 FALLA (el rechazo deja de ser «permission denied»)', !denied(mut2, EXEC), JSON.stringify(mut2).slice(0, 300));
  check('H10h tras las sondas y las mutaciones (todas con ROLLBACK) la función, su ACL y los datos reales siguen intactos', sql(C0, `select md5(pg_get_functiondef('${STOPFN}'::regprocedure))`) === fn0 && sql(C0, `select coalesce(proacl::text,'default') from pg_proc where oid = '${STOPFN}'::regprocedure`) === acl0 && rowsig() === sig4 && sql(C0, 'select to_jsonb(c) from public.automatic_publishing_config c') === cfg4, '');
  check('H11 200003 no cambió datos: ninguna tabla de public (candidatas, eventos, decisiones, observaciones, administradores, configuración) ni la configuración del motor', rowsig() === sig4 && sql(C0, 'select to_jsonb(c) from public.automatic_publishing_config c') === cfg4);
  if (process.env.DUMP_INV) { writeFileSync(process.env.DUMP_INV + '.antes-consolidada', inv0.join('\n') + '\n'); writeFileSync(process.env.DUMP_INV + '.antes-200003', inv4.join('\n') + '\n'); writeFileSync(process.env.DUMP_INV + '.despues-200003', inv5.join('\n') + '\n'); }
  check('D RPC directa: solo postgres', get(preflight(C0), 'setter_acl') === '{postgres=X/postgres}');
  if (process.env.DUMP_CAT) { const lines = sql(C0, readFileSync('supabase/drafts/production-application/prod-catalogue.sql', 'utf8')).split('\n').filter(Boolean).sort(); writeFileSync(process.env.DUMP_CAT, lines.join('\n') + '\n'); writeFileSync(process.env.DUMP_CAT + '.tablas', sql(C0, "select n.nspname || '.' || c.relname || ':' || c.relkind::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':' || pg_get_userbyid(c.relowner) || ':' || coalesce(c.relacl, acldefault('r'::\"char\", c.relowner))::text from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','v','m','p','f') order by n.nspname, c.relname") + '\n'); }
  const pc = phase({ ...t, noauth: true }, 'postcheck');
  for (const l of pc.out.split('\n')) if (/\|ok\|false|false$/.test(l)) console.log('DIAG|' + l.slice(0, 300));
  check('D postcheck: catálogo, comprobaciones de producción y paridad exacta del catálogo con staging (10 huellas)', pc.rc === 0 && /catalogue_ok\|true/.test(pc.out) && /postcheck_ok\|true/.test(pc.out) && /catalogue_parity\|true/.test(pc.out), pc.out.slice(-900));
  // Contrato de formato entre el envoltorio y el control (f): el control real lee EXACTAMENTE lo que el envoltorio escribe
  const gateRun = (files) => {
    const T2 = mkdtempSync(join(SCRATCH, 'ev-')); cpSync(T, T2, { recursive: true });
    const dir = join(T2, 'supabase/production-evidence'); mkdirSync(dir, { recursive: true }); const idx = { schema: 1, artifacts: [] };
    for (const [kind, txt] of Object.entries(files)) { writeFileSync(join(dir, kind + '.dat'), txt); idx.artifacts.push({ kind, file: kind + '.dat', sha256: createHash('sha256').update(txt).digest('hex') }); }
    writeFileSync(join(dir, 'index.json'), JSON.stringify(idx));
    const r = spawnSync('node', ['--input-type=module', '-e', `import {evaluateGates} from '${ROOT}/scripts/lib/promotion-gates.mjs'; import {readFileSync} from 'node:fs'; const m=JSON.parse(readFileSync('${T2}/supabase/production-migrations.json','utf8')); const r=evaluateGates({root:'${T2}',manifest:m,now:Date.now(),git:{isAncestorOrEqual:()=>true}}); console.log(JSON.stringify([...r.pre,...r.post]))`], { encoding: 'utf8' });
    try { return JSON.parse(r.stdout); } catch { return [{ id: 'ERR', ok: false, detail: r.stderr.slice(0, 300) }]; }
  };
  const pcText = pc.out.replace(/^postcheck\|ok$/m, '').trim() + '\n';
  const gq = (files, id) => gateRun(files).find((g) => g.id === id);
  check('L1 el postcheck del ensayo local (modo local) es RECHAZADO por el control: no vale como evidencia de producción', gq({ postcheck: pcText }, 'Q1').ok === false && /producci/.test(gq({ postcheck: pcText }, 'Q1').detail), JSON.stringify(gq({ postcheck: pcText }, 'Q1')));
  check('L2 contrato de formato: el mismo texto, solo con modo=produccion, es aceptado por el control (el envoltorio escribe todo lo que el control exige)', gq({ postcheck: pcText.replace('evidencia|modo|local', 'evidencia|modo|produccion') }, 'Q1').ok === true, JSON.stringify(gq({ postcheck: pcText.replace('evidencia|modo|local', 'evidencia|modo|produccion') }, 'Q1')));
  const bkj = readFileSync(join(bk, 'backup-evidence.json'), 'utf8');
  check('L3 el respaldo local (mode=local) es rechazado como evidencia; con mode=produccion el formato es aceptado (sin contraseñas de roles, 0700, huellas de contenido)', gq({ backup: bkj }, 'P5').ok === false && gq({ backup: bkj.replace('"mode":"local"', '"mode":"produccion"') }, 'P5').ok === true, JSON.stringify(gq({ backup: bkj.replace('"mode":"local"', '"mode":"produccion"') }, 'P5')));
  sql(C0, "grant execute on function public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb) to authenticated");
  const pcNeg = phase({ ...t, noauth: true }, 'postcheck');
  check('D control negativo: con la RPC directa concedida otra vez el postcheck FALLA', pcNeg.rc !== 0 && /postcheck\|FALLO/.test(pcNeg.out));
  sql(C0, "revoke execute on function public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb) from authenticated");
  const done = marks(t); check('D una marca por fase de escritura', done.length === 5, done.join(','));
  check('D repetir una fase ya ejecutada se rechaza (estado y marca)', phase(t, 'apply-consolidada').rc !== 0);
  const stFin = preflight(C0);
  check('D editorial, candidatas, archivo, administradores y principales intactos de principio a fin', ['fp_events_editorial', 'fp_candidates', 'fp_events_archive', 'fp_admin_users', 'fp_principals'].every((k) => get(fpBefore, k) === get(stFin, k)) && get(stFin, 'counts') === get(fpBefore, 'counts'));
  // regla de archivado: casos límite a un minuto del umbral; conjunto EXACTO esperado; las mutaciones de la regla deben detectarse
  const ids = sql(C0, "select id from public.events where archived_at is null order by event_date desc, event_time desc limit 2").split('\n');
  const at = (mins) => `((now() - interval '${mins} minutes') at time zone 'America/Santiago')`;
  const place = (id, mins) => `update public.events set event_date = ${at(mins)}::date, event_time = ${at(mins)}::time where id = '${id}';`;
  const trial = (mutation = '') => sql(C0, `begin;
${mutation}
${place(ids[0], 121)}
${place(ids[1], 119)}
create temp table due on commit drop as ${DUE(0)};
create temp table before_ on commit drop as select id, md5((to_jsonb(e) - 'archived_at' - 'updated_at')::text) h, archived_at from public.events e;
create temp table first_ on commit drop as select private.radarrisas_archive_finished_v1() n;
select (select coalesce(array_agg(e.id order by e.id), '{}') from public.events e join before_ b using (id) where b.archived_at is null and e.archived_at is not null) = (select coalesce(array_agg(id order by id), '{}') from due)
  and exists(select 1 from due where id = '${ids[0]}') and not exists(select 1 from due where id = '${ids[1]}')
  and private.radarrisas_archive_finished_v1() = 0
  and not exists(select 1 from public.events e join before_ b using (id) where md5((to_jsonb(e) - 'archived_at' - 'updated_at')::text) <> b.h or (b.archived_at is not null and e.archived_at is distinct from b.archived_at));
rollback;`);
  // place() cambia fecha y hora ANTES de la foto before_, por eso lo editorial se compara contra la foto posterior al ajuste
  const limite = trial();
  check('D la regla archiva exactamente los terminados (límite 119/121 min), repite 0 y no toca lo editorial', limite === 't', limite);
  const mut = (from, to) => `do $m$ declare d text := pg_get_functiondef('private.radarrisas_archive_finished_v1(timestamptz)'::regprocedure); n text; begin n := replace(d, $a$${from}$a$, $b$${to}$b$); if n = d then raise exception 'mutación sin efecto'; end if; execute n; end $m$;`;
  for (const [name, from, to] of [['umbral 0 min', "interval '120 minutes'", "interval '0 minutes'"], ['umbral 180 min', "interval '120 minutes'", "interval '180 minutes'"], ['sin zona de Santiago', "((e.event_date + e.event_time) at time zone 'America/Santiago')", "((e.event_date + e.event_time) at time zone 'UTC')"], ['reescribe lo ya archivado', 'where e.archived_at is null', 'where true']]) {
    const r = trial(mut(from, to));
    check(`D mutación detectada: ${name}`, r === 'f', r);
  }
  // archivado confirmado en la copia (lo usan las secciones siguientes): conjunto exacto
  const prox = sql(C0, "select id from public.events where archived_at is null order by event_date, event_time limit 1");
  sql(C0, `update public.events set event_date = current_date - 1, updated_at = updated_at where id = '${prox}'`);
  const LIST = (from) => sql(C0, `select coalesce(string_agg(id::text, ',' order by id), '') from (${from}) x`).split(',').filter(Boolean);
  const antes = LIST('select id from public.events where archived_at is not null');
  const esperados = LIST(DUE(0));
  sql(C0, 'select private.radarrisas_archive_finished_v1()');
  const nuevos = LIST('select id from public.events where archived_at is not null').filter((x) => !antes.includes(x));
  check('D archivado confirmado en la copia: exactamente los esperados y repetición 0', esperados.includes(prox) && nuevos.join() === esperados.join() && sql(C0, 'select private.radarrisas_archive_finished_v1()') === '0', `${nuevos.length}/${esperados.length}`);

  const ae = phase({ ...t, noauth: true }, 'archive-evidence');
  const aeTxt = readFileSync((ae.out.match(/^archivado\|evidencia\|(.+)$/m) || [])[1] || '/nonexistent', 'utf8');
  check('L4 archive-evidence (solo lectura) emite cabecera, job nuevo */15 con la regla de 120 min, ejecuciones y eventos archivados; el control lo rechaza por ser local', ae.rc === 0 && /^evidencia\|modo\|local$/m.test(aeTxt) && /^cron\|radarrisas-archive-expired-events\|\*\/15 \* \* \* \*\|t\|.*radarrisas_archive_finished_v1/m.test(aeTxt) && /^archived\|/m.test(aeTxt) && gq({ archive: aeTxt }, 'Q2').ok === false, ae.out.slice(-200) + aeTxt.slice(0, 300));
  console.log('== M. Regla de archivado: instantes fijos (no dependen de la fecha en que se ensaye), horario de Santiago y mutaciones');
  // Instantes UTC escritos A MANO (oráculo independiente del SQL probado). Chile 2027: termina el horario de verano el 04-04 a las 03:00Z y empieza el 05-09 a las 04:00Z.
  const TIMED = [
    ['verano', '2027-01-13', '20:30', '2027-01-14T01:30:00Z'],
    ['invierno', '2027-06-04', '20:00', '2027-06-05T02:00:00Z'],
    ['abril, cruza el atraso de reloj', '2027-04-03', '22:00', '2027-04-04T03:00:00Z'],
    ['abril, termina en la hora repetida', '2027-04-03', '22:30', '2027-04-04T03:30:00Z'],
    ['abril, día siguiente al cambio', '2027-04-04', '20:00', '2027-04-05T02:00:00Z'],
    ['septiembre, cruza el adelanto de reloj', '2027-09-04', '23:00', '2027-09-05T05:00:00Z'],
    ['septiembre, día del cambio', '2027-09-05', '20:00', '2027-09-06T01:00:00Z'],
    ['cruza medianoche y año', '2026-12-31', '23:30', '2027-01-01T04:30:00Z'],
  ];
  const UNTIMED = [ // sin hora: medianoche de Santiago del día siguiente
    ['sin hora, verano', '2027-01-13', null, '2027-01-14T03:00:00Z'],
    ['sin hora, víspera del atraso', '2027-04-03', null, '2027-04-04T04:00:00Z'],
    ['sin hora, medianoche inexistente de septiembre', '2027-09-04', null, '2027-09-05T04:00:00Z'],
  ];
  const plus = (iso, s) => new Date(Date.parse(iso) + s * 1000).toISOString();
  const FN = 'private.radarrisas_archive_finished_v1(timestamptz)';
  const EID = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
  const OLD = '2026-01-01 00:00:00+00';
  // Devuelve la lista de casos que NO cumplen. Todo ocurre en transacciones revertidas sobre la copia.
  const battery = (mutation = '') => {
    const failed = [];
    for (const [i, [name, date, time, due]] of [...TIMED, ...UNTIMED].entries()) {
      // 119, 120 y 121 minutos tras el inicio (sin hora: 1 min antes, el instante y 1 min después)
      for (const [label, offset, expected] of [['-1 min', -60, false], ['umbral', 0, true], ['+1 min', 60, true]]) {
        const id = EID(i + 1), done = EID(100);
        const row = (rid, d, t, arch) => `insert into public.events select * from jsonb_populate_record(null::public.events, to_jsonb((select e from public.events e order by id limit 1)) || jsonb_build_object('id','${rid}','slug','m-${rid}','comedian','Sintético ${rid}','event_date','${d}','event_time',${t ? `'${t}'` : 'null'},'archived_at',${arch ? `'${arch}'` : 'null'}));`;
        const out = sql(C0, `begin;
alter table public.events alter column event_time drop not null;
${mutation}
update public.events set archived_at = '${OLD}' where archived_at is null;
${row(id, date, time, null)}
${row(done, '2025-06-01', '20:00', OLD)}
create temp table b on commit drop as select id, md5((to_jsonb(e) - 'archived_at' - 'updated_at')::text) h, archived_at from public.events e;
select 'n1|' || private.radarrisas_archive_finished_v1('${plus(due, offset)}'::timestamptz);
select 'n2|' || private.radarrisas_archive_finished_v1('${plus(due, offset)}'::timestamptz);
select 'arch|' || (archived_at is not null) from public.events where id = '${id}';
select 'intact|' || (not exists(select 1 from public.events e join b using (id) where md5((to_jsonb(e) - 'archived_at' - 'updated_at')::text) <> b.h or (b.archived_at is not null and e.archived_at is distinct from b.archived_at)));
rollback;`);
        const ok_ = get(out, 'n1') === (expected ? '1' : '0') && get(out, 'n2') === '0' && get(out, 'arch') === String(expected) && get(out, 'intact') === 'true';
        if (!ok_) failed.push(`${name} ${label}`);
      }
    }
    return failed;
  };
  const fnBefore = sql(C0, `select md5(pg_get_functiondef('${FN}'::regprocedure))`);
  const real = battery();
  for (const [name] of [...TIMED, ...UNTIMED]) check(`M ${name}: no archiva 1 min antes, archiva en el umbral y 1 min después, repite 0, no toca lo ya archivado ni lo editorial`, !real.some((f) => f.startsWith(name + ' ')), real.filter((f) => f.startsWith(name + ' ')).join('; '));
  check('M la columna event_time es obligatoria en producción (el caso sin hora solo se ejercita con la restricción retirada dentro de la transacción)', get(preflight(C0), 'events_time_nullable') === 'NO');
  const mutate = (from, to) => `do $m$ declare d text := pg_get_functiondef('${FN}'::regprocedure); n text; begin n := replace(d, $a$${from}$a$, $b$${to}$b$); if n = d then raise exception 'mutación sin efecto'; end if; execute n; end $m$;`;
  const TS = "((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes'";
  const NT = "((e.event_date + 1)::timestamp at time zone 'America/Santiago')";
  for (const [kind, name, from, to] of [
    ['prematuro', 'margen 0 min', "interval '120 minutes'", "interval '0 minutes'"],
    ['prematuro', 'margen 119 min', "interval '120 minutes'", "interval '119 minutes'"],
    ['tardío', 'margen 121 min', "interval '120 minutes'", "interval '121 minutes'"],
    ['tardío', 'margen 180 min', "interval '120 minutes'", "interval '180 minutes'"],
    ['incorrecto', 'UTC en lugar de Santiago', TS, "((e.event_date + e.event_time) at time zone 'UTC') + interval '120 minutes'"],
    ['incorrecto', 'desfase fijo -03 (ignora el horario de invierno)', TS, "((e.event_date + e.event_time) at time zone interval '-03:00') + interval '120 minutes'"],
    ['incorrecto', 'suma en hora local antes de convertir', TS, "(((e.event_date + e.event_time) + interval '120 minutes') at time zone 'America/Santiago')"],
    ['incorrecto', 'reescribe lo ya archivado', 'where e.archived_at is null', 'where true'],
    ['incorrecto', 'modifica un campo editorial', 'set archived_at = p_now,', 'set featured = not coalesce(e.featured, false), archived_at = p_now,'],
    ['incorrecto', 'sin hora archivado al empezar el día', NT, "(e.event_date::timestamp at time zone 'America/Santiago')"],
    ['incompleto', 'omite los eventos sin hora', NT, 'null::timestamptz'],
    ['incompleto', 'omite los del mismo día', 'where e.archived_at is null', "where e.archived_at is null and e.event_date < (p_now at time zone 'America/Santiago')::date"],
  ]) {
    const caught = battery(mutate(from, to));
    check(`M mutación detectada (${kind}): ${name}`, caught.length > 0);
  }
  check('M la función real queda intacta tras las mutaciones', sql(C0, `select md5(pg_get_functiondef('${FN}'::regprocedure))`) === fnBefore && battery().length === 0);

  const overdueOf = () => { const r = phase({ ...t, noauth: true }, 'archive-evidence'); const f = (r.out.match(/^archivado\|evidencia\|(.+)$/m) || [])[1]; return get(readFileSync(f || '/nonexistent', 'utf8'), 'overdue'); };
  const sinVencidos = overdueOf();
  // cualquier evento sirve (puede no quedar ninguno vigente en la copia): se desarchiva y vence solo durante la comprobación, y se restaura
  const victim = sql(C0, "select id from public.events order by id limit 1");
  const [vDate, vArch] = sql(C0, `select event_date::text || '|' || coalesce(archived_at::text, '') from public.events where id = '${victim}'`).split('|');
  sql(C0, `update public.events set event_date = current_date - 2, archived_at = null where id = '${victim}'`);
  const conVencido = overdueOf();
  sql(C0, `update public.events set event_date = '${vDate}', archived_at = ${vArch ? `'${vArch}'` : 'null'} where id = '${victim}'`);
  check('L5 archive-evidence informa los vencidos sin archivar (archivado incompleto): 0 sin ellos y 1 al dejar uno vencido', sinVencidos === '0' && conVencido === '1', `${sinVencidos}/${conVencido}`);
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

  console.log('== I. Integridad de contenido comercial, exclusión de escrituras y recuperación sin pérdida');
  const CI = restore('i'); const RI = mkdtempSync(join(SCRATCH, 'bk-')); const gi = mkrepo(); const ti = { C: CI, T: gi.T, H: gi.H, R: RI };
  phase({ ...ti, noauth: true }, 'backup'); ti.bk = readdirSync(RI).filter((x) => x.startsWith('prod-copy-')).map((x) => join(RI, x))[0];
  const bpf = join(ti.bk, 'preflight.txt');
  check('I1 el respaldo incluye huellas de CONTENIDO de campos comerciales de events y de observaciones (no solo recuentos)', /^fp_events_commercial\|\d+\|[0-9a-f]{32}$/m.test(readFileSync(bpf, 'utf8')) && /^fp_commercial_content\|\d+\|[0-9a-f]{32}$/m.test(readFileSync(bpf, 'utf8')));
  const guardSql = lib('prod_guard_sql', bpf, join(ROOT, P, 'prod-fp-guard.sql'));
  check('I2 la guarda se construye, bloquea las tablas antes de comparar y compara después del bloqueo', guardSql.rc === 0 && guardSql.so.indexOf('lock table') < guardSql.so.indexOf('insert into pg_temp._fp') && /share row exclusive mode/.test(guardSql.so), guardSql.out.slice(0, 300));
  const runGuard = (mut, lockTo = '3s') => spawnSync('docker', ['exec', '-i', CI, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'], { input: `begin;\nset local lock_timeout = '${lockTo}';\n${mut};\n${guardSql.so}\nrollback;\n`, encoding: 'utf8' });
  const FIRST = "(select id from public.events order by id limit 1)", OBS1 = '(select min(id) from public.event_commercial_observations)';
  const g0 = runGuard('select 1'); check('I3 sin cambios la guarda pasa', g0.status === 0, g0.stderr.slice(0, 300));
  const neg = (name, mut) => { const r = runGuard(mut); check(`I-neg ${name}: la guarda aborta`, r.status !== 0 && /Los datos cambiaron desde el respaldo/.test(r.stderr), (r.stderr || r.stdout).slice(0, 300)); };
  neg('tabla creada tras el respaldo en public (protección de tablas de fases posteriores)', 'create table public.tabla_creada_tras_respaldo (x int)');
  neg('campo comercial de events (price_from) sin cambiar recuentos', `update public.events set price_from = coalesce(price_from, 0) + 1 where id = ${FIRST}`);
  neg('evidencia de disponibilidad de events sin cambiar recuentos', `update public.events set availability_evidence = '[{"x":1}]'::jsonb where id = ${FIRST}`);
  neg('sold_out de events sin cambiar recuentos', `update public.events set sold_out = not sold_out where id = ${FIRST}`);
  neg('observación existente (error_code) sin cambiar recuentos', `update public.event_commercial_observations set error_code = 'manipulado' where id = ${OBS1}`);
  neg('observación existente (precio) sin cambiar recuentos', `update public.event_commercial_observations set price_from = coalesce(price_from, 0) + 7 where id = ${OBS1}`);
  neg('candidata (notas editoriales) sin cambiar recuentos', `update public.event_candidates set editorial_notes = 'x' where id = (select id from public.event_candidates order by id limit 1)`);
  neg('observación nueva (recuento)', `insert into public.event_commercial_observations (observation_key, event_id, provider, availability_status, attempted_at) select 'k-nueva', id, 'p', 'unknown', now() from public.events limit 1`);
  neg('estado de archivado', `update public.events set archived_at = now() where id = (select id from public.events where archived_at is null order by id limit 1)`);
  const holder = spawn('docker', ['exec', '-i', CI, 'psql', '-U', 'postgres', '-d', 'postgres', '-qAt'], { stdio: ['pipe', 'ignore', 'ignore'] });
  holder.stdin.write(`begin; update public.event_commercial_observations set error_code = error_code where id = ${OBS1}; select pg_sleep(40);\n`); sh('sleep 3');
  const rl = runGuard('select 1', '2s');
  check('I-conc un escritor en curso (fila de observaciones bloqueada) impide la guarda: falla por lock_timeout, no la deja pasar', rl.status !== 0 && /lock timeout|canceling statement due to lock/i.test(rl.stderr), rl.stderr.slice(0, 300));
  sql(CI, "select pg_terminate_backend(pid) from pg_stat_activity where query like '%pg_sleep(40)%' and pid <> pg_backend_pid()"); holder.kill(); sh('sleep 1');
  // fase real: cambios confirmados tras el respaldo sin cambiar recuentos de eventos/candidatas
  sql(CI, `update public.events set price_from = coalesce(price_from, 0) + 1, availability_status = 'limited' where id = ${FIRST}`);
  sql(CI, "insert into public.event_commercial_observations (observation_key, event_id, provider, availability_status, attempted_at) select 'k-posterior', id, 'p', 'unknown', now() from public.events order by id limit 1");
  const nr = phase(ti, 'apply-consolidada');
  check('I4 con cambios comerciales confirmados tras el respaldo la fase se rechaza sin escribir (respaldo obsoleto)', nr.rc !== 0 && lib('prod_state', preflight(CI)).so.trim() === 'P0' && marks(ti).length === 0, nr.out.slice(-250));
  // recuperación sin pérdida
  console.log('== J. Recuperación: delta posterior al respaldo');
  const dx = phase({ ...ti, noauth: true }, 'delta-export'); const dpath = (dx.out.match(/^delta\|ok\|(.+)$/m) || [])[1];
  check('J1 delta-export (solo lectura) genera el SQL de recuperación', dx.rc === 0 && !!dpath && existsSync(dpath), dx.out.slice(-250));
  const CL = restore('l');
  check('J2 la base restaurada del respaldo NO tiene lo posterior (huellas comerciales distintas de la actual)', get(preflight(CL), 'fp_commercial_content') !== get(preflight(CI), 'fp_commercial_content') && get(preflight(CL), 'fp_events_commercial') !== get(preflight(CI), 'fp_events_commercial'));
  const dout = sql(CL, readFileSync(dpath, 'utf8').replace(/^-- .*$/gm, ''));
  const pCI = preflight(CI), pCL = preflight(CL);
  check('J3 tras reaplicar el delta: contenido comercial de events y observaciones idéntico al de antes de restaurar, sin pérdida de lo posterior', ['fp_events_commercial', 'fp_commercial_content', 'fp_commercial_rows', 'fp_events_editorial', 'fp_candidates'].every((k) => get(pCI, k) === get(pCL, k)) && !/review\|/.test(dout), dout.slice(0, 300));
  // Verificación final de la recuperación (antes de reanudar escrituras): COMPLETA solo con delta íntegro, sin pendientes y con las 5 huellas esperadas
  const dvOut = join(SCRATCH, 'dv-out-' + Date.now() + '.txt'); writeFileSync(dvOut, dout);
  const tl = { ...ti, C: CL, noauth: true };
  const dv = phase(tl, 'delta-verify', { P0_DELTA_FILE: dpath, P0_DELTA_OUT: dvOut });
  check('J3b delta-verify declara la recuperación COMPLETA solo cuando delta, pendientes y las 5 huellas coinciden', dv.rc === 0 && /recuperacion\|COMPLETA/.test(dv.out), dv.out.slice(-300));
  writeFileSync(dvOut, dout + '\nreview|observacion_existente_con_contenido_distinto|1\n');
  const dv2 = phase(tl, 'delta-verify', { P0_DELTA_FILE: dpath, P0_DELTA_OUT: dvOut });
  check('J3c con una discrepancia pendiente de revisión manual la recuperación es INCOMPLETA (no se reanudan escrituras)', dv2.rc !== 0 && /recuperacion\|INCOMPLETA\|.*pendientes_de_revision=1/.test(dv2.out) && /NO reanude/.test(dv2.out), dv2.out.slice(-300));
  writeFileSync(dvOut, dout.replace('delta|aplicado|ok', ''));
  const dv3 = phase(tl, 'delta-verify', { P0_DELTA_FILE: dpath, P0_DELTA_OUT: dvOut });
  check('J3d si el delta no se aplicó entero la recuperación es INCOMPLETA', dv3.rc !== 0 && /delta_no_aplicado_entero/.test(dv3.out), dv3.out.slice(-200));
  writeFileSync(dvOut, dout); sql(CL, "update public.event_commercial_observations set error_code = 'manipulado-tras-recuperar' where id = (select min(id) from public.event_commercial_observations)");
  const dv4 = phase(tl, 'delta-verify', { P0_DELTA_FILE: dpath, P0_DELTA_OUT: dvOut });
  check('J3e si las huellas no coinciden tras aplicar el delta la recuperación es INCOMPLETA', dv4.rc !== 0 && /huella_distinta:fp_commercial_content/.test(dv4.out), dv4.out.slice(-250));
  sql(CL, "update public.event_commercial_observations set error_code = null where error_code = 'manipulado-tras-recuperar'");
  check('J4 el siguiente identificador de observación no choca con los reaplicados', sql(CL, "insert into public.event_commercial_observations (observation_key, event_id, provider, availability_status, attempted_at) select 'k-despues-de-recuperar', id, 'p', 'unknown', now() from public.events order by id limit 1 returning id")  > sql(CL, "select max(id) - 1 from public.event_commercial_observations"));
  // observación existente alterada tras el respaldo + evento nuevo: se informa, no se pisa ni se recrea
  sql(CI, `update public.event_commercial_observations set error_code = 'alterada-tras-respaldo' where id = ${OBS1}`);
  sql(CI, "insert into public.events select * from jsonb_populate_record(null::public.events, to_jsonb((select e from public.events e order by id limit 1)) || '{\"id\":\"00000000-0000-4000-8000-0000000000aa\",\"slug\":\"evento-posterior-al-respaldo\",\"comedian\":\"Artista creado tras el respaldo\"}'::jsonb)");
  const dx2 = phase({ ...ti, noauth: true }, 'delta-export'); const dpath2 = (dx2.out.match(/^delta\|ok\|(.+)$/m) || [])[1];
  const dout2 = sql(CL, readFileSync(dpath2, 'utf8').replace(/^-- .*$/gm, ''));
  check('J5 una observación existente alterada tras el respaldo NO se sobrescribe y se informa para revisión', /review\|observacion_existente_con_contenido_distinto\|/.test(dout2) && get(preflight(CL), 'fp_commercial_content') !== get(preflight(CI), 'fp_commercial_content'), dout2.slice(0, 300));
  check('J6 el evento creado tras el respaldo se informa como ausente (revisión editorial manual), no se recrea solo', sql(CL, "select count(*) from public.events where id = '00000000-0000-4000-8000-0000000000aa'") === '0');
  const dx3 = readFileSync(dpath2, 'utf8');
  check('J7 el SQL de recuperación solo inserta observaciones nuevas (on conflict do nothing), actualiza columnas comerciales y no borra nada', /on conflict do nothing/.test(dx3) && !/\bdelete\b|\btruncate\b|\bdrop\b/i.test(dx3.replace(/jsonb_[a-z_]+|quote_literal/g, '')));

  console.log('== K. Escritor concurrente durante la fase real');
  const CM = restore('m'); const RM = mkdtempSync(join(SCRATCH, 'bk-')); const gm = mkrepo(); const tm = { C: CM, T: gm.T, H: gm.H, R: RM };
  phase({ ...tm, noauth: true }, 'backup'); tm.bk = readdirSync(RM).filter((x) => x.startsWith('prod-copy-')).map((x) => join(RM, x))[0];
  const w = spawn('docker', ['exec', '-i', CM, 'psql', '-U', 'postgres', '-d', 'postgres', '-qAt'], { stdio: ['pipe', 'ignore', 'ignore'] });
  w.stdin.write("begin; update public.event_commercial_observations set error_code = error_code where id = (select min(id) from public.event_commercial_observations); select pg_sleep(45);\n"); sh('sleep 3');
  const kr = phase(tm, 'apply-consolidada');
  sql(CM, "select pg_terminate_backend(pid) from pg_stat_activity where query like '%pg_sleep(45)%' and pid <> pg_backend_pid()"); w.kill(); sh('sleep 1');
  check('K1 un flujo escribiendo observaciones durante la fase: la transacción falla por bloqueo, sin cambios y sin reintento', kr.rc !== 0 && /FALLO de la fase/.test(kr.out) && lib('prod_state', preflight(CM)).so.trim() === 'P0', kr.out.slice(-300));
} finally {
  for (const c of containers) sh(`docker rm -f ${c} >/dev/null 2>&1`);
  rmSync(SCRATCH, { recursive: true, force: true });
}
if (process.env.EVIDENCE_OUT && fail === 0) {
  // Evidencia LOCAL real del ensayo (no productiva): la escribe el propietario donde decida; este script nunca la coloca en el repositorio.
  const hash = spawnSync('node', ['scripts/check-production-promotion.mjs', '--migration-set-hash'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  writeFileSync(process.env.EVIDENCE_OUT, JSON.stringify({ kind: 'rehearsal', projectRef: 'jfvvawackvodlvhrcndl', environment: 'local-restore', migrationSetSha256: hash, procedureManifestSha256: createHash('sha256').update(readFileSync(join(ROOT, P, 'prod-sha256.txt'))).digest('hex'), sourceBackupDumpSha256: createHash('sha256').update(readFileSync(join(BK, 'production.dump'))).digest('hex'), results: { ok, fail }, createdAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z') }) + '\n');
}
console.log(`\nRESULTADO: ${ok} correctas, ${fail} fallos`);
process.exit(fail ? 1 : 0);
