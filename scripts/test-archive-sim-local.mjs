// Ensayo LOCAL de la simulación revertida de archivado (supabase/drafts/staging-application/p0-archive-sim-*.{sql,sh}).
//   node scripts/test-archive-sim-local.mjs [--backup <dir>] [--json <salida>]
// Levanta un contenedor PostgreSQL de Supabase SIN red con la copia restaurada de staging y la cadena P0 completa (reutiliza
// p0-c1w-restore.sh), ejecuta los mismos archivos SQL que correría el propietario en staging y comprueba que la transacción nunca
// confirma, que las huellas no cambian, el caso feliz, los abortos seguros y la concurrencia. Nunca conecta con Supabase.
// Solo se destruye el contenedor que este script arranca.
import { spawnSync, spawn } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';

const root = new URL('../', import.meta.url).pathname;
const S = `${root}supabase/drafts/staging-application`;
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const backup = arg('--backup', `${homedir()}/RadarRisas-backups/staging/p0-respaldo-20261219-195249`);
const jsonOut = arg('--json', null);
const C = `radarrisas-sim-${randomUUID().slice(0, 8)}`;
const RUN = readFileSync(`${S}/p0-archive-sim-run.sql`, 'utf8');
const PLAN = readFileSync(`${S}/p0-archive-sim-plan.sql`, 'utf8');
const SNAP = readFileSync(`${S}/p0-snap-query.sql`, 'utf8');
const docker = (a, input) => spawnSync('docker', a, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
const psql = (sql, vars = {}) => docker(['exec', '-i', C, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`]), '-U', 'postgres', '-d', 'postgres'], sql);
const one = (sql) => { const r = psql(sql); if (r.status !== 0) throw new Error(`SQL falló: ${(r.stderr || '').slice(0, 600)}`); return r.stdout.trim(); };
const snap = () => one(SNAP.trim().replace(/;\s*$/, '') + ';');
const lib = (fn, ...args) => spawnSync('bash', ['-c', `source "${S}/p0-archive-sim-lib.sh"; ${fn} "$@"`, '_', ...args], { encoding: 'utf8' });
const stop = () => { docker(['rm', '-f', C]); };
process.on('SIGINT', () => { stop(); process.exit(130); });

const results = [];
const check = (name, cond, detail = '') => { results.push({ name, ok: !!cond, detail: String(detail).slice(0, 300) }); console.log(`${cond ? 'OK   ' : 'FALLO'} ${name}${cond ? '' : ` — ${String(detail).slice(0, 300)}`}`); };
// Copia de run.sql sin la compuerta de ventana del cron (la compuerta real se prueba aparte): solo para ensayar el resto en cualquier minuto.
const sinVentana = (t) => t.replace(/if \(extract\(minute from now\(\)\)::int % 15\) not between 2 and 12 then/, 'if false then');
const runWith = (sql, ref, n, md5) => psql(sql, { ref, expected_n: n, expected_md5: md5 });
const out = (r) => `${r.stdout || ''}${r.stderr || ''}`;

try {
  // 0. Entorno: restauración con la cadena P0 completa
  const rs = spawnSync('bash', [`${S}/p0-c1w-restore.sh`, backup, C], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  check('0 restauración con la cadena P0 (READY, 56 migraciones)', rs.status === 0 && /READY\|.*migraciones=56/.test(rs.stdout), rs.stderr || rs.stdout.slice(-300));
  if (rs.status !== 0) throw new Error('sin entorno');

  // 1. Plan (solo lectura)
  const fp0 = snap();
  const pr = psql(PLAN);
  check('1 plan: ejecuta en solo lectura y no cambia nada', pr.status === 0 && snap() === fp0, out(pr));
  const planTxt = pr.stdout;
  const pc = lib('sim_plan_check', planTxt);
  // el motor local conserva rev54 y el cerrojo; si el plan local no fuese válido se informa el motivo
  check('1b plan: validación (job, motor MANUAL rev54, cerrojo, 56 migraciones, ≥1 elegible, huella)', pc.stdout.trim() === 'OK', pc.stdout + planTxt);
  const f = (k) => lib('sim_plan_field', planTxt, k).stdout.trim();
  const REF = f('ref_utc'), N = f('elegibles_a_ref'), MD = f('ids_md5');
  check('1c plan: referencia = fin del primer evento + 60 s (2027-05-26T02:31:00Z), 1 elegible, 0 sin hora', REF === '2027-05-26T02:31:00Z' && N === '1' && f('sin_hora') === '0', `${REF} ${N} ${f('sin_hora')}`);
  const roErr = psql('begin read only; update public.events set updated_at = updated_at where false; insert into public.events (comedian, show, event_date, slug) values (\'x\',\'x\',\'2030-01-01\',\'x\');');
  check('1d plan: una escritura dentro de «read only» falla (25006)', roErr.status !== 0 && /read-only transaction/.test(out(roErr)), out(roErr));

  // 2. Caso feliz: transacción siempre abortada, huellas idénticas, evento aún sin archivar
  const happy = runWith(sinVentana(RUN), REF, N, MD);
  const v = lib('sim_verdict', String(happy.status), out(happy), N);
  check('2 run: psql termina CON error (la transacción siempre se aborta)', happy.status !== 0, out(happy));
  check('2b run: veredicto OK (esperados=1, antes_umbral=0, repetición=0, editorial/otras tablas intactas, 0 desarchivados, 0 futuros tocados)', v.stdout.startsWith('OK|SIM|OK|'), v.stdout + out(happy));
  check('2c run: huellas protegidas idénticas antes/después y el evento sigue sin archivar', snap() === fp0 && one(`select count(*) from public.events where archived_at is not null and updated_at > '2026-12-20'`) === '0', snap());
  // 3. Repetible (se revierte siempre)
  const again = runWith(sinVentana(RUN), REF, N, MD);
  check('3 run repetido: mismo resultado y mismas huellas (nada persistió)', lib('sim_verdict', String(again.status), out(again), N).stdout.startsWith('OK|') && snap() === fp0);

  // 4. Abortos seguros (sin cambios)
  const badMd = runWith(sinVentana(RUN), REF, N, '0'.repeat(32));
  check('4a huella de elegibles distinta → ABORTO, sin cambios', /SIM\|ABORTO\|la elegibilidad cambió/.test(out(badMd)) && lib('sim_verdict', String(badMd.status), out(badMd), N).status === 1 && snap() === fp0, out(badMd));
  const badN = runWith(sinVentana(RUN), REF, '2', MD);
  check('4b número de elegibles distinto → ABORTO, sin cambios', /SIM\|ABORTO\|la elegibilidad cambió/.test(out(badN)) && snap() === fp0);
  const past = runWith(sinVentana(RUN), '2026-12-20T00:00:00Z', N, MD);
  check('4c referencia no futura (≤ ahora+1 h) → ABORTO, sin cambios', /SIM\|ABORTO\|la referencia debe ser futura/.test(out(past)) && snap() === fp0);
  // compuerta de la ventana del cron con el archivo REAL: el resultado depende del minuto actual, y ambos caminos son seguros
  const minuto = Number(one('select extract(minute from now())::int'));
  const real = runWith(RUN, REF, N, MD);
  const dentro = (minuto % 15) >= 2 && (minuto % 15) <= 12;
  check(`4d compuerta del cron con el archivo real (minuto ${minuto}): ${dentro ? 'dentro → corre y aborta con SIM|OK' : 'fuera → ABORTO'}; sin cambios`,
    (dentro ? /SIM\|OK\|/.test(out(real)) : /SIM\|ABORTO\|dentro de ±2 min de un ciclo/.test(out(real))) && snap() === fp0, out(real).slice(0, 200));
  const ventana = [...Array(60).keys()].map((m) => lib('sim_window_ok', String(m)).status === 0 ? m : null).filter((m) => m !== null);
  check('4e sim_window_ok: permite exactamente los minutos 2–12 de cada cuarto de hora', ventana.length === 44 && ventana.every((m) => (m % 15) >= 2 && (m % 15) <= 12), ventana.join(','));
  const motor = one(`select mode||'|'||enabled::text||'|'||authorized_sources::text from public.automatic_publishing_config`);
  const eng = runWith(sinVentana(RUN).replace("mode = 'MANUAL'", "mode = 'HYBRID'"), REF, N, MD);   // simula un motor distinto sin tocar la configuración (protegida por el cerrojo)
  check('4f motor distinto de MANUAL|false|{} → ABORTO (la compuerta existe); el local está en MANUAL|false|{}', motor === 'MANUAL|false|{}' && /SIM\|ABORTO\|el motor no está/.test(out(eng)) && snap() === fp0, out(eng));

  // 5. Concurrencia
  //  5a una sesión mantiene bloqueada la fila del evento esperado → lock_timeout (3 s) y aborto sin cambios
  const target = one(`select id from public.events where archived_at is null order by event_date, event_time limit 1`);
  const holder = spawn('docker', ['exec', '-i', C, 'psql', '-X', '-qAt', '-U', 'postgres', '-d', 'postgres'], { stdio: ['pipe', 'ignore', 'ignore'] });
  holder.stdin.write(`begin; select id from public.events where id = '${target}' for update; select pg_sleep(12); rollback;\n`);
  await new Promise((r) => setTimeout(r, 1500));
  const t0 = Date.now(); const locked = runWith(sinVentana(RUN), REF, N, MD); const dt = (Date.now() - t0) / 1000;
  holder.stdin.end(); await new Promise((r) => holder.on('close', r));
  check(`5a fila bloqueada por otra sesión → aborto por lock_timeout en ~3 s (${dt.toFixed(1)} s), sin cambios`, /lock timeout|55P03/.test(out(locked)) && dt < 8 && snap() === fp0, out(locked).slice(0, 250));
  //  5b otra sesión confirma un cambio en la fila esperada DESPUÉS de la instantánea → 40001 y aborto sin cambios propios
  const slow = sinVentana(RUN).replace("  -- 3. ANTES del umbral", "  perform pg_sleep(4);\n  -- 3. ANTES del umbral");
  const slowRun = spawn('docker', ['exec', '-i', C, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-v', `ref=${REF}`, '-v', `expected_n=${N}`, '-v', `expected_md5=${MD}`, '-U', 'postgres', '-d', 'postgres'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let sout = ''; slowRun.stdout.on('data', (d) => { sout += d; }); slowRun.stderr.on('data', (d) => { sout += d; });
  slowRun.stdin.end(slow);
  await new Promise((r) => setTimeout(r, 1800));
  const before5b = one(`select md5(coalesce(string_agg((to_jsonb(e) - 'archived_at' - 'updated_at')::text, '|' order by e.id), '')) from public.events e`);
  one(`update public.events set show = show || ' ' where id = '${target}'`);   // cambio concurrente confirmado en el entorno LOCAL desechable
  await new Promise((r) => slowRun.on('close', r));
  check('5b cambio confirmado por otra sesión sobre la fila esperada → 40001 (serialización) y aborto', /could not serialize|40001/.test(sout), sout.slice(0, 300));
  check('5b-2 la simulación no dejó nada archivado (solo persiste el cambio de la otra sesión)', one(`select count(*) from public.events where archived_at is not null and updated_at > '2026-12-20'`) === '0' && one(`select count(*) from public.events where id='${target}' and archived_at is null`) === '1');
  one(`update public.events set show = btrim(show) where id = '${target}'`);
  void before5b;
  //  5c un ciclo del cron (now()) concurrente no interfiere: no hay elegibles reales y la simulación sigue siendo correcta
  const mid = sinVentana(RUN).replace("  -- 3. ANTES del umbral", "  perform pg_sleep(4);\n  -- 3. ANTES del umbral");
  const fp5 = snap();
  const run5 = spawn('docker', ['exec', '-i', C, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-v', `ref=${REF}`, '-v', `expected_n=${N}`, '-v', `expected_md5=${MD}`, '-U', 'postgres', '-d', 'postgres'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let o5 = ''; run5.stdout.on('data', (d) => { o5 += d; }); run5.stderr.on('data', (d) => { o5 += d; });
  run5.stdin.end(mid);
  await new Promise((r) => setTimeout(r, 1800));
  const cron = one('select private.radarrisas_archive_finished_v1()');
  await new Promise((r) => run5.on('close', r));
  check('5c ciclo del cron concurrente (archiva 0 reales): la simulación sigue OK y no persiste nada', cron === '0' && /SIM\|OK\|/.test(o5) && snap() === fp5, `${cron} ${o5.slice(0, 200)}`);

  // 6. Hora nula: events.event_time es NOT NULL (también en staging, comprobado en solo lectura el 2026-12-20), así que la rama «sin hora» de la
  //    regla es defensiva e inalcanzable con datos reales; su comportamiento lo ejerce test-archive-cron-local.mjs («sin hora (defensivo)»).
  check('6 hora nula: events.event_time es NOT NULL en la copia de staging (rama defensiva; sin eventos reales ni artificiales posibles)', one(`select is_nullable from information_schema.columns where table_schema='public' and table_name='events' and column_name='event_time'`) === 'NO');
  const nullInsert = psql(`insert into public.events (comedian, show, event_date, event_time, slug) values ('x','x','2030-01-01',null,'x')`);
  check('6b insertar un evento sin hora es rechazado por la base (23502), sin cambios', nullInsert.status !== 0 && /not-null constraint|23502/.test(out(nullInsert)) && snap() === fp0 || /B3:/.test(out(nullInsert)), out(nullInsert).slice(0, 200));

  // 7. Estática: no existe ruta de confirmación
  const sinComentarios = RUN.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  check('7a run.sql: sin COMMIT, SAVEPOINT, PREPARE TRANSACTION ni END', !/\b(commit|savepoint|prepare\s+transaction|rollback\s+to|release)\b/i.test(sinComentarios) && !/^\s*end\s*;/im.test(sinComentarios));
  check('7b run.sql: una sola BEGIN (REPEATABLE READ), lock_timeout, statement_timeout y siempre RAISE EXCEPTION al final del bloque', (sinComentarios.match(/\bbegin isolation level repeatable read;/gi) || []).length === 1 && /lock_timeout/.test(sinComentarios) && /statement_timeout/.test(sinComentarios) && /raise exception 'SIM\|OK\|/.test(sinComentarios));
  check('7c run.sql: solo invoca la función de archivado (sin DDL, sin otras escrituras)', !/\b(insert|delete|truncate|create|alter|drop|grant|revoke)\b/i.test(sinComentarios) && (sinComentarios.match(/private\.radarrisas_archive_finished_v1\(/g) || []).length >= 4);
  check('7d plan.sql: transacción de solo lectura y cierra con ROLLBACK', /begin read only;/.test(PLAN) && /rollback;\s*$/.test(PLAN.trim()) && !/\b(insert|update|delete|truncate|create|alter|drop|grant|revoke)\b/i.test(PLAN.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n')));

  // 9. ENVOLTORIO p0-archive-sim.sh de principio a fin (archivo REAL, common.sh REAL; solo se simulan por PATH `docker`, `gh` y `security`)
  //    El shim de docker redirige el psql «remoto» al contenedor local y REGISTRA cada invocación (destino incluido); jamás sale a la red.
  {
    const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
    const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sim-wrapper-')); const BIN = `${T}/bin`; const HOMEX = `${T}/home`; const LOG = `${T}/shim.log`; const ST = `${T}/state`;
    fs.mkdirSync(BIN); fs.mkdirSync(ST); fs.mkdirSync(`${HOMEX}/RadarRisas-backups/staging/c3-v1-20261206-160821`, { recursive: true });
    fs.copyFileSync(`${homedir()}/RadarRisas-backups/staging/c3-v1-20261206-160821/supabase-ca.crt`, `${HOMEX}/RadarRisas-backups/staging/c3-v1-20261206-160821/supabase-ca.crt`);
    // El envoltorio ahora toma common.sh de $HOME (antes, de una ruta absoluta): se copia el real al HOME simulado.
    fs.mkdirSync(`${HOMEX}/RadarRisas-backups/staging/d5-scripts`, { recursive: true });
    fs.copyFileSync(`${homedir()}/RadarRisas-backups/staging/d5-scripts/common.sh`, `${HOMEX}/RadarRisas-backups/staging/d5-scripts/common.sh`);
    const REALDOCKER = spawnSync('bash', ['-c', 'command -v docker'], { encoding: 'utf8' }).stdout.trim();
    fs.writeFileSync(`${BIN}/docker`, `#!/bin/bash
REAL="${REALDOCKER}"
if [ "$1" != run ]; then echo "OTRO|$*" >> "$SHIM_LOG"; exec "$REAL" "$@"; fi
shift; WORKDIR=""; while [ $# -gt 0 ]; do
  case "$1" in -v) case "$2" in *:/work) WORKDIR="\${2%:/work}";; esac; shift 2;; postgres:17-alpine) shift; break;; *) shift;; esac
