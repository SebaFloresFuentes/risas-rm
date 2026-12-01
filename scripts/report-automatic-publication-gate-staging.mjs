import { execFileSync } from 'node:child_process';
import { callAutomationRpc } from './lib/supabase-automation.mjs';

if (process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT !== 'stckxqupsgcaifpwpshv' || process.env.RADARRISAS_WRITE_ENABLED !== 'true') throw new Error('Solo llamadas reales de lectura a staging');
const sql = `select id,ticket_provider from public.event_candidates where review_status='pending' and ticket_provider in ('Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar','Ticketplus','PuntoTicket') and created_at < '2026-11-29T23:19:13Z'`;
const candidates = JSON.parse(execFileSync('supabase',['db','query','--remote=stckxqupsgcaifpwpshv','--read-only',sql],{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']})).rows;
if (candidates.length !== 178) throw new Error('Cohorte inesperada');
const results = {};
for (const candidate of candidates) {
  const result = await callAutomationRpc('radarrisas_automatic_publication_gate_v1',{p_candidate_id:candidate.id});
  if (result.status !== 'blocked' || !Array.isArray(result.reasons)) throw new Error('Resultado inesperado; detener auditoría');
  const entry = results[candidate.ticket_provider] ??= {blocked:0,reasons:{}};
  entry.blocked++;
  for (const reason of result.reasons) entry.reasons[reason]=(entry.reasons[reason] ?? 0)+1;
  await new Promise(resolve=>setTimeout(resolve,100));
}
console.log(JSON.stringify({evaluatedAt:new Date().toISOString(),project:'stckxqupsgcaifpwpshv',cohort:candidates.length,results,configuration:'effective',note:'Puerta cerrada: no es evaluación de paridad ni publicación.'},null,2));
