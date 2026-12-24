import test from 'node:test';
import assert from 'node:assert/strict';
import { coordinateAssociated, reconcileAssociated, reconcileVerifications, resumeAssociated, recoverLostCheckpoint } from '../lib/associated-coordinator.mjs';

test('sin checkpoint completo solo reconcilia y deja inciertas las ausencias',async()=>{
  const pairs=[{candidateId:'a',observationId:'one'},{candidateId:'b',observationId:'two'}]; let saved=0;
  const result=await recoverLostCheckpoint({runId:'run',pairs,save:async()=>{saved++;},lookupPublication:async p=>p.candidateId==='a'?{status:'confirmed',result:'published',decision_id:'d',verification_id:'v'}:{status:'unknown'},lookupVerification:async()=>({status:'ambiguous'})});
  assert.equal(result[0].status,'published');assert.equal(result[1].status,'publication_outcome_unknown');assert.equal(result[1].verificationReconciliation,'ambiguous');assert.equal(saved,3);
  await assert.rejects(recoverLostCheckpoint({runId:'run',pairs:[pairs[0],pairs[0]],save:async()=>{},lookupPublication:async()=>{},lookupVerification:async()=>{}}),/Identidades inválidas/);
});

test('interrupción durante recuperación no convierte candidatas no visitadas en nuevas',async()=>{
  const pairs=[{candidateId:'a',observationId:'one'},{candidateId:'b',observationId:'two'}];let snapshot, writes=0;
  await assert.rejects(recoverLostCheckpoint({runId:'run',pairs,save:async state=>{if(snapshot)throw Error('interrupción');snapshot=structuredClone(state);},lookupPublication:async()=>({status:'unknown'}),lookupVerification:async()=>({status:'unknown'})}),/interrupción/);
  const resumed=await resumeAssociated({runId:'run',pairs,results:snapshot,lookupPublication:async()=>({status:'unknown'}),lookupVerification:async()=>({status:'unknown'}),save:async()=>{},verify:async()=>{writes++;},publish:async()=>{writes++;}});
  assert.deepEqual(resumed.map(x=>x.status),['publication_outcome_unknown','publication_outcome_unknown']);assert.equal(writes,0);
});

test('verificación no concluyente o manipulada nunca invoca publicación',async()=>{
  const pairs=[{observationId:'one',candidateId:'a'},{observationId:'two',candidateId:'b'}];
  let calls=0,saves=0;
  const result=await coordinateAssociated({pairs,enabled:true,verify:async p=>p.observationId==='one'?{observationId:'other',result:'verified',dryRun:false}:{observationId:'two',result:'unavailable',dryRun:false},publish:async()=>{calls++;},save:async()=>{saves++;}});
  assert.equal(calls,0);assert.equal(saves,4);
  assert.deepEqual(result.map(r=>r.status),['invalid_verification_result','review']);
});