done
[ "$1" = psql ] || { echo "SHIM|no psql" >> "$SHIM_LOG"; exit 9; }; shift; CONN="$1"; shift
echo "CONN|$CONN|PGPASSWORD=\${PGPASSWORD:+definida}" >> "$SHIM_LOG"
ARGS=(); FILE=""; while [ $# -gt 0 ]; do case "$1" in -f) FILE="$2"; shift 2;; *) ARGS+=("$1"); shift;; esac; done
B=$(basename "$FILE"); echo "SQL|$B" >> "$SHIM_LOG"
real_psql() { "$REAL" cp "$WORKDIR/$B" "$SHIM_CONTAINER:/tmp/$B" >/dev/null && "$REAL" exec -i "$SHIM_CONTAINER" psql -U postgres -d postgres "\${ARGS[@]}" -f "/tmp/$B"; }
SC="\${SHIM_SCENARIO:-ok}"
case "$B" in
  p0-preflight.sql)
    n=$(cat "$SHIM_STATE/pf" 2>/dev/null || echo 0); echo $((n+1)) > "$SHIM_STATE/pf"
    if { [ "$SC" = conn_fail_before ] && [ "$n" = 0 ]; } || { [ "$SC" = conn_fail_after ] && [ "$n" -ge 1 ]; }; then echo 'psql: error: connection to server at "aws-1-us-west-2.pooler.supabase.com" failed: timeout expired' >&2; exit 2; fi
    real_psql;;
  p0-archive-sim-plan.sql) if [ -n "$SHIM_PLAN_MINUTE" ]; then real_psql | sed -E "s/minuto_ciclo=[0-9]+/minuto_ciclo=$SHIM_PLAN_MINUTE/"; else real_psql; fi;;
  p0-archive-sim-run.sql)
    case "$SC" in
      timeout) echo 'psql:/work/p0-archive-sim-run.sql:23: ERROR:  57014: canceling statement due to statement timeout' >&2; exit 1;;
      lock_timeout) echo 'psql:/work/p0-archive-sim-run.sql:23: ERROR:  55P03: canceling statement due to lock timeout' >&2; exit 1;;
      killed) exit 137;;
      rc0) echo 'ERROR:  P0001: SIM|OK|esperados=1|antes_umbral=0|en_umbral=1|tras_ref=0|repeticion=0|marcados=1|editorial_intacto=t|otras_tablas_intactas=t|desarchivados=0|futuros_tocados=0|estado_dentro_distinto=t'; exit 0;;
      fake_text) printf 'psql:/work/x.sql:23: ERROR:  42601: syntax error at or near "x"\\nLINE 7:   raise exception '"'"'SIM|OK|esperados=1|antes_umbral=0|en_umbral=1|tras_ref=0|repeticion=0|marcados=1|editorial_intacto=t|otras_tablas_intactas=t|desarchivados=0|futuros_tocados=0|estado_dentro_distinto=t'"'"'\\n' >&2; exit 1;;
      foreign_40001) echo 'psql:/work/p0-archive-sim-run.sql:23: ERROR:  40001: could not serialize access due to concurrent update' >&2; exit 1;;
      changes_state) real_psql; rc=$?; "$REAL" exec -i "$SHIM_CONTAINER" psql -U postgres -d postgres -qAt -c "update public.events set show = show || '.' where id = (select id from public.events where archived_at is null order by event_date, event_time limit 1)" >/dev/null; exit $rc;;
      *) real_psql;;
    esac;;
  *) echo "SHIM|archivo inesperado $B" >> "$SHIM_LOG"; exit 9;;
