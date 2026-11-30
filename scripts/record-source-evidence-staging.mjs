import { readFile } from 'node:fs/promises';
import { automationWritesEnabled, callAutomationRpc } from './lib/supabase-automation.mjs';

if (process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT !== 'stckxqupsgcaifpwpshv') throw new Error('Solo se permite el proyecto de staging explícito');
const data = JSON.parse(await readFile(new URL('../data/event-evidence-observations.json', import.meta.url), 'utf8'));
if (!Array.isArray(data.observations)) throw new Error('Archivo de observaciones inválido');
const counts = { planned: data.observations.length, inserted: 0, existing: 0, errors: 0, dryRun: !automationWritesEnabled() };
if (automationWritesEnabled()) {
  for (const observation of data.observations) {
    try {
      const result = await callAutomationRpc('radarrisas_record_event_evidence_v1', { p_observation: observation });
      if (result.status === 'inserted') counts.inserted++;
      else if (result.status === 'existing_observation') counts.existing++;
      else throw new Error('Respuesta no reconocida');
    } catch { counts.errors++; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}
console.log(JSON.stringify(counts));
if (counts.errors) process.exitCode = 1;
