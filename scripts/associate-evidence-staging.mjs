import { readFile, writeFile, rename } from 'node:fs/promises';
import { retainedIdentityKeys, isRetainedObservation } from './lib/retained-identities.mjs';
import { automationWritesEnabled, callAutomationRpc } from './lib/supabase-automation.mjs';

const project='stckxqupsgcaifpwpshv';
if (process.env.NEXT_PUBLIC_SUPABASE_URL !== `https://${project}.supabase.co` || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT !== project) throw new Error('Destino distinto de staging');
const data = JSON.parse(await readFile(new URL('../data/persisted-evidence-current.json', import.meta.url), 'utf8'));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
if (!uuid.test(data.runId ?? '') || data.complete !== true || !Array.isArray(data.observations) || data.observations.some(o => !uuid.test(o.id ?? '')) || new Set(data.observations.map(o => o.id)).size !== data.observations.length) throw new Error('Observaciones persistidas incompletas o inválidas');
if (process.env.RADARRISAS_PIPELINE_RUN_ID !== data.runId) throw new Error('Ejecución no coincide');
// R3b: un registro retenido por identidad (supabase-sync-result.json) nunca se asocia, aunque el resolutor de la base devuelva otra cosa.
const retainedKeys = await retainedIdentityKeys(new URL('../data/supabase-sync-result.json', import.meta.url));
const summary={ runId:data.runId, dryRun:!automationWritesEnabled(), complete:false, results:[], errors:0 };
if (!summary.dryRun && data.observations.length===0) {
  summary.complete=true;
  const tmp=new URL('../data/evidence-association-current.json.tmp',import.meta.url);
  await writeFile(tmp,JSON.stringify(summary)+'\n',{mode:0o600});
  await rename(tmp,new URL('../data/evidence-association-current.json',import.meta.url));
}
for (const item of data.observations) {
  if (summary.dryRun) { summary.results.push({ observationId:item.id, status:'dry_run' }); continue; }
  if (isRetainedObservation(item, retainedKeys)) { summary.results.push({ observationId:item.id, status:'retained_identity', candidateId:null }); continue; }
  try {
    const result=await callAutomationRpc('radarrisas_resolve_source_observation_v1',{p_run_id:data.runId,p_observation_id:item.id});
    if (!['inserted','existing','unmatched','ambiguous','review_required','not_found'].includes(result.status)) throw new Error('Respuesta no reconocida');
    summary.results.push({ observationId:item.id, status:result.status, candidateId:result.candidate_id ?? null });
  } catch { summary.errors++; summary.results.push({ observationId:item.id, status:'error' }); }
  summary.complete=summary.results.length===data.observations.length && summary.errors===0;
  const tmp=new URL('../data/evidence-association-current.json.tmp',import.meta.url);
  await writeFile(tmp,JSON.stringify(summary)+'\n',{mode:0o600});
  await rename(tmp,new URL('../data/evidence-association-current.json',import.meta.url));
}
console.log(JSON.stringify({runId:summary.runId,dryRun:summary.dryRun,processed:summary.results.length,errors:summary.errors}));
if(summary.errors)process.exitCode=1;
