// Criterio (f): pruebas positivas y negativas de las compuertas de promoción/lanzamiento. Fixtures sintéticos en un directorio temporal:
// NO hay evidencia productiva real ni se declara nada como aplicado. Sin red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { evaluateGates, loadGates, migrationInventory, migrationSetHash, santiagoToUtc, makeGit, verdicts, sensitiveReason } from '../lib/promotion-gates.mjs';

const REF = 'abcdefghijklmnopqrst', STG = 'zyxwvutsrqponmlkjihg';
const NOW = Date.parse('2026-12-30T12:00:00Z');
const GOOD = 'a'.repeat(40);
const sha = (t) => createHash('sha256').update(t).digest('hex');
const git = (ok = [GOOD]) => ({ isAncestorOrEqual: (c) => ok.includes(c) });

const MAN_FILES = ['supabase/consolidated/202612080001_cons.sql', 'supabase/migrations/202612190001_arch.sql', 'supabase/rollback/202612190001_arch_rb.sql', 'supabase/drafts/p/202612200003_rev.sql', 'supabase/drafts/p/202612200003_rev_rb.sql', 'supabase/drafts/p/ctl.mjs'];
const writeManifest = (root) => writeFileSync(join(root, 'supabase/drafts/p/sha.txt'), MAN_FILES.map((f) => `${sha(readFileSync(join(root, f)))}  ${f}`).join('\n') + '\n');
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'gates-'));
  const w = (rel, txt) => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), txt); };
  const gates = {
    schema: 1, project: { ref: REF, forbiddenRefs: [STG] },
    consolidation: { registryVersion: '202612080001', file: 'supabase/consolidated/202612080001_cons.sql' },
    individual: [
      { version: '202612190001', file: 'supabase/migrations/202612190001_arch.sql', rollback: 'supabase/rollback/202612190001_arch_rb.sql' },
      { version: '202612200003', file: 'supabase/drafts/p/202612200003_rev.sql', rollback: 'supabase/drafts/p/202612200003_rev_rb.sql', draft: true },
    ],
    procedureManifest: 'supabase/drafts/p/sha.txt', procedureRequires: ['supabase/drafts/p/ctl.mjs'], evidenceDir: 'supabase/production-evidence',
    maxAgeHours: { rehearsal: 168, backup: 72, postcheck: 72, archive: 168 }, minRehearsalChecks: 80,
    archive: { jobname: 'job-archivado', schedule: '*/15 * * * *', commandContains: 'archive_finished_v1', minutesAfterEnd: 120, maxLagMinutes: 20 },
  };
  w('supabase/production-promotion-gates.json', JSON.stringify(gates));
  w('supabase/migrations/202611240000_base.sql', 'a'); w('supabase/migrations/202611250001_base2.sql', 'b');
  w('supabase/migrations/202612190001_arch.sql', 'arch'); w('supabase/rollback/202612190001_arch_rb.sql', 'archrb');
  w('supabase/migrations/202612010001_abs1.sql', 'x1'); w('supabase/migrations/202612010002_abs2.sql', 'x2'); w('supabase/migrations/202612010003_patch.sql', 'x3');
  w('supabase/consolidated/202612080001_cons.sql', '-- ===== 202612010001_abs1.sql =====\nx\n-- ===== 202612010002_abs2.sql =====\nx\n-- ===== 202612010003_patch.sql: omitida (parche por sustitución) =====\n');
  w('supabase/drafts/p/202612200003_rev.sql', 'rev'); w('supabase/drafts/p/202612200003_rev_rb.sql', 'revrb'); w('supabase/drafts/p/ctl.mjs', 'control v1'); writeManifest(root);
  const manifest = { project: REF, applied: ['202611240000_base.sql', '202611250001_base2.sql'] };
  return { root, manifest, gates };
}
const setup = () => { const f = fixture(); const { gates } = loadGates(f.root); const inv = migrationInventory(f.root, f.manifest, gates); f.setHash = migrationSetHash(f.root, gates, inv); f.procHash = sha(readFileSync(join(f.root, 'supabase/drafts/p/sha.txt'))); f.arts = {}; return f; };
const put = (f, kind, name, text) => { f.arts[kind] = { file: name, text }; };
const flush = (f, mutate) => {
  const dir = join(f.root, 'supabase/production-evidence'); mkdirSync(dir, { recursive: true });
  const idx = { schema: 1, artifacts: [] };
  for (const [kind, a] of Object.entries(f.arts)) { writeFileSync(join(dir, a.file), a.text); idx.artifacts.push({ kind, file: a.file, sha256: sha(a.text) }); }
  if (mutate) mutate(idx, dir);
  writeFileSync(join(dir, 'index.json'), JSON.stringify(idx));
};
const rehearsal = (f, o = {}) => JSON.stringify({ kind: 'rehearsal', projectRef: REF, environment: 'local-restore', migrationSetSha256: f.setHash, procedureManifestSha256: f.procHash, sourceBackupDumpSha256: 'c'.repeat(64), results: { ok: 86, fail: 0 }, createdAt: '2026-12-29T10:00:00Z', ...o });
const backup = (o = {}) => JSON.stringify({ kind: 'backup', projectRef: REF, mode: 'produccion', dumpSha256: 'd'.repeat(64), rolesSha256: 'e'.repeat(64), preflightSha256: 'f'.repeat(64), includesRolePasswords: false, directoryMode: '0700', contentFingerprints: true, createdAt: '2026-12-29T11:00:00Z', ...o });
const header = (f, o = {}) => ({ proyecto: REF, modo: 'produccion', commit: GOOD, fecha: '2026-12-29T14:00:00Z', migrationSetSha256: f.setHash, procedureManifestSha256: f.procHash, motor: 'MANUAL|false|{}', ...o });
const headerTxt = (h) => Object.entries(h).filter(([k]) => k !== 'migraciones').map(([k, v]) => `evidencia|${k}|${v}`).join('\n') + '\n';
const VERS = '202611240000,202611250001,202612080001,202612190001,202612200003';
const postcheck = (f, o = {}, extra = '', versions = VERS) => headerTxt(header(f, o)) + `migraciones|${versions}\ncheck|x|ok|true\npostcheck_ok|true\ncatalogue_ok|true\ncatalogue_parity|true\n${extra}`;
const archive = (f, o = {}, body) => headerTxt(header(f, { fecha: '2026-12-30T10:00:00Z', ...o })) + 'overdue|0\n' + (body ?? 'cron|job-archivado|*/15 * * * *|t|SELECT private.radarrisas_archive_finished_v1();\ncron_run|7|succeeded|2026-12-30T02:03:00Z|2026-12-30T02:03:05Z\narchived|ev1|2026-12-29|21:00:00|2026-12-30T02:03:02Z\n');
const full = (f) => { put(f, 'rehearsal', 'r.json', rehearsal(f)); put(f, 'backup', 'b.json', backup()); put(f, 'postcheck', 'p.txt', postcheck(f)); put(f, 'archive', 'a.txt', archive(f)); };
const run = (f, g = git()) => evaluateGates({ root: f.root, manifest: f.manifest, now: NOW, git: g });
const gate = (r, id) => [...r.pre, ...r.post].find((x) => x.id === id);
const done = (f) => rmSync(f.root, { recursive: true, force: true });

