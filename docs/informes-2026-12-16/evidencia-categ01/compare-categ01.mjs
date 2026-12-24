// Comparación antes/después sobre las fichas de Comedy Pass ya descargadas (solo lectura, sin red).
// Uso: node compare-categ01.mjs <ruta-worktree-categ01> <comedypass-discovered.json> [--list]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const [worktree, file, flag] = process.argv.slice(2);
const { assessComedyCategory } = await import(pathToFileURL(`${worktree}/scripts/lib/comedy-category.mjs`).href);
const events = JSON.parse(readFileSync(file, 'utf8')).events;
const OLD_VERIFIER = /stand.?up|comedia|comedy|humor|humorista|comediante/i; // regex previa del verificador de Comedy Pass
const rows = events.map(e => {
  const a = assessComedyCategory({ title: e.name, description: e.description, venue: e.location });
  return { name: e.name, venue: e.location, description: e.description ?? '', a, oldFeed: 'unknown', oldVerifier: OLD_VERIFIER.test(`${e.name} ${e.description ?? ''}`) };
});
const count = f => rows.reduce((m, r) => (m[f(r)] = (m[f(r)] ?? 0) + 1, m), {});
const out = {
  fichas: rows.length,
  antes_feed_comedy: count(r => r.oldFeed),
  antes_verificador_pasa: count(r => r.oldVerifier ? 'pasa' : 'no_pasa'),
  despues_estado: count(r => r.a.status),
  despues_termino_confirmado: count(r => r.a.status === 'confirmed' ? r.a.term : '-'),
  despues_origen_confirmado: count(r => r.a.status === 'confirmed' ? r.a.source : '-'),
  verificador_antes_pasa_y_ahora_no: rows.filter(r => r.oldVerifier && r.a.status !== 'confirmed').length,
  extractos_con_url_o_marca: rows.filter(r => r.a.excerpt && /https?:|comedy ?pass|\.cl\b|\.online\b/i.test(r.a.excerpt)).length,
};
console.log(JSON.stringify(out, null, 2));
if (flag === '--list') for (const r of rows) console.log(`${r.a.status.padEnd(9)} ${String(r.a.term ?? '-').padEnd(22)} ${r.name.slice(0, 44).padEnd(44)} | ${(r.a.excerpt ?? r.description).slice(0, 95)}`);
