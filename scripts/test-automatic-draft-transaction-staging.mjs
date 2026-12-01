import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

if(process.env.RADARRISAS_STAGING_DRAFT_TEST!=='true')throw new Error('Se requiere habilitar explícitamente la prueba transaccional de staging');
const target='stckxqupsgcaifpwpshv';
function state(){
  const sql="select mode,enabled,authorized_sources,(select count(*) from public.event_candidates where review_status='pending' and ticket_provider in ('Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar','Ticketplus','PuntoTicket') and created_at < '2026-11-29T23:19:13Z') cohort,(select count(*) from public.events where comedian in ('QA Artista','QA Otra Artista')) synthetic_events,(select count(*) from public.event_candidates where id in ('77777777-0000-4000-8000-000000000087','77777777-0000-4000-8000-000000000082')) synthetic_candidates,(select count(*) from auth.users where id='77777777-0000-4000-8000-000000000088') synthetic_users,to_regclass('public.event_verified_ticket_links') draft_table from public.automatic_publishing_config";
  const output=execFileSync('supabase',['db','query',`--remote=${target}`,'--read-only',sql],{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']});
  const rows=JSON.parse(output).rows; if(rows.length!==1)throw new Error('Configuración inesperada'); return rows[0];
}
function safe(row){assert.equal(row.mode,'MANUAL');assert.equal(row.enabled,false);assert.deepEqual(row.authorized_sources,{});assert.equal(Number(row.cohort),178);assert.equal(Number(row.synthetic_events),0);assert.equal(Number(row.synthetic_candidates),0);assert.equal(Number(row.synthetic_users),0);assert.equal(row.draft_table,null);}
safe(state());
let draft=await readFile(new URL('../supabase/drafts/202612010001_automatic_publication_engine.sql',import.meta.url),'utf8');
let fixture=await readFile(new URL('../supabase/tests/database/automatic-publication-engine.sql',import.meta.url),'utf8');
if(!/^begin;\s*$/m.test(draft) || !/^commit;\s*$/m.test(draft) || !/^begin;\s*$/m.test(fixture) || !/^rollback;\s*$/m.test(fixture))throw new Error('Estructura transaccional inesperada');
draft=draft.replace(/^begin;\s*$/m,'').replace(/^commit;\s*$/m,'');
fixture=fixture.replace(/^begin;\s*$/m,'').replace(/^rollback;\s*$/m,'');
const sql=`begin; set local lock_timeout='5s'; set local statement_timeout='30s';\n${draft}\n${fixture}\nrollback;`;
execFileSync('supabase',['db','query',`--remote=${target}`,'--yes','--file','/dev/stdin'],{input:sql,encoding:'utf8',timeout:55000,stdio:['pipe','pipe','pipe']});
safe(state());
console.log(JSON.stringify({project:target,syntheticFixture:'passed',transaction:'rolled_back',productionWrites:false}));
