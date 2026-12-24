// Envía sugerencias de enriquecimiento (candidate-suggestions-plan.json) a
// radarrisas_suggest_candidate_enrichment_v1. Desactivado por defecto: sin la
// puerta completa (suggestionWriteGate) solo informa en modo de simulación.
// Nunca modifica candidatas: la base registra sugerencias que un
// administrador acepta o descarta en /admin/sugerencias.
//
//   node scripts/apply-candidate-suggestions.mjs [carpeta]   (por defecto data/)
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUGGESTION_OUTCOMES, suggestionWriteGate, validSuggestionPayload } from './lib/candidate-enrichment.mjs';
import { automationWritesEnabled, callAutomationRpc } from './lib/supabase-automation.mjs';

const dir = resolve(process.argv[2] ?? fileURLToPath(new URL('../data/', import.meta.url)));
const plan = JSON.parse(await readFile(join(dir, 'candidate-suggestions-plan.json'), 'utf8'));
const gate = suggestionWriteGate(process.env, automationWritesEnabled());
const payloads = Array.isArray(plan.payloads) ? plan.payloads : [];
const valid = payloads.filter(validSuggestionPayload);
const results = [];
const errors = [];
if (gate.write) {
  for (const payload of valid.slice(0, gate.limit)) {
    try {
      const result = await callAutomationRpc('radarrisas_suggest_candidate_enrichment_v1', { p_suggestion: payload });
      if (!SUGGESTION_OUTCOMES.has(result?.status)) throw new Error(`Respuesta inesperada: ${result?.status ?? 'sin estado'}`);
      results.push({ field: payload.field, status: result.status });
    } catch (error) {
      errors.push({ field: payload.field, message: error.message });
    }
  }
}
const count = key => results.filter(r => r.status === key).length;
const report = {
  generatedAt: new Date().toISOString(),
  mode: gate.write ? 'write' : 'dry-run',
  reason: gate.reason,
  summary: {
    planned: payloads.length,
    invalid: payloads.length - valid.length,
    sent: gate.write ? Math.min(valid.length, gate.limit) : 0,
    notSentOverLimit: gate.write ? Math.max(valid.length - gate.limit, 0) : valid.length,
    ...Object.fromEntries([...SUGGESTION_OUTCOMES].map(s => [s, count(s)])),
    errors: errors.length,
  },
  results,
  errors,
};
await writeFile(join(dir, 'candidate-suggestions-result.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ mode: report.mode, reason: report.reason, ...report.summary }));
if (errors.length) process.exitCode = 1;
