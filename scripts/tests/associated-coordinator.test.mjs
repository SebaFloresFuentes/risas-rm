import test from 'node:test';
import assert from 'node:assert/strict';
import { coordinateAssociated, reconcileAssociated } from '../lib/associated-coordinator.mjs';

test('verificación no concluyente o manipulada nunca invoca publicación',async()=>{
  const pairs=[{observationId:'one',candidateId:'a'},{observationId:'two',candidateId:'b'}];
  let calls=0,saves=0;
  const result=await coordinateAssociated({pairs,enabled:true,verify:async p=>p.observationId==='one'?{observationId:'other',result:'verified',dryRun:false}:{observationId:'two',result:'unavailable',dryRun:false},publish:async()=>{calls++;},save:async()=>{saves++;}});
  assert.equal(calls,0);assert.equal(saves,4);
  assert.deepEqual(result.map(r=>r.status),['invalid_verification_result','review']);
});

test('reconciliación repetida confirma solo decisiones persistidas y nunca reenvía',async()=>{
  let reads=0,saves=0;const row={candidateId:'c',observationId:'o',verificationId:'v',status:'publication_in_flight'};
  const first=await reconcileAssociated({runId:'r',results:[row],lookup:async()=>{reads++;return {status:'unknown'};},save:async()=>{saves++;}});
  assert.equal(first[0].status,'publication_outcome_unknown');
  const second=await reconcileAssociated({runId:'r',results:first,lookup:async()=>{reads++;return {status:'confirmed',result:'published',decision_id:'d',event_id:'e'};},save:async()=>{saves++;}});
  assert.equal(second[0].status,'published');assert.equal(second[0].reconciled,true);
  const third=await reconcileAssociated({runId:'r',results:second,lookup:async()=>{throw new Error('no repetir');},save:async()=>{throw new Error('no guardar');}});
  assert.deepEqual(third,second);assert.equal(reads,2);assert.equal(saves,2);
});

test('no envía publicación si no se pudo guardar intención',async()=>{
  let publications=0;
  await assert.rejects(coordinateAssociated({pairs:[{candidateId:'c',observationId:'o'}],enabled:true,verify:async()=>({observationId:'o',verificationId:'v',result:'verified',dryRun:false}),publish:async()=>{publications++;},save:async()=>{throw new Error('checkpoint falló');}}),/checkpoint falló/);
  assert.equal(publications,0);
});

test('reconciliación conserva incertidumbre ante error o vínculo distinto',async()=>{
  const row={candidateId:'c',observationId:'o',verificationId:'v',status:'publication_in_flight'};
  const failed=await reconcileAssociated({runId:'r',results:[row],lookup:async()=>{throw new Error('sin red');},save:async()=>{}});
  assert.equal(failed[0].status,'publication_outcome_unknown');
  const conflict=await reconcileAssociated({runId:'r',results:failed,lookup:async()=>({status:'binding_conflict'}),save:async()=>{}});
  assert.equal(conflict[0].reconciliation,'binding_conflict');assert.equal(conflict[0].status,'publication_outcome_unknown');
});

test('verificación interrumpida se conserva como resultado incierto y no publica',async()=>{
  const checkpoints=[];let publications=0;
  const result=await coordinateAssociated({pairs:[{candidateId:'c',observationId:'o'}],enabled:true,verify:async()=>{throw new Error('respuesta perdida');},publish:async()=>{publications++;},save:async entries=>{checkpoints.push(entries.at(-1).status);}});
  assert.deepEqual(checkpoints,['verification_in_flight','verification_outcome_unknown']);
  assert.equal(result[0].status,'verification_outcome_unknown');assert.equal(publications,0);
});

test('resultado incierto no se repite y no detiene el siguiente candidato',async()=>{
  const pairs=[{observationId:'one',candidateId:'a'},{observationId:'two',candidateId:'b'}];let calls=0;const checkpoints=[];
  const result=await coordinateAssociated({pairs,enabled:true,verify:async p=>({observationId:p.observationId,verificationId:'verification',result:'verified',dryRun:false}),publish:async()=>{calls++;assert.equal(checkpoints.at(-1),'publication_in_flight');if(calls===1)throw new Error('timeout');return {status:'blocked'};},save:async entries=>{checkpoints.push(entries.at(-1).status);}});
  assert.equal(calls,2);assert.deepEqual(result.map(r=>r.status),['publication_outcome_unknown','blocked']);
});
