import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('muerte de proceso y reinicio preservan incertidumbre y dejan avanzar otro candidato',()=>{
  const dir=mkdtempSync(join(tmpdir(),'radarrisas-c2-restart-'));
  const checkpoint=join(dir,'checkpoint.json');
  const moduleUrl=new URL('../lib/associated-coordinator.mjs',import.meta.url).href;
  const pairs=[{candidateId:'a',observationId:'1'},{candidateId:'b',observationId:'2'}];
  try {
    const first=`import {writeFileSync} from 'node:fs';import {coordinateAssociated} from ${JSON.stringify(moduleUrl)};
      await coordinateAssociated({pairs:${JSON.stringify(pairs)},enabled:true,verify:async()=>{throw Error('must not be reached')},publish:async()=>{},save:async results=>{writeFileSync(${JSON.stringify(checkpoint)},JSON.stringify(results));process.kill(process.pid,'SIGKILL')}});`;
    const killed=spawnSync(process.execPath,['--input-type=module','-e',first],{encoding:'utf8',timeout:5000});
    assert.equal(killed.signal,'SIGKILL');
    const saved=JSON.parse(readFileSync(checkpoint,'utf8'));assert.equal(saved[0].status,'verification_in_flight');assert.ok(saved[0].verificationRunId);
    const second=`import {readFileSync,writeFileSync} from 'node:fs';import {resumeAssociated} from ${JSON.stringify(moduleUrl)};
      const results=JSON.parse(readFileSync(${JSON.stringify(checkpoint)},'utf8'));
      const next=await resumeAssociated({runId:'test',pairs:${JSON.stringify(pairs)},results,lookupVerification:async()=>({status:'unknown'}),lookupPublication:async()=>({status:'unknown'}),verify:async p=>({observationId:p.observationId,verificationId:'v',result:'verified',dryRun:false}),publish:async()=>({status:'blocked'}),save:async s=>writeFileSync(${JSON.stringify(checkpoint)},JSON.stringify(s))});
      process.stdout.write(JSON.stringify(next.map(x=>x.status)));`;
    const restarted=spawnSync(process.execPath,['--input-type=module','-e',second],{encoding:'utf8',timeout:5000});
    assert.equal(restarted.status,0,restarted.stderr);
    assert.deepEqual(JSON.parse(restarted.stdout),['verification_outcome_unknown','blocked']);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
