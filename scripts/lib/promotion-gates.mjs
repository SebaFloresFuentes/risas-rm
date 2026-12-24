// Criterio (f): compuertas de promoción y de lanzamiento. Solo lee archivos locales y ejecuta «git merge-base» local; NUNCA abre una conexión de red,
// NUNCA genera evidencia ni declara migraciones como aplicadas. Si falta evidencia, bloquea.
//   Condiciones PREVIAS al despliegue (pre):  proyecto, inventario de migraciones, ensayo local, respaldo.
//   Condiciones POSTERIORES (post):           postcheck productivo real favorable y archivado real observado.
//   «Promoción a producción» exige las previas (y el análisis estático contra el conjunto efectivo); «Lanzamiento» exige además las posteriores.
// Anti-circularidad: la evidencia se vincula por HASH DE CONTENIDO del conjunto de migraciones y del manifiesto del procedimiento, no por el hash del
// commit que la contiene (ese commit no puede conocerse antes de crearse). El commit registrado solo debe ser ANTECESOR o igual a HEAD.
import { readFileSync, existsSync, readdirSync, lstatSync } from 'node:fs';
import { join, resolve, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const HEX64 = /^[0-9a-f]{64}$/;
const HEX40 = /^[0-9a-f]{40}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

export const sha256File = (root, rel) => sha256(readFileSync(join(root, rel)));

/** Instante UTC (ms) de una fecha y hora locales en America/Santiago (maneja el horario de verano). */
export function santiagoToUtc(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm, ss = 0] = time.split(':').map(Number);
  const target = Date.UTC(y, m - 1, d, hh, mm, ss);
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const asLocal = (utcMs) => { const p = Object.fromEntries(fmt.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second); };
  let guess = target;
  for (let i = 0; i < 3; i++) guess = target - (asLocal(guess) - guess);
  return guess;
}

export const parseLines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.split('|'));

export function loadGates(root) {
  const g = JSON.parse(readFileSync(join(root, 'supabase/production-promotion-gates.json'), 'utf8'));
  const problems = [];
  if (g.schema !== 1) problems.push('schema desconocido');
  if (!/^[a-z0-9]{20}$/.test(g.project?.ref ?? '')) problems.push('project.ref inválido');
  if (!Array.isArray(g.project?.forbiddenRefs) || !g.project.forbiddenRefs.length) problems.push('faltan referencias prohibidas (staging)');
  if (g.project?.forbiddenRefs?.includes(g.project?.ref)) problems.push('la referencia de producción figura como prohibida');
  for (const k of ['rehearsal', 'backup', 'postcheck', 'archive']) if (!(g.maxAgeHours?.[k] > 0)) problems.push(`maxAgeHours.${k} inválido`);
  return { gates: g, problems };
}

/** Enumeración reproducible: cada archivo de supabase/migrations pertenece a EXACTAMENTE una clase. */
export function migrationInventory(root, manifest, gates) {
  const problems = [];
  const dir = 'supabase/migrations';
  const all = readdirSync(join(root, dir)).filter((f) => f.endsWith('.sql')).sort();
  const consolidated = readFileSync(join(root, gates.consolidation.file), 'utf8');
  const marker = /^-- ===== (\d{12}_[a-z0-9_]+\.sql)(?::\s*(.*?))? =====$/gm;
  const absorbed = []; let m;
  while ((m = marker.exec(consolidated))) absorbed.push({ file: m[1], omitted: /omitida/.test(m[2] ?? '') });
  const applied = [...manifest.applied].sort();
  const individualInDir = gates.individual.filter((i) => !i.draft).map((i) => i.file.split('/').pop()).sort();
  const classOf = new Map(); const put = (f, c) => { if (!classOf.has(f)) classOf.set(f, []); classOf.get(f).push(c); };
  for (const f of applied) put(f, 'aplicada en producción (manifiesto)');
  for (const f of individualInDir) put(f, 'individual');
  for (const a of absorbed) put(a.file, a.omitted ? 'absorbida (omitida)' : 'absorbida');
  for (const f of all) { const c = classOf.get(f) ?? []; if (c.length !== 1) problems.push(`${f}: ${c.length ? 'en varias clases (' + c.join(', ') + ')' : 'sin clase'}`); }
  for (const [f] of classOf) if (!all.includes(f)) problems.push(`${f}: clasificado pero no existe en ${dir}`);
  for (const i of gates.individual) {
    const base = i.file.split('/').pop();
    if (!base.startsWith(i.version + '_')) problems.push(`${i.version}: el archivo ${base} no corresponde a la versión`);
    if (!existsSync(join(root, i.file))) problems.push(`${i.version}: falta ${i.file}`);
    if (!existsSync(join(root, i.rollback))) problems.push(`${i.version}: falta la reversión ${i.rollback}`);
    if (i.draft && existsSync(join(root, dir, base))) problems.push(`${i.version}: marcado borrador pero ya existe en ${dir}`);
  }
  if (!existsSync(join(root, gates.consolidation.file))) problems.push('falta la consolidada');
  return {
    total: all.length, applied: applied.length, individual: individualInDir.length, draft: gates.individual.filter((i) => i.draft).length,
    absorbed: absorbed.length, absorbedNet: absorbed.filter((a) => !a.omitted).length, omitted: absorbed.filter((a) => a.omitted).length,
    absorbedFiles: absorbed, individualFiles: individualInDir, problems, ok: problems.length === 0 && absorbed.length > 0,
  };
}

