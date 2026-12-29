// Qué comediantes de la cartelera no tienen caricatura. La asignación es
// automática por nombre o alias exacto; las imágenes no se generan solas.
// Uso: node scripts/report-caricatures.mjs [eventos.json]
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { buildCaricatureIndex, resolveCaricature } from "../lib/comedian-caricatures.mjs";

export function missingCaricatures(manifest, events) {
  const index = buildCaricatureIndex(manifest);
  const count = new Map();
  for (const event of events) {
    if (event.comedian && !resolveCaricature(index, event)) count.set(event.comedian, (count.get(event.comedian) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es")).map(([comedian, performances]) => ({ comedian, performances }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const manifest = JSON.parse(await readFile(new URL("../data/comedian-caricatures.json", import.meta.url), "utf8"));
  let events;
  if (process.argv[2]) events = JSON.parse(await readFile(process.argv[2], "utf8"));
  else {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error("Indica un archivo de eventos o las variables públicas de Supabase.");
    const response = await fetch(`${url}/rest/v1/events?select=comedian&verified=eq.true&archived_at=is.null`, { headers: { apikey: key }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`Supabase respondió ${response.status}`);
    events = await response.json();
  }
  const missing = missingCaricatures(manifest, events);
  console.log(`Sin caricatura: ${missing.length} comediantes`);
  for (const item of missing) console.log(`${item.performances}\t${item.comedian}`);
}
