import { execFileSync } from 'node:child_process';
import { callAutomationRpc } from './lib/supabase-automation.mjs';

if (process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT !== 'stckxqupsgcaifpwpshv') throw new Error('Destino distinto de staging');
const sql = `with cohort as (select * from public.event_candidates where review_status='pending' and ticket_provider in ('Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar','Ticketplus','PuntoTicket') and created_at < '2026-11-29T23:19:13Z'), pairs as (select o.id observation_id,c.id candidate_id,count(*) over(partition by o.id) matches from cohort c join public.event_evidence_observations o on o.source=c.ticket_provider and o.source_record_id is not null and o.source_record_id=c.source_record_id and o.normalized_date=c.source_event_date and o.normalized_time=c.source_event_time where o.run_id='4faaea33-cead-4eb1-a33c-8555199efe7f') select observation_id,candidate_id,(select count(*) from cohort) cohort_count from pairs where matches=1`;
const result = execFileSync('supabase', ['db','query','--remote=stckxqupsgcaifpwpshv','--read-only',sql], { encoding: 'utf8', timeout: 30000, stdio: ['ignore','pipe','pipe'] });
const pairs = JSON.parse(result).rows;
if (pairs.some(pair => Number(pair.cohort_count) !== 178)) throw new Error('Cohorte de staging inesperada');
const stats = { planned: pairs.length, inserted: 0, existing: 0, errors: 0, dryRun: process.env.RADARRISAS_WRITE_ENABLED !== 'true' };
if (!stats.dryRun) for (const pair of pairs) {
  try {
    const response = await callAutomationRpc('radarrisas_link_source_observation_v1', { p_observation_id: pair.observation_id, p_candidate_id: pair.candidate_id });
    if (response.status === 'inserted') stats.inserted++;
    else if (response.status === 'existing') stats.existing++;
    else throw new Error('Respuesta desconocida');
  } catch { stats.errors++; }
}
console.log(JSON.stringify(stats));
if (stats.errors) process.exitCode = 1;