test('conversión de America/Santiago a UTC con horario de verano y de invierno', () => {
  assert.equal(new Date(santiagoToUtc('2026-12-22', '21:00')).toISOString(), '2026-12-23T00:00:00.000Z');
  assert.equal(new Date(santiagoToUtc('2026-07-01', '12:00')).toISOString(), '2026-07-01T16:00:00.000Z');
  assert.equal(new Date(santiagoToUtc('2026-12-29', '21:00') + 120 * 60000).toISOString(), '2026-12-30T02:00:00.000Z');
});

test('sin evidencia: promoción bloqueada y lanzamiento bloqueado; el conjunto efectivo NO incluye lo no verificado', () => {
  const f = setup(); const r = run(f);
  assert.equal(r.preOk, false); assert.equal(r.postOk, false);
  assert.deepEqual(r.effectiveApplied, [...f.manifest.applied].sort());
  assert.ok(r.pre.filter((g) => ['P1', 'P2', 'P3'].includes(g.id)).every((g) => g.ok));
  done(f);
});

test('solo evidencia previa: promoción posible, lanzamiento bloqueado por falta de evidencia posterior', () => {
  const f = setup(); put(f, 'rehearsal', 'r.json', rehearsal(f)); put(f, 'backup', 'b.json', backup()); flush(f);
  const r = run(f); assert.equal(r.preOk, true); assert.equal(r.postOk, false); assert.equal(gate(r, 'Q1').ok, false);
  assert.deepEqual(r.effectiveApplied, [...f.manifest.applied].sort()); done(f);
});

test('toda la evidencia válida: promoción y lanzamiento permitidos; conjunto efectivo = aplicadas + individuales + absorbidas netas (no las omitidas)', () => {
  const f = setup(); full(f); flush(f); const r = run(f);
  assert.equal(r.preOk, true); assert.equal(r.postOk, true);
  assert.ok(r.effectiveApplied.includes('202612190001_arch.sql') && r.effectiveApplied.includes('202612010001_abs1.sql'));
  assert.ok(!r.effectiveApplied.includes('202612010003_patch.sql'), 'una absorbida omitida no se declara aplicada');
  done(f);
});

test('inventario: enumeración reproducible y rechazo de archivos sin clase, en varias clases o inexistentes', () => {
  const f = setup(); const { gates } = loadGates(f.root); const ok = migrationInventory(f.root, f.manifest, gates);
  assert.equal(ok.total, 6); assert.equal(ok.applied, 2); assert.equal(ok.individual, 1); assert.equal(ok.absorbed, 3); assert.equal(ok.omitted, 1); assert.equal(ok.draft, 1); assert.equal(ok.ok, true);
  writeFileSync(join(f.root, 'supabase/migrations/202612150001_suelta.sql'), 'z');
  assert.equal(migrationInventory(f.root, f.manifest, gates).ok, false);
  assert.equal(gate(run(f), 'P2').ok, false);
  const f2 = setup(); const m2 = { ...f2.manifest, applied: [...f2.manifest.applied, '202612010001_abs1.sql'] };
  assert.equal(evaluateGates({ root: f2.root, manifest: m2, now: NOW, git: git() }).pre.find((g) => g.id === 'P2').ok, false); // aplicada y absorbida a la vez
  const f3 = setup(); writeFileSync(join(f3.root, 'supabase/migrations/202612020001_abs.sql'), 'q');
  const g3 = JSON.parse(readFileSync(join(f3.root, 'supabase/production-promotion-gates.json'), 'utf8')); g3.individual[1].draft = false; g3.individual[1].file = 'supabase/migrations/202612020001_abs.sql';
  assert.equal(migrationInventory(f3.root, f3.manifest, g3).ok, false); // versión distinta del nombre
  [f, f2, f3].forEach(done);
});

