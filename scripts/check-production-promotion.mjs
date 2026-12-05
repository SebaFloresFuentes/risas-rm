// Read-only promotion check: would the code on this branch work against the
// migrations declared as applied in production? Reads local files only; never
// connects to Supabase, GitHub or Vercel.
//
//   node scripts/check-production-promotion.mjs [--json]
//
// Exit codes: 0 compatible, 1 blocking findings, 2 configuration error.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCatalogue, extractUsage, analyse, workflowEntryScripts, relativeImports } from './lib/promotion-check.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const fail = (message) => { console.error(message); process.exit(2); };

const manifest = JSON.parse(read('supabase/production-migrations.json'));
const migrationDir = 'supabase/migrations';
const allMigrations = readdirSync(join(root, migrationDir)).filter((f) => f.endsWith('.sql')).sort();
for (const f of manifest.applied) if (!allMigrations.includes(f)) fail(`El manifiesto declara una migración inexistente: ${f}`);
const load = (files) => files.map((f) => ({ file: f, sql: read(`${migrationDir}/${f}`) }));
const production = buildCatalogue(load(manifest.applied));
const branch = buildCatalogue(load(allMigrations));
const knownFunctionNames = new Set([...branch.functions.keys()].filter((k) => k.startsWith('public.')).map((k) => k.split('.')[1]));

// Code surface: scripts reachable from production workflows, plus the site.
const pkg = JSON.parse(read('package.json')).scripts;
const entries = new Set();
for (const wf of manifest.productionWorkflows) {
  for (const s of workflowEntryScripts(read(`.github/workflows/${wf}`), pkg)) entries.add(s);
}
const files = new Set();
const queue = [...entries];
while (queue.length) {
  const file = queue.pop();
  if (files.has(file)) continue;
  if (!existsSync(join(root, file))) fail(`Script referenciado inexistente: ${file}`);
  files.add(file);
  for (const spec of relativeImports(read(file))) {
    const target = relative(root, resolve(root, dirname(file), spec));
    if (/\.m?js$/.test(target) && !target.includes('node_modules')) queue.push(target);
  }
}
const walk = (dir) => readdirSync(join(root, dir)).flatMap((name) => {
  const p = `${dir}/${name}`;
  return statSync(join(root, p)).isDirectory() ? walk(p) : /\.(tsx?|m?js)$/.test(name) ? [p] : [];
});
for (const dir of manifest.siteDirectories) for (const f of walk(dir)) files.add(f);
for (const f of manifest.siteFiles) files.add(f);

const usage = { rpcs: [], tables: [], columns: [], unresolved: [], unchecked: [] };
for (const file of [...files].sort()) {
  const u = extractUsage(file, read(file), knownFunctionNames);
  for (const k of Object.keys(usage)) usage[k].push(...u[k]);
}
const result = analyse({ usage, production, branch, reviewedDispatchers: manifest.reviewedDispatchers });
const summary = {
  compatible: result.compatible,
  productionMigrations: manifest.applied.length,
  branchMigrations: allMigrations.length,
  surface: { workflowScripts: [...entries].sort(), files: files.size, rpcs: [...new Set(usage.rpcs.map((r) => r.name))].sort(), tables: [...new Set(usage.tables.map((t) => t.name))].sort() },
  ...result,
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  const list = (title, items, fmt) => { console.log(`\n${title}: ${items.length}`); for (const i of items) console.log(`  - ${fmt(i)}`); };
  console.log(`Promoción a producción: ${result.compatible ? 'COMPATIBLE' : 'BLOQUEADA'}`);
  console.log(`Migraciones productivas declaradas: ${manifest.applied.length}/${allMigrations.length} (${manifest.status})`);
  console.log(`Superficie: ${entries.size} scripts de workflows productivos, ${files.size} archivos; ${summary.surface.rpcs.length} RPC y ${summary.surface.tables.length} tablas referenciadas.`);
  list('Faltan en producción (bloqueante)', result.missing, (i) => `${i.kind} ${i.name} — definida en ${i.definedIn}; usada desde ${i.via}`);
  list('No definidas en ninguna migración (bloqueante)', result.unknown, (i) => `${i.kind} ${i.name}; usada desde ${i.via}`);
  list('No resueltas (bloqueante)', result.unresolved, (i) => `${i.file}${i.line ? `:${i.line}` : ''} — ${i.reason}`);
  list('Redefinidas por la rama (revisar comportamiento)', result.modified, (i) => `${i.kind} ${i.name}${i.table ? ` en ${i.table}` : ''} — ${i.redefinedIn}; vía ${i.via}`);
  list('Despachadores revisados', result.reviewedDispatchers, (i) => `${i.file}:${i.line} — ${i.justification}`);
  list('Usos no verificables estáticamente (informativo)', result.unchecked, (i) => `${i.file}:${i.line} — ${i.reason}`);
  console.log('\nLimitación: análisis estático; no sustituye la comprobación contra el catálogo real de producción.');
}
process.exit(result.compatible ? 0 : 1);
