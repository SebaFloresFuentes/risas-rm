import { readFile, writeFile, rename } from 'node:fs/promises';
import { automationWritesEnabled, callAutomationRpc } from './lib/supabase-automation.mjs';
import { assertOnlyC2, c2SyntheticMode, isExactC2Observation } from './lib/c2-synthetic.mjs';

if (process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT !== 'stckxqupsgcaifpwpshv') throw new Error('Solo se permite el proyecto de staging explícito');
const data = JSON.parse(await readFile(new URL('../data/event-evidence-observations.json', import.meta.url), 'utf8'));
if (!Array.isArray(data.observations) || !/^[0-9a-f-]{36}$/i.test(data.runId ?? '') || data.observations.some(o => o.run_id !== data.runId)) throw new Error('Archivo de observaciones o ejecución inválidos');
if (c2SyntheticMode()) assertOnlyC2(data.observations, isExactC2Observation, 'observaciones a registrar');
const counts = { planned: data.observations.length, inserted: 0, existing: 0, errors: 0, dryRun: !automationWritesEnabled() };
const recorded = [];
const output = new URL('../data/persisted-evidence-current.json', import.meta.url);
async function save() {
  const temp = new URL('../data/persisted-evidence-current.json.tmp', import.meta.url);
  await writeFile(temp, JSON.stringify({ runId: data.runId, complete: recorded.length === data.observations.length, observations: recorded }) + '\n', { mode: 0o600 });
  await rename(temp, output);
}
if (automationWritesEnabled()) {
  await save();
  for (const observation of data.observations) {
    try {
      const result = await callAutomationRpc('radarrisas_record_event_evidence_v1', { p_observation: observation });
      if (result.status === 'inserted') counts.inserted++;
      else if (result.status === 'existing_observation') counts.existing++;
      else throw new Error('Respuesta no reconocida');
      if (!/^[0-9a-f-]{36}$/i.test(result.id ?? '')) throw new Error('Identificador no válido');
      recorded.push({ id: result.id, source: observation.source, status: result.status, origin_key: observation.origin_key ?? null, performance_key: observation.performance_key ?? null });
      await save();
    } catch { counts.errors++; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}
console.log(JSON.stringify(counts));
if (counts.errors) process.exitCode = 1;
