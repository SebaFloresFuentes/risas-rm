import { randomUUID } from 'node:crypto';

function retryState(row, now, baseDelayMs) {
  const attempts=(row.reconciliationAttempts ?? 0)+1;
  const first=row.firstUncertainAt ?? now.toISOString();
  const delay=Math.min(3600000,baseDelayMs*2**Math.min(attempts-1,10));
  return {reconciliationAttempts:attempts,firstUncertainAt:first,lastReconcileAt:now.toISOString(),nextReconcileAt:new Date(now.getTime()+delay).toISOString(),persistentUncertainty:now.getTime()-Date.parse(first)>=86400000};
}
function retryDue(row, now) {const next=Date.parse(row.nextReconcileAt);return !row.nextReconcileAt || !Number.isFinite(next) || next<=now.getTime();}

// Recovery after losing the entire runner checkpoint is read-only. An absent
// committed decision cannot prove that an earlier request cannot still commit.
export async function recoverLostCheckpoint({runId,pairs,lookupPublication,lookupVerification,save}) {
  if(!runId || !Array.isArray(pairs) || pairs.some(p=>!p.candidateId || !p.observationId) || new Set(pairs.map(p=>p.candidateId)).size!==pairs.length || new Set(pairs.map(p=>p.observationId)).size!==pairs.length) throw new Error('Identidades inválidas');
  // Record every pair as uncertain before reading: a second crash during
  // recovery must never make an unvisited pair look like a fresh operation.
  const results=pairs.map(pair=>({...pair,status:'publication_outcome_unknown',reconciliation:'unknown'}));
  await save(results);
  for(let index=0;index<pairs.length;index++) {
    results[index]=await recoverPair({runId,pair:pairs[index],lookupPublication,lookupVerification});
    await save(results);
  }
  return results;
}

// Read-only reconciliation of one pair against the persisted audit. Only a
// confirmed decision is final; anything else stays uncertain for review.
export async function recoverPair({runId,pair,lookupPublication,lookupVerification}) {
  let decision;
  try {decision=await lookupPublication({runId,...pair});} catch {decision={status:'unknown'};}
  if(decision?.status==='confirmed' && ['published','review','blocked'].includes(decision.result)) {
    return {...pair,status:decision.result,verificationId:decision.verification_id,decisionId:decision.decision_id,eventId:decision.event_id??null,reconciled:true};
  }
  let verification;
  try {verification=await lookupVerification({runId,...pair});} catch {verification={status:'unknown'};}
  return {...pair,status:'publication_outcome_unknown',verificationId:verification?.status==='confirmed'?verification.verification_id:undefined,reconciliation:decision?.status==='binding_conflict'?'binding_conflict':'unknown',verificationReconciliation:verification?.status??'unknown'};
}

// The callbacks hold the separate technical identities and server-side checks.
// This function never infers publication permission from local artifacts.
//
// With `claim`, each pair is first claimed in the database for its pipeline
// run. A pair that was already claimed (by an earlier runner, attempt or
// interrupted execution) is only reconciled read-only and never resent; a
// claim whose outcome is unknown is never followed by a request either.
export async function coordinateAssociated({pairs, enabled, verify, publish, save, claim, runId, recoverPublication, recoverVerification}) {
  const results=[];
  if(claim && (!runId || !recoverPublication || !recoverVerification)) throw new Error('La reclamación requiere ejecución y consultas de recuperación');
  for(const pair of pairs) {
    if(enabled && claim) {
      let claimed;
      try { claimed=await claim({runId,...pair}); } catch { claimed={status:'unknown'}; }
      if(claimed?.status==='already_claimed') { results.push({...(await recoverPair({runId,pair,lookupPublication:recoverPublication,lookupVerification:recoverVerification})),claim:'already_claimed'}); await save(results); continue; }
      if(claimed?.status!=='claimed') { results.push({...pair,status:claimed?.status==='binding_conflict'?'claim_rejected':'claim_outcome_unknown'}); await save(results); continue; }
    }
    const operation=enabled?{...pair,verificationRunId:randomUUID()}:pair;
    if(enabled) { results.push({...operation,status:'verification_in_flight'}); await save(results); }
    let verification;
    try { verification=await verify(operation); }
    catch {
      if(enabled) results[results.length-1]={...operation,status:'verification_outcome_unknown'};
      else results.push({...pair,status:'verification_error'});
      await save(results); continue;
    }
    if(verification.observationId!==pair.observationId || verification.dryRun===enabled || !['verified','mismatch','unavailable'].includes(verification.result)) {
      if(enabled) results[results.length-1]={...operation,status:'invalid_verification_result'};
      else results.push({...pair,status:'invalid_verification_result'});
      await save(results); continue;
    }
    if(!enabled || verification.result!=='verified') {
      if(enabled) results[results.length-1]={...operation,status:'review',verification:verification.result};
      else results.push({...pair,status:'dry_run',verification:verification.result});
      await save(results); continue;
    }
    // Persist intent before the write: process death can leave an unknown
    // outcome, which must be reconciled against the database before retrying.
    if (!verification.verificationId) {
      results[results.length-1]={...operation,status:'invalid_verification_result'}; await save(results); continue;
    }
    results[results.length-1]={...operation,verificationId:verification.verificationId,status:'publication_in_flight'};
    await save(results);
    let decision;
    try { decision=await publish(pair,verification); }
    catch { results[results.length-1]={...operation,verificationId:verification.verificationId,status:'publication_outcome_unknown'}; await save(results); continue; }
    if(!['published','review','blocked'].includes(decision?.status)) {
      results[results.length-1]={...operation,verificationId:verification.verificationId,status:'publication_outcome_unknown'}; await save(results); continue;
    }
    results[results.length-1]={...operation,verificationId:verification.verificationId,status:decision.status,reasons:decision.reasons??[],idempotent:decision.idempotent===true};
    await save(results);
  }
  return results;
}