/** Hash de contenido del conjunto de migraciones y de su reversión (no depende del commit que lo contiene). */
export function migrationSetHash(root, gates, inventory) {
  const lines = [`consolidada|${gates.consolidation.registryVersion}|${sha256File(root, gates.consolidation.file)}`];
  for (const i of gates.individual) { lines.push(`individual|${i.version}|${sha256File(root, i.file)}`); lines.push(`reversion|${i.version}|${sha256File(root, i.rollback)}`); }
  for (const a of inventory.absorbedFiles) lines.push(`absorbida|${a.file}|${a.omitted ? 'omitida' : 'neta'}`);
  return sha256(lines.sort().join('\n') + '\n');
}

function readArtifacts(root, gates) {
  const dir = resolve(root, gates.evidenceDir);
  const out = { dir, index: null, problems: [], maxBytes: gates.maxEvidenceBytes };
  const idx = join(dir, 'index.json');
  if (!existsSync(idx)) { out.problems.push('no existe el índice de evidencia'); return out; }
  try { out.index = JSON.parse(readFileSync(idx, 'utf8')); } catch { out.problems.push('el índice de evidencia no es JSON'); return out; }
  if (out.index.schema !== 1 || !Array.isArray(out.index.artifacts)) { out.problems.push('índice de evidencia con estructura inválida'); out.index = null; }
  return out;
}

/** Devuelve {ok, detail, text?} del artefacto de un tipo: único, dentro del directorio, sin enlaces simbólicos y con SHA-256 igual al del índice. */
function loadArtifact(store, kind) {
  if (!store.index) return { ok: false, detail: store.problems[0] ?? 'sin índice' };
  const entries = store.index.artifacts.filter((a) => a?.kind === kind);
  if (entries.length === 0) return { ok: false, detail: `falta evidencia «${kind}»` };
  if (entries.length > 1) return { ok: false, detail: `evidencia «${kind}» ambigua (${entries.length} entradas)` };
  const e = entries[0];
  if (typeof e.file !== 'string' || !HEX64.test(e.sha256 ?? '')) return { ok: false, detail: `entrada «${kind}» incompleta` };
  const p = resolve(store.dir, e.file);
  if (!p.startsWith(store.dir + sep) || relative(store.dir, p).includes('..')) return { ok: false, detail: `«${kind}»: ruta fuera del directorio de evidencia` };
  if (!existsSync(p)) return { ok: false, detail: `«${kind}»: falta el archivo ${e.file}` };
  if (lstatSync(p).isSymbolicLink()) return { ok: false, detail: `«${kind}»: enlace simbólico no admitido` };
  const buf = readFileSync(p);
  if (sha256(buf) !== e.sha256) return { ok: false, detail: `«${kind}»: el contenido fue alterado (SHA-256 distinto del índice)` };
  if (buf.length > (store.maxBytes ?? 1048576)) return { ok: false, detail: `«${kind}»: excede el tamaño máximo (no es una evidencia resumida)` };
  const text = buf.toString('utf8'); const why = sensitiveReason(text);
  if (why) return { ok: false, detail: `«${kind}»: rechazada por contener ${why}` };
  return { ok: true, detail: 'íntegro', text };
}