test('proyecto: el manifiesto debe apuntar al proyecto productivo y la política no puede tener la referencia de staging como productiva', () => {
  const f = setup(); assert.equal(evaluateGates({ root: f.root, manifest: { ...f.manifest, project: STG }, now: NOW, git: git() }).pre[0].ok, false);
  const g = JSON.parse(readFileSync(join(f.root, 'supabase/production-promotion-gates.json'), 'utf8')); g.project.ref = STG; writeFileSync(join(f.root, 'supabase/production-promotion-gates.json'), JSON.stringify(g));
  assert.equal(run(f).pre[0].ok, false); done(f);
});

const neg = (name, kind, build, gateId, mutate) => test(`rechaza: ${name}`, () => {
  const f = setup(); full(f); const a = build(f); put(f, kind, f.arts[kind].file, a); flush(f, mutate); const r = run(f);
  assert.equal(gate(r, gateId).ok, false, JSON.stringify(gate(r, gateId))); done(f);
});

// ---- ensayo (P4)
neg('ensayo de otro conjunto de migraciones', 'rehearsal', (f) => rehearsal(f, { migrationSetSha256: 'b'.repeat(64) }), 'P4');
neg('ensayo de otra versión del procedimiento', 'rehearsal', (f) => rehearsal(f, { procedureManifestSha256: 'b'.repeat(64) }), 'P4');
neg('ensayo con fallos', 'rehearsal', (f) => rehearsal(f, { results: { ok: 86, fail: 1 } }), 'P4');
neg('ensayo con pocas comprobaciones', 'rehearsal', (f) => rehearsal(f, { results: { ok: 10, fail: 0 } }), 'P4');
neg('ensayo que no es restauración local del respaldo', 'rehearsal', (f) => rehearsal(f, { environment: 'staging' }), 'P4');
neg('ensayo de otro proyecto (staging)', 'rehearsal', (f) => rehearsal(f, { projectRef: STG }), 'P4');
neg('ensayo vencido', 'rehearsal', (f) => rehearsal(f, { createdAt: '2026-12-01T00:00:00Z' }), 'P4');
neg('ensayo con fecha futura', 'rehearsal', (f) => rehearsal(f, { createdAt: '2027-01-05T00:00:00Z' }), 'P4');
neg('ensayo que menciona la referencia de staging', 'rehearsal', (f) => rehearsal(f, { nota: STG }), 'P4');
neg('ensayo sin respaldo de origen', 'rehearsal', (f) => rehearsal(f, { sourceBackupDumpSha256: 'xx' }), 'P4');
// ---- respaldo (P5)
neg('respaldo local/no productivo', 'backup', () => backup({ mode: 'local' }), 'P5');
neg('respaldo con contraseñas de roles', 'backup', () => backup({ includesRolePasswords: true }), 'P5');
neg('respaldo en directorio no 0700', 'backup', () => backup({ directoryMode: '0755' }), 'P5');
neg('respaldo sin huellas de contenido comercial', 'backup', () => backup({ contentFingerprints: false }), 'P5');
neg('respaldo de staging', 'backup', () => backup({ projectRef: STG }), 'P5');
neg('respaldo incompleto', 'backup', () => backup({ dumpSha256: undefined }), 'P5');
neg('respaldo vencido', 'backup', () => backup({ createdAt: '2026-12-20T00:00:00Z' }), 'P5');
// ---- postcheck (Q1)
neg('postcheck local', 'postcheck', (f) => postcheck(f, { modo: 'local' }), 'Q1');
neg('postcheck de staging', 'postcheck', (f) => postcheck(f, { proyecto: STG }), 'Q1');
neg('postcheck de otra versión del conjunto', 'postcheck', (f) => postcheck(f, { migrationSetSha256: '1'.repeat(64) }), 'Q1');
neg('postcheck con commit que no es antecesor', 'postcheck', (f) => postcheck(f, { commit: 'b'.repeat(40) }), 'Q1');
neg('postcheck vencido', 'postcheck', (f) => postcheck(f, { fecha: '2026-12-20T00:00:00Z' }), 'Q1');
neg('postcheck con postcheck_ok falso', 'postcheck', (f) => postcheck(f).replace('postcheck_ok|true', 'postcheck_ok|false'), 'Q1');
neg('postcheck con paridad de catálogo falsa', 'postcheck', (f) => postcheck(f).replace('catalogue_parity|true', 'catalogue_parity|false'), 'Q1');
neg('postcheck con una comprobación fallida', 'postcheck', (f) => postcheck(f, {}, 'check|permisos|ok|false\n'), 'Q1');
neg('postcheck con el motor activado', 'postcheck', (f) => postcheck(f, { motor: 'HYBRID|true|{}' }), 'Q1');
neg('postcheck sin la versión consolidada registrada', 'postcheck', (f) => postcheck(f, {}, '', '202611240000,202611250001,202612190001,202612200003'), 'Q1');
neg('postcheck con una migración absorbida registrada por separado', 'postcheck', (f) => postcheck(f, {}, '', VERS + ',202612010001'), 'Q1');
neg('postcheck con versiones no previstas', 'postcheck', (f) => postcheck(f, {}, '', VERS + ',202699999999'), 'Q1');
neg('postcheck sin la cabecera de evidencia', 'postcheck', () => 'postcheck_ok|true\ncatalogue_ok|true\ncatalogue_parity|true\n', 'Q1');
neg('postcheck que menciona la referencia de staging', 'postcheck', (f) => postcheck(f, {}, `nota|${STG}\n`), 'Q1');
// ---- archivado (Q2)
neg('archivado de otro conjunto', 'archive', (f) => archive(f, { migrationSetSha256: '1'.repeat(64) }), 'Q2');
neg('archivado local', 'archive', (f) => archive(f, { modo: 'local' }), 'Q2');
neg('archivado hecho por el job heredado (00:05, fuera de los 20 min)', 'archive', (f) => archive(f, {}, 'cron|job-archivado|*/15 * * * *|t|SELECT private.radarrisas_archive_finished_v1();\ncron_run|7|succeeded|2026-12-30T03:05:00Z|2026-12-30T03:05:01Z\narchived|ev1|2026-12-29|21:00:00|2026-12-30T03:05:00Z\n'), 'Q2');
neg('archivado antes del umbral de 120 minutos', 'archive', (f) => archive(f, {}, 'cron|job-archivado|*/15 * * * *|t|SELECT private.radarrisas_archive_finished_v1();\ncron_run|7|succeeded|2026-12-30T01:45:00Z|2026-12-30T01:45:05Z\narchived|ev1|2026-12-29|21:00:00|2026-12-30T01:45:02Z\n'), 'Q2');
neg('archivado anterior a la aplicación (postcheck)', 'archive', (f) => archive(f, {}, 'cron|job-archivado|*/15 * * * *|t|SELECT private.radarrisas_archive_finished_v1();\ncron_run|7|succeeded|2026-12-29T02:03:00Z|2026-12-29T02:03:05Z\narchived|ev0|2026-12-28|21:00:00|2026-12-29T02:03:02Z\n'), 'Q2');
neg('archivado sin ejecución exitosa del job que lo respalde', 'archive', (f) => archive(f, {}, 'cron|job-archivado|*/15 * * * *|t|SELECT private.radarrisas_archive_finished_v1();\ncron_run|7|failed|2026-12-30T02:03:00Z|2026-12-30T02:03:05Z\narchived|ev1|2026-12-29|21:00:00|2026-12-30T02:03:02Z\n'), 'Q2');
neg('archivado con el job heredado (hora en punto 5 y comando antiguo)', 'archive', (f) => archive(f, {}, 'cron|job-archivado|5 * * * *|t|SELECT public.archive_expired_events();\ncron_run|7|succeeded|2026-12-30T02:03:00Z|2026-12-30T02:03:05Z\narchived|ev1|2026-12-29|21:00:00|2026-12-30T02:03:02Z\n'), 'Q2');
neg('archivado con el job inactivo', 'archive', (f) => archive(f, {}, 'cron|job-archivado|*/15 * * * *|f|SELECT private.radarrisas_archive_finished_v1();\ncron_run|7|succeeded|2026-12-30T02:03:00Z|2026-12-30T02:03:05Z\narchived|ev1|2026-12-29|21:00:00|2026-12-30T02:03:02Z\n'), 'Q2');
neg('archivado sin ningún evento archivado', 'archive', (f) => archive(f, {}, 'cron|job-archivado|*/15 * * * *|t|SELECT private.radarrisas_archive_finished_v1();\ncron_run|7|succeeded|2026-12-30T02:03:00Z|2026-12-30T02:03:05Z\n'), 'Q2');
test('el archivado exige un postcheck válido: sin él Q2 falla aunque el archivo sea correcto', () => {
  const f = setup(); full(f); put(f, 'postcheck', 'p.txt', postcheck(f, { modo: 'local' })); flush(f); const r = run(f); assert.equal(gate(r, 'Q1').ok, false); assert.equal(gate(r, 'Q2').ok, false); done(f);
});

