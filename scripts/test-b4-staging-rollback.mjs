import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// SQL runs as one staging-only transaction; the helper and every test write
// are rolled back. JWT claims below are simulated, not authentication tests.
const project='stckxqupsgcaifpwpshv';
if(process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!==project || process.env.RADARRISAS_B4_ROLLBACK_TEST!=='true' || process.env.SUPABASE_SERVICE_ROLE_KEY)throw new Error('Destino o autorización de prueba incorrectos');
const prefix="begin; do $$ begin if to_regprocedure('public.radarrisas_staging_motor_sandbox_v1(uuid,text)') is not null then raise exception 'Unexpected helper'; end if; end $$; ";
const helper=readFileSync('supabase/tests/database/staging-motor-sandbox.sql','utf8');
const fields="'date_status','inferred','year_inference_method','synthetic_fixture'";
if(!helper.includes("if p_scenario like 'inferred_%' then") || !helper.includes(fields))throw new Error('Helper sintético inesperado');
const confirmed=helper.replace("if p_scenario like 'inferred_%' then",'if true then').replace(fields,"'date_status',case when p_scenario like 'inferred_%' then 'inferred' else 'confirmed' end,'year_inference_method',case when p_scenario like 'inferred_%' then 'synthetic_fixture' else null end").replace("'year',null","'year',case when p_scenario like 'inferred_%' then null else extract(year from c.event_date) end");
const claims=`select set_config('request.jwt.claims','{"sub":"d0c13514-ed46-4c6d-bd33-4432271e2c75","role":"radarrisas_verifier"}',true);`;
const inferred=`do $$ declare r jsonb; v text; begin foreach v in array array['inferred_hybrid','inferred_extended','inferred_unconfirmed','inferred_no_upcoming','inferred_time_conflict','inferred_manual'] loop
 r:=public.radarrisas_staging_motor_sandbox_v1('3ea64a0f-b361-4fe6-8999-0e7b9794329f'::uuid,v);
 if (v in ('inferred_hybrid','inferred_extended') and r->>'status'<>'published') or (v in ('inferred_unconfirmed','inferred_no_upcoming','inferred_time_conflict') and r->>'status'<>'review') or (v='inferred_manual' and r->>'status'<>'blocked') then raise exception 'Scenario % failed: %',v,r; end if;
 end loop; end $$;`;
const remaining=`do $$ declare r jsonb; v text; s text; begin foreach v in array array['hybrid','extended','manual','disabled','unauthorized','expired','mismatch','missing','rejected','past','hidden','idempotent'] loop
 r:=public.radarrisas_staging_motor_sandbox_v1('3ea64a0f-b361-4fe6-8999-0e7b9794329f'::uuid,v);
 s:=case when v='idempotent' then r->'first'->>'status' else r->>'status' end;
 if (v in ('hybrid','extended','idempotent') and s<>'published') or (v in ('expired','mismatch','missing') and s<>'review') or (v in ('manual','disabled','unauthorized','rejected','past','hidden') and s<>'blocked') or (v='idempotent' and (r->'second'->>'idempotent')::boolean is not true) then raise exception 'Scenario % failed: %',v,r; end if;
 end loop; end $$;`;
for(const [definition,test] of [[helper,inferred],[confirmed,remaining]]){
 const result=spawnSync('supabase',['db','query',`--remote=${project}`,'--yes',prefix+definition+claims+test+' rollback;'],{encoding:'utf8',maxBuffer:2*1024*1024});
 if(result.status!==0)throw new Error(`Prueba transaccional rechazada: ${(result.stderr||result.stdout).slice(-2000)}`);
}
console.log(JSON.stringify({project,cases:18,syntheticOnly:true,rolledBack:true,claims:'simulated',persistentHelper:false}));
