import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('una ejecución sin observaciones genera un checkpoint completo sin consultar Supabase',()=>{
  const dir=mkdtempSync(join(tmpdir(),'radarrisas-empty-association-'));
  try {
    mkdirSync(join(dir,'scripts','lib'),{recursive:true});mkdirSync(join(dir,'data'));
    for(const file of ['associate-evidence-staging.mjs','lib/supabase-automation.mjs','lib/retained-identities.mjs']) copyFileSync(new URL(`../${file}`,import.meta.url),join(dir,'scripts',file));
    const runId='77777777-0000-4000-8000-000000000123';
    writeFileSync(join(dir,'data','persisted-evidence-current.json'),JSON.stringify({runId,complete:true,observations:[]}));
    const result=spawnSync(process.execPath,[join(dir,'scripts','associate-evidence-staging.mjs')],{encoding:'utf8',env:{PATH:process.env.PATH,NEXT_PUBLIC_SUPABASE_URL:'https://stckxqupsgcaifpwpshv.supabase.co',RADARRISAS_EXPECTED_SUPABASE_PROJECT:'stckxqupsgcaifpwpshv',RADARRISAS_PIPELINE_RUN_ID:runId,RADARRISAS_WRITE_ENABLED:'true'}});
    assert.equal(result.status,0,result.stderr);
    assert.deepEqual(JSON.parse(readFileSync(join(dir,'data','evidence-association-current.json'),'utf8')),{runId,dryRun:false,complete:true,results:[],errors:0});
  } finally {rmSync(dir,{recursive:true,force:true});}
});
