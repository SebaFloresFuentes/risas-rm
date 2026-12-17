#!/usr/bin/env node
// Genera el PAQUETE DE EJECUCIÓN (solo staging) de la corrección compensatoria. No se conecta a ninguna base ni ejecuta SQL:
// escribe archivos locales (modo 0600 en una carpeta 0700 fuera de git), los verifica con el verificador independiente y
// registra el SHA-256 de cada uno. El propietario revisa y ejecuta los archivos desde el editor SQL de Supabase.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, chmodSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { STAGING_REF, assertStaging, buildApplySql, buildRevertSql, buildSnapshotSql, checkEmittedSql, planCompensation, renderReport, sha256 } from './lib/compensate-comedian-show.mjs';
import { buildPostVerificationSql, buildPrevalidationSql } from './lib/compensation-package.mjs';

const args = process.argv.slice(2);
const opt = n => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const fail = m => { console.error(`ERROR: ${m}`); process.exit(2); };
const read = p => { try { return readFileSync(resolve(p), 'utf8'); } catch { fail(`No se pudo leer ${p}`); } };
const json = p => { try { return JSON.parse(read(p)); } catch { fail(`JSON inválido: ${p}`); } };
try { assertStaging(opt('project-ref') ?? STAGING_REF); } catch (e) { fail(e.message); }
for (const r of ['scope', 'snapshot', 'normalized', 'triggers', 'expect', 'out-dir']) if (!opt(r)) fail(`Falta --${r}`);

const scope = json(opt('scope')), snapshot = json(opt('snapshot')), triggers = json(opt('triggers'));
const plan = planCompensation({ scopeIds: scope, snapshot, normalized: json(opt('normalized')) });
// El propietario autorizó una cifra concreta: si el plan difiere, no se genera ningún paquete.
const expected = Object.fromEntries(opt('expect').split(',').map(p => p.split('=')).map(([k, v]) => [k, Number(v)]));
for (const [k, v] of Object.entries(expected)) if (plan.resumen[k] !== v) fail(`El plan difiere de lo autorizado: ${k}=${plan.resumen[k]} (esperado ${v}). No se genera el paquete.`);