// ---- integridad del almacén
const mut = (name, fn, gateId = 'P4') => test(`integridad: ${name}`, () => {
  const f = setup(); full(f); flush(f, (idx, dir) => fn(idx, dir, f)); const r = run(f); assert.equal(gate(r, gateId).ok, false, JSON.stringify(gate(r, gateId))); done(f);
});
mut('archivo alterado tras indexarlo (SHA-256)', (idx, dir) => writeFileSync(join(dir, 'r.json'), rehearsal(setup(), { results: { ok: 99, fail: 0 } })));
mut('entrada duplicada (ambigua)', (idx) => idx.artifacts.push({ ...idx.artifacts.find((a) => a.kind === 'rehearsal') }));
mut('entrada sin SHA-256', (idx) => { idx.artifacts.find((a) => a.kind === 'rehearsal').sha256 = 'corto'; });
mut('ruta fuera del directorio de evidencia', (idx, dir, f) => { writeFileSync(join(f.root, 'fuera.json'), rehearsal(f)); const e = idx.artifacts.find((a) => a.kind === 'rehearsal'); e.file = '../../fuera.json'; e.sha256 = sha(rehearsal(f)); });
mut('enlace simbólico', (idx, dir, f) => { writeFileSync(join(f.root, 'real.json'), rehearsal(f)); rmSync(join(dir, 'r.json')); symlinkSync(join(f.root, 'real.json'), join(dir, 'r.json')); });
mut('falta el archivo indexado', (idx, dir) => rmSync(join(dir, 'r.json')));
mut('índice con estructura inválida', (idx) => { idx.schema = 2; });
test('integridad: sin índice no hay evidencia', () => { const f = setup(); const r = run(f); assert.ok([...r.pre, ...r.post].filter((g) => ['P4', 'P5', 'Q1', 'Q2'].includes(g.id)).every((g) => !g.ok)); done(f); });

