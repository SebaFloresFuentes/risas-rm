#!/usr/bin/env node
// Corrección compensatoria de artista y espectáculo (solo staging). DRY-RUN por defecto y 100 % local:
// no abre conexiones, no lee .env ni secretos y NUNCA escribe en una base. El SQL generado lo ejecuta el
// propietario, con autorización expresa, tras revisar el informe. Ver scripts/lib/compensate-comedian-show.mjs.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { STAGING_REF, assertStaging, buildApplySql, checkEmittedSql, buildRevertSql, buildSnapshotSql, planCompensation, renderReport, sha256 } from './lib/compensate-comedian-show.mjs';

const args = process.argv.slice(2);
const flag = name => args.includes(`--${name}`);
const opt = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const fail = message => { console.error(`ERROR: ${message}`); process.exit(2); };
const read = path => { try { return readFileSync(resolve(path), 'utf8'); } catch { fail(`No se pudo leer ${path}`); } };

const json = path => { try { return JSON.parse(read(path)); } catch { fail(`JSON inválido: ${path}`); } };
try { assertStaging(opt('project-ref') ?? STAGING_REF); } catch (e) { fail(e.message); }
if (flag('commit-sql') && !flag('emit-sql')) fail('--commit-sql requiere --emit-sql');
if (flag('emit-sql') && !opt('out-dir')) fail('--emit-sql requiere --out-dir');
if (opt('check-sql')) {
  // Verificación independiente del generador: se ejecuta ANTES de aplicar cualquier SQL emitido.
  const sqlText = read(opt('check-sql'));
  const planDoc = opt('plan') ? json(opt('plan')) : null;
  const kind = opt('kind') ?? 'aplicar';
  if (!['aplicar', 'revertir'].includes(kind)) fail('--kind debe ser aplicar o revertir');
  const result = checkEmittedSql(sqlText, { kind, expectedIds: planDoc ? planDoc.plan.filas.filter(r => ['corregible', 'ya_aplicada'].includes(r.estado)).map(r => r.id) : null, expectedSha256: planDoc?.sql_sha256?.[kind] ?? null });
  console.log(result.ok ? `OK: ${kind}.sql cumple las protecciones (${result.commit ? 'termina en COMMIT' : 'termina en ROLLBACK'}).` : `RECHAZADO:\n- ${result.problems.join('\n- ')}`);
  process.exit(result.ok ? 0 : 3);
}
if (!opt('scope')) fail('Uso: --scope <ids.json> [--snapshot <filas.json> --normalized <normalized-candidates.json>] [--print-snapshot-sql] [--out-dir <dir>] [--emit-sql [--commit-sql]]');

const scopeText = read(opt('scope'));
let scope;
try { scope = JSON.parse(scopeText); } catch { fail('JSON inválido en --scope'); }
if (flag('print-snapshot-sql')) { console.log(buildSnapshotSql(scope)); process.exit(0); }
if (!opt('snapshot') || !opt('normalized')) fail('Faltan --snapshot y --normalized');

const snapshotText = read(opt('snapshot'));
const normalizedText = read(opt('normalized'));
let plan;
try { plan = planCompensation({ scopeIds: scope, snapshot: JSON.parse(snapshotText), normalized: JSON.parse(normalizedText) }); } catch (e) { fail(e.message); }
const catalogueSha = opt('catalogue') ? sha256(read(opt('catalogue'))) : 'no indicado';
const meta = { modo: flag('emit-sql') ? 'EMISIÓN DE SQL (sin ejecutar)' : 'DRY-RUN', proyecto: STAGING_REF, sha256_alcance: sha256(scopeText), sha256_instantanea_respaldo: sha256(snapshotText), sha256_datos_normalizados: sha256(normalizedText), sha256_catalogo: catalogueSha, normalizado_generado: JSON.parse(normalizedText).generatedAt ?? 'n/d' };
const report = renderReport(plan, meta);
console.log(report);

const out = opt('out-dir');
if (out) {
  const dir = resolve(out);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, 'informe.md'), report + '\n', { mode: 0o600 });
  writeFileSync(join(dir, 'respaldo-instantanea.json'), snapshotText, { mode: 0o600 });
  if (!flag('emit-sql')) writeFileSync(join(dir, 'plan.json'), JSON.stringify({ meta, plan }, null, 2) + '\n', { mode: 0o600 });
  if (flag('emit-sql')) {
    const commit = flag('commit-sql');
    const applySql = buildApplySql(plan, { commit, meta }), revertSql = buildRevertSql(plan, { commit, meta });
    const ids = plan.filas.filter(r => ['corregible', 'ya_aplicada'].includes(r.estado)).map(r => r.id);
    for (const [kind, sql] of [['aplicar', applySql], ['revertir', revertSql]]) { const c = checkEmittedSql(sql, { kind, expectedIds: ids }); if (!c.ok) fail(`El SQL generado no pasa su propia verificación: ${c.problems.join('; ')}`); }
    writeFileSync(join(dir, 'aplicar.sql'), applySql, { mode: 0o600 });
    writeFileSync(join(dir, 'revertir.sql'), revertSql, { mode: 0o600 });
    writeFileSync(join(dir, 'plan.json'), JSON.stringify({ meta, plan, sql_sha256: { aplicar: sha256(applySql), revertir: sha256(revertSql) } }, null, 2) + '\n', { mode: 0o600 });
    console.log(`\nSQL generado en ${dir} (${commit ? 'COMMIT' : 'ROLLBACK de ensayo'}). No se ejecutó nada.`);
  }
}
if (!flag('emit-sql')) console.log('\nDRY-RUN: no se escribió SQL ni se tocó ninguna base.');