const age = (iso, now, maxHours, label) => {
  const t = Date.parse(iso);
  if (!ISO.test(iso ?? '') || Number.isNaN(t)) return `${label}: fecha inválida`;
  if (t > now + 5 * 60 * 1000) return `${label}: fecha en el futuro`;
  if (now - t > maxHours * 3600 * 1000) return `${label}: vencida (${((now - t) / 3600000).toFixed(1)} h > ${maxHours} h)`;
  return null;
};
/** Rechaza evidencia que contenga secretos, datos personales, hashes de contraseña o volcados. Devuelve el MOTIVO (nunca el contenido). */
export function sensitiveReason(text) {
  const tests = [
    [/\u0000|PGDMP/, 'contenido binario o volcado de base de datos'],
    [/\b(COPY\s+[\w."]+\s*(\([^)]*\))?\s+FROM\s+stdin|INSERT\s+INTO\s+[\w."]+|CREATE\s+TABLE\s+[\w."]+)/i, 'contenido de un volcado SQL'],
    [/eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/, 'token JWT'],
    [/\$2[aby]\$\d{2}\$[./A-Za-z0-9]{20,}|\$argon2|\$pbkdf2/i, 'hash de contraseña'],
    [/-----BEGIN [A-Z ]*(PRIVATE KEY|CERTIFICATE|PGP)/, 'clave o certificado'],
    [/postgres(ql)?:\/\/[^\s:@/]+:[^\s@]+@/i, 'cadena de conexión con credenciales'],
    [/\b(sb_secret_|sb_publishable_|ghp_|github_pat_|AKIA)[A-Za-z0-9_]{8,}|sk-[A-Za-z0-9]{20,}/, 'clave de API'],
    [/encrypted_password|password_hash|service_role_key|SUPABASE_AUTOMATION_PASSWORD/i, 'campo de credenciales'],
    [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/, 'correo electrónico (dato personal)'],
  ];
  for (const [re, why] of tests) if (re.test(text)) return why;
  return null;
}
const forbidden = (text, gates) => gates.project.forbiddenRefs.find((r) => text.includes(r));

function checkRehearsal(a, ctx) {
  if (!a.ok) return a;
  const { gates, now, setHash, procHash } = ctx; let j;
  try { j = JSON.parse(a.text); } catch { return { ok: false, detail: 'ensayo: no es JSON' }; }
  const f = forbidden(a.text, gates); if (f) return { ok: false, detail: `ensayo: contiene la referencia de staging ${f}` };
  const bad = [];
  if (j.kind !== 'rehearsal') bad.push('kind');
  if (j.projectRef !== gates.project.ref) bad.push('projectRef distinto del proyecto productivo');
  if (j.environment !== 'local-restore') bad.push('el ensayo debe ser una restauración local del respaldo de producción');
  if (j.migrationSetSha256 !== setHash) bad.push('corresponde a otro conjunto de migraciones');
  if (j.procedureManifestSha256 !== procHash) bad.push('corresponde a otra versión del procedimiento');
  if (!HEX64.test(j.sourceBackupDumpSha256 ?? '')) bad.push('falta el SHA-256 del respaldo de origen');
  if (!(Number.isInteger(j.results?.ok) && j.results.ok >= gates.minRehearsalChecks)) bad.push(`menos de ${gates.minRehearsalChecks} comprobaciones correctas`);
  if (j.results?.fail !== 0) bad.push('hay comprobaciones fallidas');
  const ag = age(j.createdAt, now, gates.maxAgeHours.rehearsal, 'ensayo'); if (ag) bad.push(ag);
  return bad.length ? { ok: false, detail: `ensayo rechazado: ${bad.join('; ')}` } : { ok: true, detail: `ensayo ${j.results.ok}/0 vigente` };
}

function checkBackup(a, ctx) {
  if (!a.ok) return a;
  const { gates, now } = ctx; let j;
  try { j = JSON.parse(a.text); } catch { return { ok: false, detail: 'respaldo: no es JSON' }; }
  const f = forbidden(a.text, gates); if (f) return { ok: false, detail: `respaldo: contiene la referencia de staging ${f}` };
  const bad = [];
  if (j.kind !== 'backup') bad.push('kind');
  if (j.projectRef !== gates.project.ref) bad.push('projectRef distinto del proyecto productivo');
  if (j.mode !== 'produccion') bad.push('el respaldo debe ser de producción (modo distinto de «produccion»)');
  for (const k of ['dumpSha256', 'rolesSha256', 'preflightSha256']) if (!HEX64.test(j[k] ?? '')) bad.push(`falta ${k}`);
  if (j.includesRolePasswords !== false) bad.push('debe declarar que no incluye contraseñas de roles');
  if (j.directoryMode !== '0700') bad.push('el directorio debe ser 0700');
  if (j.contentFingerprints !== true) bad.push('debe incluir las huellas de contenido comercial');
  const ag = age(j.createdAt, now, gates.maxAgeHours.backup, 'respaldo'); if (ag) bad.push(ag);
  return bad.length ? { ok: false, detail: `respaldo rechazado: ${bad.join('; ')}` } : { ok: true, detail: 'respaldo registrado y vigente' };
}

function headerChecks(lines, ctx, label, maxHours) {
  const { gates, now, setHash, procHash, git, text } = ctx; const bad = [];
  const one = (k) => { const v = lines.filter((l) => l[0] === 'evidencia' && l[1] === k); return v.length === 1 ? v[0].slice(2).join('|') : null; };
  const f = forbidden(text, gates); if (f) bad.push(`contiene la referencia de staging ${f}`);
  if (one('proyecto') !== gates.project.ref) bad.push('proyecto distinto del productivo');
  if (one('modo') !== 'produccion') bad.push('no fue ejecutada contra producción (modo distinto de «produccion»)');
  if (one('migrationSetSha256') !== setHash) bad.push('corresponde a otro conjunto de migraciones');
  if (one('procedureManifestSha256') !== procHash) bad.push('corresponde a otra versión del procedimiento o del control');
  const commit = one('commit');
  if (!HEX40.test(commit ?? '')) bad.push('commit ausente o inválido'); else if (!git.isAncestorOrEqual(commit)) bad.push('el commit registrado no es antecesor de HEAD');
  const fecha = one('fecha'); const ag = age(fecha, now, maxHours, label); if (ag) bad.push(ag);
  return { bad, fecha };
}

function checkPostcheck(a, ctx) {
  if (!a.ok) return a;
  const { gates, inventory } = ctx; const lines = parseLines(a.text);
  const { bad, fecha } = headerChecks(lines, { ...ctx, text: a.text }, 'postcheck', gates.maxAgeHours.postcheck);
  const has = (...p) => lines.some((l) => p.every((x, i) => l[i] === x));
  for (const k of ['postcheck_ok', 'catalogue_ok', 'catalogue_parity']) if (!has(k, 'true')) bad.push(`falta ${k}|true`);
  if (lines.some((l) => l[0] === 'catalogue_parity' && l[1] === 'false') || lines.some((l) => l[0] === 'postcheck' && l[1] === 'FALLO') || lines.some((l) => l[l.length - 2] === 'ok' && l[l.length - 1] === 'false')) bad.push('el postcheck registra un fallo');
  const eng = lines.filter((l) => l[0] === 'evidencia' && l[1] === 'motor');
  if (eng.length !== 1 || eng[0].slice(2).join('|') !== 'MANUAL|false|{}') bad.push('el motor no está en MANUAL|false|{}');
  const reg = lines.filter((l) => l[0] === 'migraciones'); const versions = reg.length === 1 ? reg[0][1].split(',').filter(Boolean) : null;
  if (!versions) bad.push('falta la lista de migraciones registradas');
  else {
    const want = [gates.consolidation.registryVersion, ...gates.individual.map((i) => i.version), ...ctx.appliedVersions];
    for (const v of want) if (!versions.includes(v)) bad.push(`falta la versión registrada ${v}`);
    const absorbedVersions = new Set(inventory.absorbedFiles.map((x) => x.file.slice(0, 12)));
    for (const v of versions) if (absorbedVersions.has(v)) bad.push(`se registró la versión absorbida ${v} como ejecutada por separado`);
    const extra = versions.filter((v) => !want.includes(v)); if (extra.length) bad.push(`versiones registradas no previstas: ${extra.join(',')}`);
  }
  return bad.length ? { ok: false, detail: `postcheck rechazado: ${bad.join('; ')}` } : { ok: true, detail: `postcheck real favorable (${fecha})`, executedAtMs: Date.parse(fecha) };
}

function checkArchive(a, ctx, post) {
  if (!a.ok) return a;
  if (!post?.ok) return { ok: false, detail: 'archivado: se exige un postcheck real válido previo (el archivado debe ser posterior a la aplicación)' };
  const { gates } = ctx; const lines = parseLines(a.text); const ar = gates.archive;
  const { bad } = headerChecks(lines, { ...ctx, text: a.text }, 'archivado', gates.maxAgeHours.archive);
  const cron = lines.filter((l) => l[0] === 'cron' && l[1] === ar.jobname);
  if (cron.length !== 1) bad.push('debe existir exactamente un job de archivado');
  else if (cron[0][2] !== ar.schedule || cron[0][3] !== 't' || !cron[0].slice(4).join('|').includes(ar.commandContains)) bad.push('el job no es el nuevo (*/15, activo, regla de 120 minutos)');
  const runs = lines.filter((l) => l[0] === 'cron_run' && l[2] === 'succeeded').map((l) => ({ start: Date.parse(l[3]), end: Date.parse(l[4]) }));
  const overdue = lines.filter((l) => l[0] === 'overdue');
  if (overdue.length !== 1 || overdue[0][1] !== '0') bad.push('archivado incompleto: debe constar exactamente «overdue|0» (ningún evento vencido sin archivar)');
  let matched = null; const wrong = [];
  for (const l of lines.filter((x) => x[0] === 'archived')) {
    const [, id, date, time, at] = l;
    if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !/^\d{2}:\d{2}(:\d{2})?$/.test(time ?? '') || !ISO.test(at ?? '')) { wrong.push('línea de archivado ilegible'); continue; }
    const threshold = santiagoToUtc(date, time) + ar.minutesAfterEnd * 60000; const archivedAt = Date.parse(at);
    const lag = (archivedAt - threshold) / 60000;
    if (archivedAt < post.executedAtMs) continue;                          // anterior a la aplicación: no es atribuible al job nuevo
    // Desde la aplicación, TODO archivado debe caer en la ventana: uno solo prematuro o tardío invalida la evidencia aunque otro sea correcto.
    if (lag < 0) { wrong.push(`evento ${id} archivado antes del umbral (${(-lag).toFixed(1)} min)`); continue; }
    if (lag > ar.maxLagMinutes) { wrong.push(`evento ${id} archivado tarde (${lag.toFixed(1)} min tras el umbral)`); continue; }
    if (!runs.some((r) => r.start <= archivedAt + 1000 && archivedAt <= r.end + 60000)) continue; // debe coincidir con una ejecución exitosa del job
    matched = { id, lag };
  }
  if (wrong.length) bad.push(wrong.slice(0, 3).join('; '));
  if (!matched) bad.push(`ningún evento fue archivado por una ejecución del job nuevo dentro de ${ar.maxLagMinutes} min del umbral (inicio + ${ar.minutesAfterEnd} min) y después de la aplicación`);
  return bad.length ? { ok: false, detail: `archivado rechazado: ${bad.join('; ')}` } : { ok: true, detail: `archivado real observado (evento ${matched.id}, ${matched.lag.toFixed(1)} min tras el umbral)` };
}

export function makeGit(root) {
  return { isAncestorOrEqual: (commit) => { try { execFileSync('git', ['-C', root, 'merge-base', '--is-ancestor', commit, 'HEAD'], { stdio: 'ignore' }); return true; } catch { return false; } } };
}

/** El manifiesto del procedimiento debe listar los archivos exigidos (incluidos el control y la política) y cada SHA-256 debe coincidir con el archivo actual. */
export function verifyProcedureManifest(root, gates) {
  const problems = []; let txt;
  try { txt = readFileSync(join(root, gates.procedureManifest), 'utf8'); } catch { return ['falta el manifiesto del procedimiento']; }
  const entries = new Map();
  for (const l of txt.split('\n').filter(Boolean)) { const m = /^([0-9a-f]{64})  (\S+)$/.exec(l); if (!m) { problems.push('línea inválida en el manifiesto'); continue; } entries.set(m[2], m[1]); }
  const need = [...(gates.procedureRequires ?? []), gates.consolidation.file, ...gates.individual.flatMap((i) => [i.file, i.rollback])];
  for (const f of need) if (!entries.has(f)) problems.push(`el manifiesto no lista ${f}`);
  for (const [f, h] of entries) { try { if (sha256File(root, f) !== h) problems.push(`${f} cambió respecto del manifiesto`); } catch { problems.push(`${f} no existe`); } }
  return problems;
}

/** Veredictos: Q1 (postcheck real) es obligatorio ANTES de promover el código; Q2 (archivado real) es obligatorio para aprobar el lanzamiento. */
export function verdicts({ staticCompatible, gates }) {
  const promotionOk = Boolean(staticCompatible && gates.preOk && gates.postcheckOk);
  return { promotionOk, launchOk: Boolean(promotionOk && gates.postOk) };
}

/** Evalúa todas las compuertas. No escribe nada. */
export function evaluateGates({ root, manifest, now = Date.now(), git = makeGit(root) }) {
  const { gates, problems: gp } = loadGates(root);
  const pre = []; const post = [];
  const add = (list, id, label, ok, detail) => list.push({ id, label, ok, detail });
  add(pre, 'P1', 'identidad del proyecto productivo', gp.length === 0 && manifest.project === gates.project.ref, gp.length ? gp.join('; ') : (manifest.project === gates.project.ref ? gates.project.ref : 'el manifiesto apunta a otro proyecto'));
  const inventory = migrationInventory(root, manifest, gates);
  add(pre, 'P2', 'inventario de migraciones reproducible', inventory.ok, inventory.ok ? `${inventory.total} archivos = ${inventory.applied} aplicadas + ${inventory.individual} individuales + ${inventory.absorbed} absorbidas (${inventory.absorbedNet} netas, ${inventory.omitted} omitidas); borradores fuera del directorio: ${inventory.draft}` : inventory.problems.slice(0, 5).join('; '));
  let setHash = null, procHash = null;
  try { setHash = migrationSetHash(root, gates, inventory); procHash = sha256File(root, gates.procedureManifest); } catch (e) { add(pre, 'P3', 'conjunto de migraciones y procedimiento hasheables', false, String(e.message).slice(0, 160)); }
  if (setHash) add(pre, 'P3', 'conjunto de migraciones y procedimiento hasheables', true, `migrationSetSha256=${setHash.slice(0, 12)}…`);
  const mp = verifyProcedureManifest(root, gates); add(pre, 'P6', 'manifiesto del procedimiento, control y política íntegros (SHA-256 de cada entrada)', mp.length === 0, mp.length ? mp.slice(0, 4).join('; ') : 'íntegro');
  const store = readArtifacts(root, gates);
  const ctx = { gates, now, setHash, procHash, git, inventory, appliedVersions: manifest.applied.map((f) => f.slice(0, 12)) };
  const dis = (!setHash) ? { ok: false, detail: 'sin hash del conjunto' } : null;
  const reh = dis ?? checkRehearsal(loadArtifact(store, 'rehearsal'), ctx); add(pre, 'P4', 'ensayo local vigente y vinculado a este conjunto', reh.ok, reh.detail);
  const bkp = dis ?? checkBackup(loadArtifact(store, 'backup'), ctx); add(pre, 'P5', 'respaldo registrado (≤ vigencia, sin contraseñas de roles, huellas de contenido)', bkp.ok, bkp.detail);
  const pc = dis ?? checkPostcheck(loadArtifact(store, 'postcheck'), ctx); add(post, 'Q1', 'postcheck productivo real favorable', pc.ok, pc.detail);
  const arc = dis ?? checkArchive(loadArtifact(store, 'archive'), ctx, pc); add(post, 'Q2', 'ejecución real del archivado observada (criterio e)', arc.ok, arc.detail);
  const preOk = pre.every((g) => g.ok);
  // Conjunto efectivo para el análisis estático: solo si el postcheck real verifica que las migraciones están registradas y el catálogo es el esperado.
  const effective = pc.ok ? [...manifest.applied, ...inventory.individualFiles, ...inventory.absorbedFiles.filter((a) => !a.omitted).map((a) => a.file)] : [...manifest.applied];
  // SQL realmente ejecutado, en orden de aplicación: la consolidada sustituye a las absorbidas (incluye las definiciones finales de las omitidas).
  const inDir = (f) => `supabase/migrations/${f}`;
  const effectiveSources = pc.ok ? [...manifest.applied.map(inDir), gates.consolidation.file, ...gates.individual.map((i) => i.file)] : manifest.applied.map(inDir);
  return { gates, inventory, setHash, pre, post, preOk, postcheckOk: pc.ok, postOk: post.every((g) => g.ok), effectiveApplied: [...new Set(effective)].sort(), effectiveSources };
}