test('reconciliación repetida confirma solo decisiones persistidas y nunca reenvía',async()=>{
  let reads=0,saves=0;const row={candidateId:'c',observationId:'o',verificationId:'v',status:'publication_in_flight'};
  const first=await reconcileAssociated({runId:'r',results:[row],baseDelayMs:0,lookup:async()=>{reads++;return {status:'unknown'};},save:async()=>{saves++;}});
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
  const failed=await reconcileAssociated({runId:'r',results:[row],baseDelayMs:0,lookup:async()=>{throw new Error('sin red');},save:async()=>{}});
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

test('reconciliar verificación usa operación persistida y no autoriza publicación',async()=>{
  const before={candidateId:'c',observationId:'o',verificationRunId:'r',status:'verification_in_flight'};
  const unknown=await reconcileVerifications({results:[before],baseDelayMs:0,lookup:async()=>({status:'unknown'}),save:async()=>{}});
  assert.equal(unknown[0].status,'verification_outcome_unknown');
  const resolved=await reconcileVerifications({results:unknown,lookup:async x=>{assert.equal(x.verificationRunId,'r');return {status:'confirmed',verification_id:'v',result:'verified'};},save:async()=>{}});
  assert.equal(resolved[0].status,'verification_confirmed_review');assert.equal(resolved[0].verificationId,'v');
  const replay=await reconcileVerifications({results:resolved,lookup:async()=>{throw new Error('no reconsultar');},save:async()=>{throw new Error('no guardar');}});
  assert.deepEqual(replay,resolved);
});

test('recuperación sin identificador de verificación no reenvía ni publica',async()=>{
  const pair={candidateId:'c',observationId:'o'}; let writes=0, saves=0;
  const args={runId:'pipeline',pairs:[pair],results:[{...pair,status:'verification_outcome_unknown'}],
    lookupVerification:async()=>{throw Error('no hay ID de operación');},
    lookupPublication:async()=>({status:'unknown'}),
    verify:async()=>{writes++;},publish:async()=>{writes++;},save:async()=>{saves++;}};
  const unknown=await resumeAssociated({...args,lookupMissingVerification:async binding=>{
    assert.deepEqual(binding,{runId:'pipeline',...pair});return {status:'unknown'};}});
  assert.equal(unknown[0].status,'verification_outcome_unknown');
  const recovered=await resumeAssociated({...args,results:[{...pair,status:'verification_in_flight'}],lookupMissingVerification:async()=>({status:'confirmed',verification_id:'v',result:'verified'})});
  assert.equal(recovered[0].status,'verification_confirmed_review');
  assert.equal(recovered[0].verificationId,'v');
  const ambiguous=await resumeAssociated({...args,lookupMissingVerification:async()=>({status:'ambiguous'})});
  assert.equal(ambiguous[0].status,'verification_outcome_unknown');
  assert.equal(writes,0);assert.equal(saves,3);
});

test('reanudación conserva incertidumbre y procesa candidatas independientes',async()=>{
  const pairs=[{candidateId:'a',observationId:'1'},{candidateId:'b',observationId:'2'}];let sends=0;
  const results=[{...pairs[0],verificationRunId:'v1',status:'verification_outcome_unknown'}];
  const resumed=await resumeAssociated({runId:'run',pairs,results,lookupPublication:async()=>({status:'unknown'}),lookupVerification:async()=>({status:'unknown'}),verify:async p=>({observationId:p.observationId,verificationId:'v2',dryRun:false,result:'verified'}),publish:async p=>{sends++;assert.equal(p.candidateId,'b');return {status:'blocked'};},save:async()=>{}});
  assert.deepEqual(resumed.map(r=>r.status),['verification_outcome_unknown','blocked']);assert.equal(sends,1);
  await assert.rejects(resumeAssociated({runId:'run',pairs,results:[{candidateId:'x',observationId:'9'}],lookupPublication:async()=>{},lookupVerification:async()=>{},verify:async()=>{},publish:async()=>{},save:async()=>{}}),/no corresponde/);
});

test('reconciliación aplica espera moderada y señala incertidumbre persistente sin cerrar',async()=>{
  let reads=0, time=Date.parse('2026-12-04T00:00:00Z');
  const input=[{candidateId:'c',observationId:'o',verificationId:'v',status:'publication_in_flight'}];
  const args={runId:'r',lookup:async()=>{reads++;return {status:'unknown'};},save:async()=>{},now:()=>new Date(time)};
  const first=await reconcileAssociated({...args,results:input});
  const early=await reconcileAssociated({...args,results:first});assert.equal(reads,1);assert.deepEqual(early,first);
  time+=86400001;
  const later=await reconcileAssociated({...args,results:early});
  assert.equal(reads,2);assert.equal(later[0].persistentUncertainty,true);assert.equal(later[0].status,'publication_outcome_unknown');
});

test('resultado incierto no se repite y no detiene el siguiente candidato',async()=>{
  const pairs=[{observationId:'one',candidateId:'a'},{observationId:'two',candidateId:'b'}];let calls=0;const checkpoints=[];
  const result=await coordinateAssociated({pairs,enabled:true,verify:async p=>({observationId:p.observationId,verificationId:'verification',result:'verified',dryRun:false}),publish:async()=>{calls++;assert.equal(checkpoints.at(-1),'publication_in_flight');if(calls===1)throw new Error('timeout');return {status:'blocked'};},save:async entries=>{checkpoints.push(entries.at(-1).status);}});
  assert.equal(calls,2);assert.deepEqual(result.map(r=>r.status),['publication_outcome_unknown','blocked']);
});

test('la reanudación comprueba publicaciones del checkpoint contra la auditoría persistida',async()=>{
  const pair={candidateId:'c',observationId:'o'};
  const results=[{...pair,verificationId:'v',status:'published'}];
  let writes=0;
  const args={runId:'r',pairs:[pair],results,lookupVerification:async()=>({status:'unknown'}),verify:async()=>{writes++;},publish:async()=>{writes++;},save:async()=>{writes++;}};
  await assert.rejects(resumeAssociated({...args,lookupPublication:async()=>({status:'binding_conflict'})}),/Checkpoint contradice/);
  const uncertain=await resumeAssociated({...args,lookupPublication:async()=>{throw new Error('sin conexión');},save:async()=>{}});
  assert.equal(uncertain[0].status,'publication_outcome_unknown');
  const unknown=await resumeAssociated({...args,lookupPublication:async()=>({status:'unknown'}),save:async()=>{}});
  assert.equal(unknown[0].status,'publication_outcome_unknown');
  const valid=await resumeAssociated({...args,lookupPublication:async binding=>{assert.deepEqual(binding,{runId:'r',candidateId:'c',observationId:'o',verificationId:'v'});return {status:'confirmed',result:'published'};}});
  assert.deepEqual(valid,results);assert.equal(writes,0);
});

test('fallo temporal de auditoría conserva incertidumbre sin detener candidatas independientes',async()=>{
  const pairs=[{candidateId:'a',observationId:'1'},{candidateId:'b',observationId:'2'}];
  const saved=[];let published=0;
  const resumed=await resumeAssociated({runId:'r',pairs,results:[{...pairs[0],verificationId:'v1',status:'published'}],
    lookupPublication:async()=>{throw new Error('sin conexión');},lookupVerification:async()=>({status:'unknown'}),
    verify:async p=>({observationId:p.observationId,verificationId:'v2',result:'verified',dryRun:false}),
    publish:async p=>{assert.equal(p.candidateId,'b');published++;return {status:'blocked'};},
    save:async state=>{saved.push(structuredClone(state));}});
  assert.deepEqual(resumed.map(r=>r.status),['publication_outcome_unknown','blocked']);
  assert.equal(resumed[0].reconciliation,'audit_unavailable');assert.equal(published,1);
  assert.equal(saved[0][0].status,'publication_outcome_unknown');
});
