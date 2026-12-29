import { appendFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import {
  automationWritesEnabled,
  callAutomationRpc,
  candidateRpcPayload,
  observationRpcPayload,
} from "./lib/supabase-automation.mjs";
import { applySync } from "./lib/apply-sync.mjs";
import { performanceStatuses, redirectChecks } from "./lib/source-checks.mjs";
import { OUTCOME } from "./lib/ingest-outcome.mjs";

const dataUrl = new URL("../data/", import.meta.url);
const plan = JSON.parse(
  await readFile(new URL("supabase-sync-plan.json", dataUrl), "utf8")
);
const writeEnabled = automationWritesEnabled();
const feed = await readFile(new URL("unified-review-feed.json", dataUrl), "utf8").then(JSON.parse, () => ({ events: [] }));
// Palermo declara el estado de toda su cartelera, también de lo que no es stand-up: una cancelación vale para el horario.
const palermo = await readFile(new URL("palermo-discovered.json", dataUrl), "utf8").then(JSON.parse, () => ({ events: [] }));

const { report, exitCode } = await applySync({
  plan,
  writeEnabled,
  env: process.env,
  deps: { callRpc: callAutomationRpc, candidateRpcPayload, observationRpcPayload, redirectChecks, performanceStatuses: performanceStatuses([...palermo.events, ...feed.events]) },
});

// El resultado se escribe siempre (también con parada o fallo): los pasos
// posteriores de guardado de artefactos dependen de este archivo.
await writeFile(
  new URL("supabase-sync-result.json", dataUrl),
  `${JSON.stringify(report, null, 2)}\n`,
  "utf8"
);

console.table(report.summary);
console.log(report.outcome ? `Modo: ${report.mode}. Resultado: ${report.outcome}.` : `Modo: ${report.mode}.`);
if (report.outcome === OUTCOME.WARNINGS) {
  console.log(`::warning title=Completada con advertencias::${report.retained.length} retención(es) preventiva(s) de identidad; ver supabase-sync-result.json (retained).`);
}
if (process.env.GITHUB_OUTPUT && report.outcome) {
  appendFileSync(process.env.GITHUB_OUTPUT, `outcome=${report.outcome}\nretained=${report.retained.length}\n`);
}
if (process.env.GITHUB_STEP_SUMMARY && report.mode === "write" && report.outcome) {
  const label = report.outcome === OUTCOME.WARNINGS ? "completada con advertencias" : report.outcome;
  const reasons = Object.entries(report.retained.reduce((a, r) => ({ ...a, [r.reason]: (a[r.reason] ?? 0) + 1 }), {})).map(([k, v]) => `${k}=${v}`).join(", ");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Ingesta: ${label}\n\n- retenciones: ${report.retained.length}${reasons ? ` (${reasons})` : ""} · errores: ${report.summary.errors} · violaciones: ${report.summary.violations}\n`);
}

process.exitCode = exitCode;
