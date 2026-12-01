import { createHash } from 'node:crypto';
import { readFile, writeFile, rename, open, unlink } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const ids=process.argv.slice(2), max=Number(process.env.RADARRISAS_VERIFIER_BATCH_SIZE ?? 20);
if (!Number.isInteger(max) || max<1 || max>20 || !ids.length || ids.length>max || ids.some(id=>!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) || new Set(ids).size!==ids.length) throw new Error('Lote inválido: entre 1 y 20 identificadores únicos');
if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!=='stckxqupsgcaifpwpshv')throw new Error('Solo staging');
const root=new URL('../data/',import.meta.url), checkpoint=new URL('independent-verifier-checkpoint.json',root), temporary=new URL('independent-verifier-checkpoint.json.tmp',root), lock=new URL('independent-verifier-checkpoint.lock',root);
const files=['./verify-independent-source-staging.mjs','./lib/independent-source-verifier.mjs','./lib/independent-source-fetch.mjs','./lib/club-san-miguel.mjs','./lib/palermo.mjs','./lib/event-normalization.mjs','./lib/evidence-assessment.mjs','../data/rm-communes.json','../package-lock.json'];
const hasher=createHash('sha256');for(const file of files)hasher.update(await readFile(new URL(file,import.meta.url)));const version=hasher.digest('hex');
const dryRun=process.env.RADARRISAS_VERIFIER_WRITE_ENABLED!=='true';
let handle;
try { handle=await open(lock,'wx'); } catch(error){ if(error.code==='EEXIST')throw new Error('Existe otro lote o un bloqueo anterior; revisar antes de reanudar');throw error; }
try {
  let state={version:1,entries:{}};try{state=JSON.parse(await readFile(checkpoint,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
  if(state.version!==1 || !state.entries || typeof state.entries!=='object')throw new Error('Checkpoint inválido');
  const summary={processed:0,reused:0,errors:0,dryRun};
  for(const id of ids){
    const entry=state.entries[id], age=entry ? Date.now()-Date.parse(entry.completedAt) : Infinity;
    if(entry && entry.result!=='unavailable' && entry.version===version && entry.dryRun===dryRun && age>=0 && age<24*3600000){summary.reused++;continue;}
    const child=spawnSync(process.execPath,[new URL('./verify-independent-source-staging.mjs',import.meta.url).pathname,id],{encoding:'utf8',timeout:60000,maxBuffer:128000});
    if(child.status!==0){summary.errors++;continue;}
    const result=JSON.parse(child.stdout);
    if(result.observationId!==id || result.dryRun!==dryRun || !['verified','mismatch','unavailable'].includes(result.result))throw new Error('Resultado de verificador inválido');
    state.entries[id]={version,dryRun,result:result.result,runId:result.runId,completedAt:new Date().toISOString()};
    await writeFile(temporary,JSON.stringify(state,null,2)+'\n',{mode:0o600});await rename(temporary,checkpoint);
    summary.processed++;await new Promise(resolve=>setTimeout(resolve,500));
  }
  console.log(JSON.stringify(summary));
  if(summary.errors)process.exitCode=1;
}finally{await handle.close();await unlink(lock);}