// Reconciliation never issues publication requests, even when no decision is
// visible: the original request may still arrive or be uncommitted.
export async function reconcileAssociated({runId, results, lookup, save, now=()=>new Date(), baseDelayMs=30000}) {
  const updated=results.map(r=>({...r}));
  for(let index=0;index<updated.length;index++) {
    const row=updated[index];
    if (!['publication_in_flight','publication_outcome_unknown'].includes(row.status)) continue;
    const instant=now();if(!retryDue(row,instant))continue;
    if (!row.candidateId || !row.observationId || !row.verificationId) {
      updated[index]={...row,...retryState(row,instant,baseDelayMs),status:'publication_outcome_unknown',reconciliation:'missing_binding'};
      await save(updated); continue;
    }
    let result;
    try { result=await lookup({runId,candidateId:row.candidateId,observationId:row.observationId,verificationId:row.verificationId}); }
    catch { result={status:'unknown'}; }
    if(result?.status==='confirmed' && ['published','review','blocked'].includes(result.result)) {
      updated[index]={...row,status:result.result,decisionId:result.decision_id??null,eventId:result.event_id??null,reasons:result.reasons??[],reconciled:true};
    } else {
      updated[index]={...row,...retryState(row,instant,baseDelayMs),status:'publication_outcome_unknown',reconciliation:result?.status==='binding_conflict'?'binding_conflict':'unknown'};
    }
    await save(updated);
  }
  return updated;
}

// A confirmed verification may still lack its separately persisted ticket
// attestation, so recovery routes it to review, never directly to publication.
export async function reconcileVerifications({results, lookup, lookupMissing, runId, save, now=()=>new Date(), baseDelayMs=30000}) {
  const updated=results.map(r=>({...r}));
  for(let i=0;i<updated.length;i++) {
    const row=updated[i];
    if(!['verification_in_flight','verification_outcome_unknown'].includes(row.status)) continue;
    const instant=now();if(!retryDue(row,instant))continue;
    let found;
    if(row.observationId && row.verificationRunId) {
      try { found=await lookup({observationId:row.observationId,verificationRunId:row.verificationRunId}); } catch { found={status:'unknown'}; }
    } else if(row.observationId && row.candidateId && runId && lookupMissing) {
      // A missing operation ID never permits a retry. The restricted server
      // lookup may recover only an unambiguous persisted observation binding.
      try { found=await lookupMissing({runId,candidateId:row.candidateId,observationId:row.observationId}); } catch { found={status:'unknown'}; }
    }
    if(found?.status==='confirmed' && found.verification_id && ['verified','mismatch','unavailable'].includes(found.result)) {
      updated[i]={...row,status:'verification_confirmed_review',verificationId:found.verification_id,verification:found.result,expiresAt:found.expires_at??null};
    } else updated[i]={...row,...retryState(row,instant,baseDelayMs),status:'verification_outcome_unknown',reconciliation:found?.status==='binding_conflict'?'binding_conflict':'unknown'};
    await save(updated);
  }
  return updated;
}

// Continue only pairs that have no checkpoint entry. Unknown operations are
// retained for later reconciliation and never resent as a side effect.
export async function resumeAssociated({runId,pairs,results,lookupPublication,lookupVerification,lookupMissingVerification,verify,publish,save,claim,recoverPublication,recoverVerification}) {
  const key=p=>`${p.candidateId}/${p.observationId}`;
  if(!runId || pairs.some(p=>!p?.candidateId || !p?.observationId) || results.some(p=>!p?.candidateId || !p?.observationId) || new Set(pairs.map(key)).size!==pairs.length || new Set(pairs.map(p=>p.candidateId)).size!==pairs.length || new Set(pairs.map(p=>p.observationId)).size!==pairs.length || new Set(results.map(key)).size!==results.length)throw new Error('Identidades duplicadas o inválidas');
  const allowed=new Set(pairs.map(key));
  if(results.some(r=>!allowed.has(key(r))))throw new Error('Checkpoint no corresponde al lote');
  let state=await reconcileVerifications({results,lookup:lookupVerification,lookupMissing:lookupMissingVerification,runId,save});
  state=await reconcileAssociated({runId,results:state,lookup:lookupPublication,save});
  for(let i=0;i<state.length;i++) if(state[i].status==='published') {
    const row=state[i];
    if(!row.verificationId)throw new Error('Checkpoint de publicación sin verificación');
    let confirmed;
    try { confirmed=await lookupPublication({runId,candidateId:row.candidateId,observationId:row.observationId,verificationId:row.verificationId}); }
    catch { confirmed={status:'unknown'}; }
    if(confirmed?.status==='unknown') {
      state[i]={...row,...retryState(row,new Date(),30000),status:'publication_outcome_unknown',reconciliation:'audit_unavailable'};
      await save(state);
      continue;
    }
    if(confirmed?.status!=='confirmed' || confirmed.result!=='published')throw new Error('Checkpoint contradice la auditoría persistida');
  }
  const done=new Set(state.map(key));
  const remaining=pairs.filter(p=>!done.has(key(p)));
  const prefix=state;
  const next=await coordinateAssociated({pairs:remaining,enabled:true,verify,publish,save:async suffix=>save([...prefix,...suffix]),claim,runId,recoverPublication,recoverVerification});
  return [...prefix,...next];
}