const byStatus = Object.entries(snapshot.reduce((a, r) => ({ ...a, [r.review_status]: (a[r.review_status] ?? 0) + 1 }), {})).sort().map(([k, v]) => `${k}=${v}`).join(',');
const totals = { total: opt('total-rows') ?? '', byStatus: opt('by-status') ?? byStatus };
const ids = plan.filas.filter(r => ['corregible', 'ya_aplicada'].includes(r.estado)).map(r => r.id);
const files = {
  '01-prevalidacion-SOLO-LECTURA.sql': buildPrevalidationSql({ plan, snapshot, triggers, totals }),
  '02-respaldo-actualizado-SOLO-LECTURA.sql': buildSnapshotSql(scope, { pretty: false }),
  '03-ensayo-ROLLBACK.sql': buildApplySql(plan, { rehearsal: true }),
  '04-aplicar-COMMIT.sql': buildApplySql(plan, { commit: true }),
  '05-revertir-COMMIT.sql': buildRevertSql(plan, { commit: true }),
  '06-verificacion-posterior-SOLO-LECTURA.sql': buildPostVerificationSql({ plan, snapshot, triggers, totals }),
};
for (const [name, kind] of [['03-ensayo-ROLLBACK.sql', 'aplicar'], ['04-aplicar-COMMIT.sql', 'aplicar'], ['05-revertir-COMMIT.sql', 'revertir']]) {
  const c = checkEmittedSql(files[name], { kind, expectedIds: ids });
  if (!c.ok) fail(`${name} no pasa el verificador: ${c.problems.join('; ')}`);
}
if (/\ncommit;/.test(files['03-ensayo-ROLLBACK.sql'])) fail('El ensayo contiene COMMIT');
for (const n of ['01-prevalidacion-SOLO-LECTURA.sql', '02-respaldo-actualizado-SOLO-LECTURA.sql', '06-verificacion-posterior-SOLO-LECTURA.sql']) if (/\b(insert|update|delete|truncate|drop|alter|create|grant|commit)\b/i.test(files[n].split('\n').filter(l => !l.startsWith('--')).join('\n').replace(/'[^']*'/g, "''"))) fail(`${n} no es de solo lectura`);

// Procedencia: commit exacto del código que genera el paquete y hash de cada archivo fuente. Con --require-clean se niega a
// generar si el código fuente tiene cambios sin commit (así el paquete queda atado a un commit reproducible).
const repo = resolve(fileURLToPath(new URL('..', import.meta.url)));
const git = (...a) => { try { return execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' }).trim(); } catch { return ''; } };
const SOURCES = ['scripts/build-compensation-package-staging.mjs', 'scripts/lib/compensate-comedian-show.mjs', 'scripts/lib/compensation-package.mjs', 'scripts/lib/event-normalization.mjs', 'scripts/compensate-comedian-show-staging.mjs', 'data/comedians.json'];
const dirty = git('status', '--porcelain', '--', ...SOURCES);
if (process.argv.includes('--require-clean') && (dirty || !git('rev-parse', 'HEAD'))) fail('El código fuente tiene cambios sin commit (o no hay repositorio): no se genera un paquete sin procedencia reproducible.');
const provenance = { commit: git('rev-parse', 'HEAD') || 'desconocido', rama: git('rev-parse', '--abbrev-ref', 'HEAD') || 'desconocida', codigo_sin_cambios_pendientes: !dirty, node: process.version, archivos_fuente: Object.fromEntries(SOURCES.map(f => [f, existsSync(join(repo, f)) ? createHash('sha256').update(readFileSync(join(repo, f))).digest('hex') : 'ausente'])) };

const out = resolve(opt('out-dir'));
if (existsSync(out) && readdirSync(out).length) fail(`${out} no está vacía`);
mkdirSync(out, { recursive: true, mode: 0o700 }); chmodSync(out, 0o700);
const put = (name, text) => writeFileSync(join(out, name), text, { mode: 0o600 });
for (const [name, text] of Object.entries(files)) put(name, text);
put('respaldo-original-completo.json', JSON.stringify(opt('backup') ? json(opt('backup')) : snapshot, null, 1) + '\n');
const meta = { proyecto: STAGING_REF, sha256_alcance: sha256(read(opt('scope'))), sha256_instantanea: sha256(read(opt('snapshot'))), sha256_datos_normalizados: sha256(read(opt('normalized'))), generado: new Date().toISOString(), procedencia: provenance };
put('informe-plan.md', renderReport(plan, { modo: 'PAQUETE DE EJECUCIÓN (sin ejecutar)', ...meta }) + '\n');
put('PROCEDENCIA.md', ['# Procedencia del paquete', '', `- Commit del código generador: \`${provenance.commit}\` (rama \`${provenance.rama}\`)`, `- Código sin cambios pendientes al generar: ${provenance.codigo_sin_cambios_pendientes ? 'sí' : '**NO**'}`, `- Generado: ${meta.generado} con Node ${provenance.node}`, `- Proyecto destino: ${STAGING_REF} (solo staging)`, `- SHA-256 del alcance: ${meta.sha256_alcance}`, `- SHA-256 de la instantánea (respaldo usado): ${meta.sha256_instantanea}`, `- SHA-256 de los datos normalizados: ${meta.sha256_datos_normalizados}`, '', '## Archivos fuente (SHA-256)', ...Object.entries(provenance.archivos_fuente).map(([f, h]) => `- ${f}: ${h}`), '', 'Verificación: `git -C <repo> cat-file -t <commit>` y comparar cada hash con `shasum -a 256 <archivo>` en ese commit.', ''].join('\n'));
put('plan.json', JSON.stringify({ meta, plan }, null, 2) + '\n');
if (opt('readme')) put('LEEME.md', read(opt('readme')));
const fileSha = n => createHash('sha256').update(readFileSync(join(out, n))).digest('hex'); // bytes exactos del archivo, igual que `shasum -a 256`
const sums = readdirSync(out).sort().map(n => `${fileSha(n)}  ${n}`).join('\n') + '\n';
put('SHA256SUMS.txt', sums);
console.log(`Paquete generado en ${out}\n${plan.resumen.corregible} corregibles · ${plan.resumen.bloqueada} bloqueadas · ${plan.resumen.no_reproducible} no reproducibles. No se ejecutó nada.`);