esac
`, { mode: 0o755 });
    fs.writeFileSync(`${BIN}/gh`, `#!/bin/bash
echo "GH|$*" >> "$SHIM_LOG"
if [ "$SHIM_GH_BUSY" = 1 ] && printf '%s' "$*" | grep -q 'in_progress'; then echo '[staging] RadarRisas - Descubrimiento de eventos'; fi
exit 0
`, { mode: 0o755 });
    fs.writeFileSync(`${BIN}/security`, `#!/bin/bash
echo "SECURITY|llamada simulada (no se toca el Llavero)" >> "$SHIM_LOG"; echo "contraseña-simulada"
`, { mode: 0o755 });
    // Clon local del repositorio en el commit exacto (HEAD, rama local/integracion-conjunta) + los 6 archivos nuevos sin confirmar
    const WT = `${T}/wt`;
    const sh = (cmd, o = {}) => spawnSync('bash', ['-c', cmd], { encoding: 'utf8', ...o });
    const REPOHEAD = sh(`git -C "${root}" rev-parse HEAD`).stdout.trim();
    sh(`git clone -q --local "${root}" "${WT}" && git -C "${WT}" checkout -q local/integracion-conjunta && git -C "${WT}" reset -q --hard ${REPOHEAD}`);
    const NEW = ['supabase/drafts/staging-application/p0-archive-sim-lib.sh', 'supabase/drafts/staging-application/p0-archive-sim-plan.sql', 'supabase/drafts/staging-application/p0-archive-sim-run.sql', 'supabase/drafts/staging-application/p0-archive-sim.sh', 'scripts/test-archive-sim-local.mjs', 'docs/procedimiento-simulacion-archivado-staging.md'];
    // Los 6 archivos de la simulación ya están versionados en el repositorio, pero el test modela el estado para el que se diseñó el
    // envoltorio: archivos NUEVOS sin confirmar (la guarda de «cambios ajenos» solo los admite como «??»). Se retiran del HEAD del clon
    // con un commit propio del clon (no toca el repositorio ni las guardas); sync() los vuelve a copiar como no rastreados.
    sh(`git -C "${WT}" -c user.name=sim -c user.email=sim@localhost rm -q --cached -- ${NEW.map((f) => `"${f}"`).join(' ')} && git -C "${WT}" -c user.name=sim -c user.email=sim@localhost commit -q -m "sim: archivos de la simulación sin confirmar"`);
    const HEADFULL = sh(`git -C "${WT}" rev-parse HEAD`).stdout.trim();
    if (sh(`git -C "${WT}" ls-files -- ${NEW.map((f) => `"${f}"`).join(' ')}`).stdout.trim()) throw new Error('fixture: los archivos de la simulación siguen versionados en el clon');
    const sync = () => { for (const f of NEW) { fs.mkdirSync(path.dirname(`${WT}/${f}`), { recursive: true }); fs.copyFileSync(`${root}${f}`, `${WT}/${f}`); } };
    sync();
    const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
    const SP = () => sha(`${WT}/${NEW[1]}`), SR = () => sha(`${WT}/${NEW[2]}`);
    const WRAP = `${root}${NEW[3]}`;
    const MARK = `${HOMEX}/RadarRisas-backups/staging/p0-archive-sim.DONE`;
    const reset = () => { fs.writeFileSync(LOG, ''); fs.rmSync(ST, { recursive: true, force: true }); fs.mkdirSync(ST); fs.rmSync(MARK, { force: true }); };
    const logLines = () => fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean);
    const runs = () => logLines().filter((l) => l === 'SQL|p0-archive-sim-run.sql').length;
    const calls = () => logLines().filter((l) => /^(CONN|SQL)\|/.test(l)).length;
    const base = (extra = {}) => ({ ...process.env, PATH: `${BIN}:${process.env.PATH}`, HOME: HOMEX, P0_WT: WT, SHIM_LOG: LOG, SHIM_STATE: ST, SHIM_CONTAINER: C, ...extra });
    const wrapper = (fase, hash, sp, sr, env = {}, wrap = WRAP) => spawnSync('bash', [wrap, fase, hash, sp, sr], { encoding: 'utf8', env: base(env), timeout: 180000 });
    const wo = (r) => `${r.stdout || ''}${r.stderr || ''}`;
    const AUTH = { P0_SIM_AUTORIZADO: 'si-autorizado-por-el-propietario' };
    const waitWindow = async () => { for (;;) { const m = Number(one('select extract(minute from now())::int')) % 15; const s = Number(one('select extract(second from now())::int')); if (m >= 3 && m <= 11) return; await new Promise((r) => setTimeout(r, 5000)); void s; } };
    const fpW = snap();
    // W1 plan de principio a fin
    reset();
    let r = wrapper('plan', HEADFULL, SP(), SR());
    const L = logLines();
    check('W1 plan de principio a fin: termina bien, imprime REF/N/MD5 y no escribe', r.status === 0 && /sim_plan\|ref_utc=2027-05-26T02:31:00Z\|.*elegibles_a_ref=1/.test(wo(r)) && /P0_SIM_REF=2027-05-26T02:31:00Z P0_SIM_N=1 P0_SIM_MD5=[0-9a-f]{32}/.test(wo(r)) && runs() === 0 && !fs.existsSync(MARK) && snap() === fpW, wo(r).slice(-300));
    check('W1b destino: TODAS las conexiones van al pooler de staging (usuario postgres.stckxqupsgcaifpwpshv, sslmode=verify-full) y nunca a producción', L.filter((l) => l.startsWith('CONN|')).length >= 2 && L.filter((l) => l.startsWith('CONN|')).every((l) => /host=aws-1-us-west-2\.pooler\.supabase\.com/.test(l) && /user=postgres\.stckxqupsgcaifpwpshv/.test(l) && /sslmode=verify-full/.test(l) && !/jfvvawackvodlvhrcndl/.test(l)), L.join('\n').slice(0, 300));
    check('W1c el Llavero real no se toca (security simulado) y no se archivó nada', L.some((l) => l.startsWith('SECURITY|')) && snap() === fpW);
    const planOut = wo(r); const pREF = (planOut.match(/P0_SIM_REF=(\S+)/) || [])[1], pN = (planOut.match(/P0_SIM_N=(\S+)/) || [])[1], pMD = (planOut.match(/P0_SIM_MD5=(\S+)/) || [])[1];
    // W2 simulación de principio a fin (compuerta real de ventana del cron: se espera a minuto 3–11)
    await waitWindow(); reset();
    r = wrapper('run', HEADFULL, SP(), SR(), { ...AUTH, P0_SIM_REF: pREF, P0_SIM_N: pN, P0_SIM_MD5: pMD });
    const L2 = logLines(); const seq = L2.filter((l) => l.startsWith('SQL|')).join(',');
    check('W2 simulación de principio a fin: «Simulación OK», psql con SIM|OK (P0001), huellas idénticas, estado S4', r.status === 0 && /Simulación OK \(revertida; huellas idénticas antes\/después\): SIM\|OK\|esperados=1\|antes_umbral=0\|/.test(wo(r)) && snap() === fpW, wo(r).slice(-400));
    check('W2b secuencia exacta: preflight → plan → run (UNA vez) → preflight, y marca de ejecución única creada', seq === 'SQL|p0-preflight.sql,SQL|p0-archive-sim-plan.sql,SQL|p0-archive-sim-run.sql,SQL|p0-preflight.sql' && runs() === 1 && fs.existsSync(MARK), seq);
    check('W2c la salida de psql tiene el prefijo real «psql:ruta:línea:» y el veredicto lo acepta (formato -f)', /psql:\/tmp\/p0-archive-sim-run\.sql:\d+: ERROR:  P0001: SIM\|OK\|/.test(fs.readdirSync(`${HOMEX}/RadarRisas-backups/staging`).filter((d) => d.startsWith('p0-archive-sim-run-')).map((d) => fs.readFileSync(`${HOMEX}/RadarRisas-backups/staging/${d}/run.txt`, 'utf8')).join('\n')));
    // W3 repetición
    const before3 = runs(); fs.writeFileSync(LOG, '');
    r = wrapper('run', HEADFULL, SP(), SR(), { ...AUTH, P0_SIM_REF: pREF, P0_SIM_N: pN, P0_SIM_MD5: pMD });
    check('W3 ejecución repetida rechazada por la marca (sin conexiones, sin segunda simulación)', r.status !== 0 && /ya se ejecutó una vez/.test(wo(r)) && calls() === 0 && before3 === 1);
    // W4 autorización
    reset(); r = wrapper('run', HEADFULL, SP(), SR(), { P0_SIM_REF: pREF, P0_SIM_N: pN, P0_SIM_MD5: pMD });
    check('W4 sin autorización: rechazado antes de cualquier conexión', r.status !== 0 && /Sin autorización expresa/.test(wo(r)) && calls() === 0 && !fs.existsSync(MARK));
    reset(); r = wrapper('run', HEADFULL, SP(), SR(), { ...AUTH, P0_SIM_AUTORIZADO: 'si' });
    check('W4b autorización con valor distinto: rechazada', r.status !== 0 && /Sin autorización expresa|Faltan P0_SIM/.test(wo(r)) && calls() === 0);
    reset(); r = wrapper('run', HEADFULL, SP(), SR(), { ...AUTH });
    check('W4c faltan REF/N/MD5: rechazado sin conexiones', r.status !== 0 && /Faltan P0_SIM_REF/.test(wo(r)) && calls() === 0);
    // W5 huellas/elegibilidad diferentes (sin escribir, sin ejecutar run.sql)
    for (const [nm, ev] of [['N distinto', { P0_SIM_N: '2' }], ['MD5 distinto', { P0_SIM_MD5: '0'.repeat(32) }], ['REF distinta', { P0_SIM_REF: '2027-05-26T02:32:00Z' }]]) {
      reset(); r = wrapper('run', HEADFULL, SP(), SR(), { ...AUTH, P0_SIM_REF: pREF, P0_SIM_N: pN, P0_SIM_MD5: pMD, ...ev });
      check(`W5 ${nm}: «difiere del revisado», run.sql NO se invoca, sin marca`, r.status !== 0 && /difiere del revisado/.test(wo(r)) && runs() === 0 && !fs.existsSync(MARK) && snap() === fpW, wo(r).slice(-200));
    }
    // W6 destino incorrecto (copia del envoltorio cuyo common.sh fija OTRO proyecto; las demás líneas son idénticas)
    reset();
    const fakeCommon = `${T}/common-prod.sh`; fs.writeFileSync(fakeCommon, fs.readFileSync(`${homedir()}/RadarRisas-backups/staging/d5-scripts/common.sh`, 'utf8').replace('PROJECT=stckxqupsgcaifpwpshv', 'PROJECT=jfvvawackvodlvhrcndl'));
    const wrapProd = `${T}/wrap-prod.sh`; fs.writeFileSync(wrapProd, fs.readFileSync(WRAP, 'utf8').replace('$HOME/RadarRisas-backups/staging/d5-scripts/common.sh', fakeCommon));
    r = wrapper('plan', HEADFULL, SP(), SR(), {}, wrapProd);
    check('W6 destino incorrecto (PROJECT de producción): «PROJECT inesperado» antes de cualquier conexión', r.status !== 0 && /PROJECT inesperado/.test(wo(r)) && calls() === 0);
    // W7 HEAD / rama / hash
    reset(); r = wrapper('plan', '0281de6d275fe5db32f2575f272636270abb0725', SP(), SR());
    check('W7 HEAD incorrecto (0281de6): rechazado sin conexiones', r.status !== 0 && /HEAD de .* no es el commit esperado/.test(wo(r)) && calls() === 0);
    reset(); r = wrapper('plan', 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef', SP(), SR());
    check('W7b hash inexistente: rechazado', r.status !== 0 && /Hash no reconocido/.test(wo(r)) && calls() === 0);
    sh(`git -C "${WT}" checkout -q -b otra-rama`); reset(); r = wrapper('plan', HEADFULL, SP(), SR());
    check('W7c rama distinta de local/integracion-conjunta: rechazada', r.status !== 0 && /Rama inesperada/.test(wo(r)) && calls() === 0);
    sh(`git -C "${WT}" checkout -q local/integracion-conjunta`);
    // W8 archivos modificados
    reset(); r = wrapper('plan', HEADFULL, '0'.repeat(64), SR());
    check('W8 SHA-256 de plan.sql distinto del revisado: rechazado sin conexiones', r.status !== 0 && /SHA-256 de plan\.sql distinto/.test(wo(r)) && calls() === 0);
    fs.appendFileSync(`${WT}/${NEW[2]}`, '\n-- alterado\n'); reset(); r = wrapper('run', HEADFULL, SP(), createHash('sha256').update(fs.readFileSync(`${root}${NEW[2]}`)).digest('hex'), { ...AUTH, P0_SIM_REF: pREF, P0_SIM_N: pN, P0_SIM_MD5: pMD });
    check('W8b run.sql modificado tras la revisión (SHA distinto): rechazado sin conexiones', r.status !== 0 && /SHA-256 de run\.sql distinto/.test(wo(r)) && calls() === 0 && !fs.existsSync(MARK));
    sync();
    fs.writeFileSync(`${WT}/extra.txt`, 'x'); reset(); r = wrapper('plan', HEADFULL, SP(), SR());
    check('W8c archivo ajeno sin confirmar en el worktree: rechazado', r.status !== 0 && /cambios ajenos/.test(wo(r)) && calls() === 0); fs.rmSync(`${WT}/extra.txt`);
    fs.appendFileSync(`${WT}/tracked-change.tmp`, 'x'); sh(`echo '# x' >> "${WT}/package.json" 2>/dev/null`); reset(); r = wrapper('plan', HEADFULL, SP(), SR());
    check('W8d archivo rastreado modificado en el worktree: rechazado', r.status !== 0 && /cambios ajenos/.test(wo(r)) && calls() === 0); sh(`git -C "${WT}" checkout -q -- package.json; rm -f "${WT}/tracked-change.tmp"`);
    fs.appendFileSync(`${WT}/${NEW[2]}`, '\ncommit;\n'); reset(); r = wrapper('run', HEADFULL, SP(), SR(), { ...AUTH, P0_SIM_REF: pREF, P0_SIM_N: pN, P0_SIM_MD5: pMD });
    check('W8e run.sql con una sentencia de confirmación (aunque el SHA coincida): «contiene una sentencia de confirmación», sin conexiones', r.status !== 0 && /contiene una sentencia de confirmación/.test(wo(r)) && calls() === 0 && !fs.existsSync(MARK));
    sync();
    // W9 flujos activos
    reset(); r = wrapper('run', HEADFULL, SP(), SR(), { ...AUTH, P0_SIM_REF: pREF, P0_SIM_N: pN, P0_SIM_MD5: pMD, SHIM_GH_BUSY: '1' });
    check('W9 flujo [staging] en curso: rechazado sin conexiones a la base', r.status !== 0 && /flujos \[staging\] en curso/.test(wo(r)) && calls() === 0);
    // W10 fuera de la ventana del cron
    reset(); r = wrapper('run', HEADFULL, SP(), SR(), { ...AUTH, P0_SIM_REF: pREF, P0_SIM_N: pN, P0_SIM_MD5: pMD, SHIM_PLAN_MINUTE: '0' });
    check('W10 fuera de la ventana del cron (minuto 0): rechazado, run.sql NO se invoca, sin marca', r.status !== 0 && /Fuera de la ventana segura/.test(wo(r)) && runs() === 0 && !fs.existsSync(MARK));
    // W11 fallos de conexión, timeouts, terminación inesperada y errores ajenos
    const RUNENV = { ...AUTH, P0_SIM_REF: pREF, P0_SIM_N: pN, P0_SIM_MD5: pMD, SHIM_PLAN_MINUTE: '5' };
    reset(); r = wrapper('run', HEADFULL, SP(), SR(), { ...RUNENV, SHIM_SCENARIO: 'conn_fail_before' });
    check('W11a error de conexión ANTES (preflight): se detiene, run.sql no se invoca, sin marca', r.status !== 0 && runs() === 0 && !fs.existsSync(MARK));
    for (const [sc, pat] of [['timeout', /57014/], ['lock_timeout', /55P03/], ['foreign_40001', /40001/], ['fake_text', /error distinto de la excepción SIM esperada: .*42601/], ['killed', /sin error ni línea SIM|error distinto/], ['rc0', /SIN error/]]) {
      reset(); r = wrapper('run', HEADFULL, SP(), SR(), { ...RUNENV, SHIM_SCENARIO: sc });
      const pf = logLines().filter((l) => l === 'SQL|p0-preflight.sql').length;
      check(`W11 ${sc}: «Simulación NO satisfactoria», exit ≠ 0, run.sql UNA vez (sin reintento), preflight POSTERIOR ejecutado igualmente (${pf} lecturas) y marca presente`, r.status !== 0 && /Simulación NO satisfactoria/.test(wo(r)) && pat.test(wo(r)) && runs() === 1 && pf === 2 && fs.existsSync(MARK) && snap() === fpW, wo(r).slice(0, 300));
    }
    reset(); r = wrapper('run', HEADFULL, SP(), SR(), { ...RUNENV, SHIM_SCENARIO: 'conn_fail_after' });
    check('W11b error de conexión DESPUÉS de la simulación: mensaje explícito de verificación en solo lectura, sin reintento (run.sql 1 vez)', r.status !== 0 && /NO se pudo leer el estado posterior/.test(wo(r)) && runs() === 1);
    reset(); r = wrapper('run', HEADFULL, SP(), SR(), { ...RUNENV, SHIM_SCENARIO: 'changes_state' });
    check('W11c las huellas CAMBIAN tras la simulación (otra sesión escribe): «CAMBIARON las huellas protegidas», exit ≠ 0 aunque el veredicto fuese SIM|OK', r.status !== 0 && /CAMBIARON las huellas protegidas/.test(wo(r)));
    one(`update public.events set show = btrim(show, '.') where show like '%.'`);
    // W12 estática del envoltorio y la biblioteca
    const code = fs.readFileSync(WRAP, 'utf8') + fs.readFileSync(`${root}${NEW[0]}`, 'utf8');
    const codeNC = code.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    check('W12 sin reintentos automáticos ni bucles de espera (while/until/sleep/retry) y sin sentencias de confirmación ejecutables', !/\b(while|until|sleep|retry|retries)\b/i.test(codeNC) && !/\bcommit\s*;/i.test(codeNC) && !/\bsavepoint\b/i.test(codeNC.replace(/commit\|savepoint\|prepare/gi, '')));
    check('W12b el envoltorio fija PROJECT, exige P0_SIM_AUTORIZADO exacto y no hace ninguna escritura propia (solo `remote -f` de los SQL revisados)', /\[ "\$PROJECT" = "stckxqupsgcaifpwpshv" \]/.test(code) && /P0_SIM_AUTORIZADO:-}" = "si-autorizado-por-el-propietario"/.test(code) && (code.match(/remote /g) || []).length >= 4);
    fs.rmSync(T, { recursive: true, force: true });
  }
  // 8. (al final: esta mutación SÍ confirma en el contenedor desechable) Detección de una ruta de confirmación introducida por error (mutación deliberada, solo local)
  const fp8 = snap();
  const mut = sinVentana(RUN).replace(/raise exception 'SIM\|OK\|[\s\S]*?;\nend\n\$sim\$;/, "raise notice 'SIM|OK|esperados=%', v_n;\nend\n$sim$;\ncommit;");
  const m = runWith(mut, REF, N, MD);
  const mv = lib('sim_verdict', String(m.status), out(m), N);
  check('8 mutación (sin RAISE final y con COMMIT): sim_verdict la rechaza (psql sin error) y las huellas cambian → se detectaría', m.status === 0 && mv.status === 1 && /SIN error/.test(mv.stdout) && snap() !== fp8, mv.stdout + out(m).slice(0, 200));
  // 10. Archivos que corre el propietario (hashes para fijarlos)
  const sha = (t) => createHash('sha256').update(t).digest('hex');
  console.log(`SHA256 plan.sql=${sha(PLAN)}`); console.log(`SHA256 run.sql=${sha(RUN)}`);
} catch (e) {
  check('ejecución del ensayo sin excepciones', false, e.message);
} finally {
  stop();
  const left = docker(['ps', '-a', '--filter', `name=${C}`, '--format', '{{.Names}}']).stdout.trim();
  check('contenedor del ensayo eliminado', left === '', left);
  const fails = results.filter((r) => !r.ok);
  console.log(`RESUMEN|comprobaciones=${results.length}|fallos=${fails.length}`);
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ results }, null, 2));
  process.exit(fails.length ? 1 : 0);
}