test('cambiar un archivo del conjunto de migraciones invalida la evidencia previa (vinculación por contenido)', () => {
  const f = setup(); full(f); flush(f); assert.equal(run(f).preOk, true);
  writeFileSync(join(f.root, 'supabase/migrations/202612190001_arch.sql'), 'arch alterada');
  const r = run(f); assert.equal(gate(r, 'P4').ok, false); assert.equal(r.postOk, false); done(f);
});

test('cambiar el manifiesto del procedimiento invalida el ensayo (otra versión del procedimiento)', () => {
  const f = setup(); full(f); flush(f); writeFileSync(join(f.root, 'supabase/drafts/p/ctl.mjs'), 'control v2'); writeManifest(f.root); // el control cambió y el manifiesto se regeneró
  const r = run(f); assert.equal(gate(r, 'P4').ok, false); assert.equal(gate(r, 'Q1').ok, false); assert.equal(gate(r, 'Q2').ok, false); done(f);
});

test('sin dependencia circular: la evidencia sigue válida tras añadirla al repositorio (un commit posterior) porque se vincula por contenido', () => {
  const f = setup(); full(f);
  execFileSync('git', ['-C', f.root, 'init', '-q']); execFileSync('git', ['-C', f.root, 'add', '-A']);
  const c = (m) => execFileSync('git', ['-C', f.root, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', m, '--allow-empty']);
  c('base'); const base = execFileSync('git', ['-C', f.root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  put(f, 'postcheck', 'p.txt', postcheck(f, { commit: base })); put(f, 'archive', 'a.txt', archive(f, { commit: base })); flush(f);
  execFileSync('git', ['-C', f.root, 'add', '-A']); c('evidencia'); // HEAD ya no es el commit registrado
  const r = evaluateGates({ root: f.root, manifest: f.manifest, now: NOW, git: makeGit(f.root) });
  assert.equal(r.preOk, true); assert.equal(r.postOk, true);
  const r2 = evaluateGates({ root: f.root, manifest: f.manifest, now: NOW, git: git([]) }); assert.equal(r2.postOk, false); // commit no antecesor
  done(f);
});

test('el control real sigue BLOQUEADO y sin evidencia productiva en el repositorio', () => {
  const r = spawnSync('node', ['scripts/check-production-promotion.mjs'], { encoding: 'utf8' });
  assert.equal(r.stdout.split('\n')[0], 'Promoción a producción: BLOQUEADA'); assert.match(r.stdout, /Lanzamiento: BLOQUEADO/); assert.notEqual(r.status, 0);
  const l = spawnSync('node', ['scripts/check-production-promotion.mjs', '--require-launch'], { encoding: 'utf8' }); assert.notEqual(l.status, 0);
  const h = spawnSync('node', ['scripts/check-production-promotion.mjs', '--migration-set-hash'], { encoding: 'utf8' }); assert.match(h.stdout.trim(), /^[0-9a-f]{64}$/);
  const e = spawnSync('git', ['ls-files', 'supabase/production-evidence'], { encoding: 'utf8' }); assert.equal(e.stdout.trim(), '');
});

// ---- cambios sin regenerar el manifiesto, y evidencia invalidada por cambios relevantes con independencia de su antigüedad
test('P6: cambiar el control o la política sin regenerar el manifiesto bloquea la promoción', () => {
  const f = setup(); full(f); flush(f); assert.equal(gate(run(f), 'P6').ok, true);
  writeFileSync(join(f.root, 'supabase/drafts/p/ctl.mjs'), 'control alterado'); const r = run(f); assert.equal(gate(r, 'P6').ok, false); assert.equal(r.preOk, false); done(f);
});
test('P6: el manifiesto debe listar el control exigido', () => {
  const f = setup(); writeFileSync(join(f.root, 'supabase/drafts/p/sha.txt'), readFileSync(join(f.root, 'supabase/drafts/p/sha.txt'), 'utf8').split('\n').filter((l) => !l.includes('ctl.mjs')).join('\n')); assert.equal(gate(run(f), 'P6').ok, false); done(f);
});
for (const [what, file, text] of [['una migración individual', 'supabase/migrations/202612190001_arch.sql', 'otra'], ['la consolidada', 'supabase/consolidated/202612080001_cons.sql', '-- ===== 202612010001_abs1.sql =====\n-- ===== 202612010002_abs2.sql =====\n-- ===== 202612010003_patch.sql: omitida (x) =====\nmodificada\n'], ['una reversión', 'supabase/rollback/202612190001_arch_rb.sql', 'otra']]) {
  test(`un cambio en ${what} invalida TODA la evidencia (previa y posterior) aunque sea reciente`, () => {
    const f = setup(); full(f); flush(f); assert.equal(run(f).postOk, true);
    writeFileSync(join(f.root, file), text); writeManifest(f.root); const r = run(f);
    for (const id of ['P4', 'Q1', 'Q2']) assert.equal(gate(r, id).ok, false, id); done(f);
  });
}
test('un cambio del procedimiento/control (manifiesto regenerado) invalida postcheck y archivado, no solo el ensayo', () => {
  const f = setup(); full(f); flush(f); writeFileSync(join(f.root, 'supabase/drafts/p/ctl.mjs'), 'control v2'); writeManifest(f.root);
  const r = run(f); for (const id of ['P4', 'Q1', 'Q2']) assert.equal(gate(r, id).ok, false, id); done(f);
});

// ---- veredictos
test('Q1 es obligatorio antes de promover el código; Q2 solo para el lanzamiento', () => {
  const g = (preOk, postcheckOk, postOk) => ({ preOk, postcheckOk, postOk });
  assert.deepEqual(verdicts({ staticCompatible: true, gates: g(true, false, false) }), { promotionOk: false, launchOk: false });
  assert.deepEqual(verdicts({ staticCompatible: true, gates: g(false, true, false) }), { promotionOk: false, launchOk: false });
  assert.deepEqual(verdicts({ staticCompatible: true, gates: g(true, true, false) }), { promotionOk: true, launchOk: false });
  assert.deepEqual(verdicts({ staticCompatible: true, gates: g(true, true, true) }), { promotionOk: true, launchOk: true });
  assert.deepEqual(verdicts({ staticCompatible: false, gates: g(true, true, true) }), { promotionOk: false, launchOk: false });
  const f = setup(); put(f, 'rehearsal', 'r.json', rehearsal(f)); put(f, 'backup', 'b.json', backup()); put(f, 'archive', 'a.txt', archive(f)); flush(f); // previas + archivado, sin Q1
  const r = run(f); assert.equal(verdicts({ staticCompatible: true, gates: r }).promotionOk, false); assert.equal(gate(r, 'Q2').ok, false); done(f);
});

// ---- criterio (e): un cron correcto sin eventos elegibles no basta; debe haber un evento real que alcanzó el umbral y fue archivado por el job nuevo
test('(e): una ejecución exitosa del job sin ningún evento archivado NO satisface Q2', () => {
  const f = setup(); full(f); put(f, 'archive', 'a.txt', archive(f, {}, 'cron|job-archivado|*/15 * * * *|t|SELECT private.radarrisas_archive_finished_v1();\ncron_run|7|succeeded|2026-12-30T02:03:00Z|2026-12-30T02:03:05Z\ncron_run|8|succeeded|2026-12-30T02:18:00Z|2026-12-30T02:18:05Z\n')); flush(f);
  assert.equal(gate(run(f), 'Q2').ok, false); done(f);
});
test('(e): un evento que aún no alcanzó el umbral (archivado en otro ciclo) o un evento antiguo ya archivado no satisfacen Q2', () => {
  const f = setup(); full(f); put(f, 'archive', 'a.txt', archive(f, {}, 'cron|job-archivado|*/15 * * * *|t|SELECT private.radarrisas_archive_finished_v1();\ncron_run|7|succeeded|2026-12-30T02:03:00Z|2026-12-30T02:03:05Z\narchived|ev9|2026-12-20|21:00:00|2026-12-21T02:03:00Z\n')); flush(f);
  assert.equal(gate(run(f), 'Q2').ok, false); done(f);
});
test('(e): Q2 positivo identifica el evento real y el retraso respecto del umbral', () => {
  const f = setup(); full(f); flush(f); assert.match(gate(run(f), 'Q2').detail, /evento ev1/); done(f);
});

// ---- evidencia sin secretos, datos personales, hashes de contraseña ni volcados
for (const [name, bad] of [['un JWT', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghij'], ['un hash bcrypt', '$2a$10$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUV'], ['un correo', 'persona@ejemplo.cl'], ['una clave privada', '-----BEGIN PRIVATE KEY-----'], ['una cadena de conexión', 'postgresql://usuario:clave@host/db'], ['un volcado SQL', 'COPY public.events (id) FROM stdin;'], ['un volcado binario', 'PGDMP'], ['un campo de credenciales', 'encrypted_password'], ['una clave de API', 'sb_secret_abcdefghijkl']]) {
  test(`evidencia rechazada si contiene ${name}`, () => {
    for (const [kind, gid, mk] of [['postcheck', 'Q1', (f) => postcheck(f, {}, `nota|${bad}\n`)], ['archive', 'Q2', (f) => archive(f, {}, undefined) + `nota|${bad}\n`], ['rehearsal', 'P4', (f) => rehearsal(f, { nota: bad })], ['backup', 'P5', () => backup({ nota: bad })]]) {
      const f = setup(); full(f); put(f, kind, f.arts[kind].file, mk(f)); flush(f); const r = run(f); assert.equal(gate(r, gid).ok, false, kind); assert.match(gate(r, gid).detail, /rechazada por contener/); done(f);
    }
  });
}
test('evidencia demasiado grande (no resumida) se rechaza', () => {
  const f = setup(); full(f); put(f, 'postcheck', 'p.txt', postcheck(f) + 'x|' + 'a'.repeat(1100000) + '\n'); flush(f); assert.equal(gate(run(f), 'Q1').ok, false); done(f);
});
test('el escáner no da falsos positivos con el contenido legítimo de las evidencias', () => {
  const f = setup(); for (const x of [rehearsal(f), backup(), postcheck(f), archive(f)]) assert.equal(sensitiveReason(x), null);
});
for (const kind of ['postcheck', 'archive']) {
  test(`${kind}: alterado tras indexarlo y vencido se rechazan`, () => {
    const f = setup(); full(f); flush(f, (idx, dir) => writeFileSync(join(dir, f.arts[kind].file), f.arts[kind].text + 'x|y\n'));
    assert.equal(gate(run(f), kind === 'postcheck' ? 'Q1' : 'Q2').ok, false); done(f);
    const g = setup(); full(g); put(g, kind, g.arts[kind].file, kind === 'postcheck' ? postcheck(g, { fecha: '2026-12-20T00:00:00Z' }) : archive(g, { fecha: '2026-12-20T00:00:00Z' })); flush(g);
    assert.equal(gate(run(g), kind === 'postcheck' ? 'Q1' : 'Q2').ok, false); done(g);
  });
}
test('el manifiesto real del procedimiento exige el control y la política, y coincide con los archivos', () => {
  const r = spawnSync('node', ['scripts/check-production-promotion.mjs', '--json'], { encoding: 'utf8' }); const d = JSON.parse(r.stdout);
  const p6 = d.gates.pre.find((g) => g.id === 'P6'); assert.equal(p6.ok, true, p6.detail);
});

// Fuentes del catálogo productivo: la consolidada sustituye a las absorbidas y ninguna omitida figura como ejecutada.
const APLICADAS = ['supabase/migrations/202611240000_base.sql', 'supabase/migrations/202611250001_base2.sql'];
test('fuentes: con Q1 válido son aplicadas + consolidada + individuales, sin archivos absorbidos ni omitidos', () => {
  const f = setup(); full(f); flush(f); const r = run(f);
  assert.deepEqual(r.effectiveSources, [...APLICADAS, 'supabase/consolidated/202612080001_cons.sql', 'supabase/migrations/202612190001_arch.sql', 'supabase/drafts/p/202612200003_rev.sql']);
  assert.ok(!r.effectiveApplied.includes('202612010003_patch.sql')); done(f);
});
const soloAplicadas = (name, build) => test(`fuentes: ${name} -> Q1 rechazado, solo aplicadas, promoción bloqueada`, () => {
  const f = setup(); full(f); build(f); flush(f); const r = run(f);
  assert.equal(r.postcheckOk, false); assert.deepEqual(r.effectiveSources, APLICADAS);
  assert.equal(verdicts({ staticCompatible: true, gates: r }).promotionOk, false); done(f);
});
soloAplicadas('falta Q1', (f) => { delete f.arts.postcheck; });
soloAplicadas('catalogue_parity false', (f) => put(f, 'postcheck', 'p.txt', postcheck(f).replace('catalogue_parity|true', 'catalogue_parity|false')));
soloAplicadas('catalogue_ok false', (f) => put(f, 'postcheck', 'p.txt', postcheck(f).replace('catalogue_ok|true', 'catalogue_ok|false')));
soloAplicadas('consolidada sin registrar', (f) => put(f, 'postcheck', 'p.txt', postcheck(f, {}, '', VERS.replace('202612080001,', ''))));
soloAplicadas('omitida registrada como ejecutada', (f) => put(f, 'postcheck', 'p.txt', postcheck(f, {}, '', `${VERS},202612010003`)));
soloAplicadas('postcheck local', (f) => put(f, 'postcheck', 'p.txt', postcheck(f, { modo: 'local' })));

test('fuentes reales: la consolidada define las funciones de la migración omitida 202612010002; si una falta, sigue faltando', async () => {
  const { buildCatalogue } = await import('../lib/promotion-check.mjs');
  const root = new URL('../../', import.meta.url);
  const { gates } = loadGates(decodeURIComponent(root.pathname));
  const sql = readFileSync(new URL(gates.consolidation.file, root), 'utf8');
  const names = ['private.radarrisas_informational_v1', 'private.radarrisas_evaluation_context_v1'];
  const full = buildCatalogue([{ file: gates.consolidation.file, sql }]);
  for (const n of names) assert.ok(full.functions.has(n), n);
  const cut = sql.replaceAll('FUNCTION private.radarrisas_informational_v1(', 'FUNCTION private.ausente_v1(');
  assert.notEqual(cut, sql);
  assert.ok(!buildCatalogue([{ file: gates.consolidation.file, sql: cut }]).functions.has(names[0]));
});

// ---- un archivado correcto no compensa otro prematuro, tardío o ilegible, ni un evento vencido sin archivar
const OK_BODY = 'cron|job-archivado|*/15 * * * *|t|SELECT private.radarrisas_archive_finished_v1();\ncron_run|7|succeeded|2026-12-30T02:03:00Z|2026-12-30T02:03:05Z\narchived|ev1|2026-12-29|21:00:00|2026-12-30T02:03:02Z\n';
for (const [name, extra, why] of [
  ['otro archivado prematuro', 'archived|ev2|2026-12-30|20:30:00|2026-12-30T01:00:00Z\n', /antes del umbral/],
  ['otro archivado tardío', 'archived|ev3|2026-12-29|18:00:00|2026-12-30T02:03:02Z\n', /archivado tarde/],
  ['una línea de archivado ilegible', 'archived|ev4|2026-12-29|??|x\n', /ilegible/],
]) test(`Q2 rechaza: un archivado correcto junto a ${name}`, () => {
  const f = setup(); full(f); put(f, 'archive', 'a.txt', archive(f, {}, OK_BODY + extra)); flush(f);
  const q2 = gate(run(f), 'Q2'); assert.equal(q2.ok, false); assert.match(q2.detail, why); done(f);
});
for (const [name, edit] of [['con un evento vencido sin archivar', (x) => x.replace('overdue|0', 'overdue|1')], ['sin la línea de vencidos', (x) => x.replace('overdue|0\n', '')], ['con la línea de vencidos repetida', (x) => x + 'overdue|0\n']]) {
  test(`Q2 rechaza: evidencia ${name}`, () => {
    const f = setup(); full(f); put(f, 'archive', 'a.txt', edit(archive(f))); flush(f);
    const q2 = gate(run(f), 'Q2'); assert.equal(q2.ok, false); assert.match(q2.detail, /incompleto/); done(f);
  });
}

// ---- recertificación posterior al 30-12: límites de vigencia con fechas futuras (evidencia sintética en un directorio temporal)
const at = (iso, plusHours = 0, plusMs = 0) => new Date(Date.parse(iso) + plusHours * 3600000 + plusMs).toISOString().replace(/\.000Z$/, 'Z');
function recert({ p4 = '2027-01-02T12:00:00Z', p5 = '2027-01-05T10:00:00Z', q1 = '2027-01-05T11:00:00Z', q2 = '2027-01-07T12:00:00Z', ev = ['2027-01-06', '21:00:00', '2027-01-07T02:00:05Z'] } = {}) {
  const f = setup();
  put(f, 'rehearsal', 'r.json', rehearsal(f, { createdAt: p4 })); put(f, 'backup', 'b.json', backup({ createdAt: p5 })); put(f, 'postcheck', 'p.txt', postcheck(f, { fecha: q1 }));
  put(f, 'archive', 'a.txt', archive(f, { fecha: q2 }, `cron|job-archivado|*/15 * * * *|t|SELECT private.radarrisas_archive_finished_v1();\ncron_run|9|succeeded|${at(ev[2], 0, -5000)}|${at(ev[2], 0, 5000)}\narchived|ev1|${ev[0]}|${ev[1]}|${ev[2]}\n`));
  flush(f);
  return { f, check: (now) => { const r = evaluateGates({ root: f.root, manifest: f.manifest, now: Date.parse(now), git: git() }); return Object.fromEntries([...r.pre, ...r.post].map((g) => [g.id, g.ok])); } };
}
test('recertificación en enero de 2027: con las cuatro evidencias renovadas todo vuelve a aprobar', () => {
  const r = recert(); const v = r.check('2027-01-07T13:00:00Z'); assert.ok(Object.values(v).every(Boolean), JSON.stringify(v)); done(r.f);
});
for (const [id, start, hours, when] of [['P5', '2027-01-05T10:00:00Z', 72, {}], ['Q1', '2027-01-05T11:00:00Z', 72, {}], ['P4', '2027-01-02T12:00:00Z', 168, {}]]) {
  test(`vigencia de ${id}: válida justo a las ${hours} h y vencida un segundo después`, () => {
    const r = recert(when); assert.equal(r.check(at(start, hours))[id], true); assert.equal(r.check(at(start, hours, 1000))[id], false); done(r.f);
  });
}
test('vigencia de Q2: con Q1 aún válida, la evidencia de archivado vence a las 168 h de su recogida', () => {
  const r = recert({ q1: '2027-01-12T11:00:00Z', q2: '2027-01-07T12:00:00Z', ev: ['2027-01-12', '21:00:00', '2027-01-13T02:00:05Z'] });
  assert.equal(r.check('2027-01-14T12:00:00Z').Q2, true); assert.equal(r.check('2027-01-14T12:00:01Z').Q2, false); done(r.f);
});
test('Q2 depende de Q1: al vencer Q1 cae Q2 aunque el archivo de archivado siga reciente', () => {
  const r = recert(); const v = r.check(at('2027-01-05T11:00:00Z', 72, 1000)); assert.equal(v.Q1, false); assert.equal(v.Q2, false); done(r.f);
});
test('renovar Q1 después del archivado invalida Q2: hace falta un archivado posterior a la nueva Q1', () => {
  const r = recert({ q1: '2027-01-07T11:00:00Z' }); const v = r.check('2027-01-07T13:00:00Z'); assert.equal(v.Q1, true); assert.equal(v.Q2, false); done(r.f);
});
test('archivado de un evento que cruza el adelanto de reloj de septiembre: el umbral se calcula en hora de Santiago', () => {
  const base = { p4: '2027-09-04T12:00:00Z', p5: '2027-09-04T12:00:00Z', q1: '2027-09-04T13:00:00Z', q2: '2027-09-05T12:00:00Z' };
  const ok = recert({ ...base, ev: ['2027-09-04', '23:00:00', '2027-09-05T05:00:05Z'] }); assert.equal(ok.check('2027-09-05T13:00:00Z').Q2, true); done(ok.f);
  const early = recert({ ...base, ev: ['2027-09-04', '23:00:00', '2027-09-05T04:00:05Z'] }); assert.equal(early.check('2027-09-05T13:00:00Z').Q2, false); done(early.f);
});
