import test from 'node:test';
import assert from 'node:assert/strict';
import { coordinateAssociated } from '../lib/associated-coordinator.mjs';

test('verificación no concluyente o manipulada nunca invoca publicación',async()=>{
  const pairs=[{observationId:'one',candidateId:'a'},{observationId:'two',candidateId:'b'}];
  let calls=0,saves=0;
  const result=await coordinateAssociated({pairs,enabled:true,verify:async p=>p.observationId==='one'?{observationId:'other',result:'verified',dryRun:false}:{observationId:'two',result:'unavailable',dryRun:false},publish:async()=>{calls++;},save:async()=>{saves++;}});
  assert.equal(calls,0);assert.equal(saves,2);
  assert.deepEqual(result.map(r=>r.status),['invalid_verification_result','review']);
});

test('resultado incierto no se repite y no detiene el siguiente candidato',async()=>{
  const pairs=[{observationId:'one',candidateId:'a'},{observationId:'two',candidateId:'b'}];let calls=0;const checkpoints=[];
  const result=await coordinateAssociated({pairs,enabled:true,verify:async p=>({observationId:p.observationId,result:'verified',dryRun:false}),publish:async()=>{calls++;assert.equal(checkpoints.at(-1),'publication_in_flight');if(calls===1)throw new Error('timeout');return {status:'blocked'};},save:async entries=>{checkpoints.push(entries.at(-1).status);}});
  assert.equal(calls,2);assert.deepEqual(result.map(r=>r.status),['publication_outcome_unknown','blocked']);
});
