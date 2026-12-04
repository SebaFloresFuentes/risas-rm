// The callbacks hold the separate technical identities and server-side checks.
// This function never infers publication permission from local artifacts.
export async function coordinateAssociated({pairs, enabled, verify, publish, save}) {
  const results=[];
  for(const pair of pairs) {
    if(enabled) { results.push({...pair,status:'verification_in_flight'}); await save(results); }
    let verification;
    try { verification=await verify(pair); }
    catch {
      if(enabled) results[results.length-1]={...pair,status:'verification_outcome_unknown'};
      else results.push({...pair,status:'verification_error'});
      await save(results); continue;
    }
    if(verification.observationId!==pair.observationId || verification.dryRun===enabled || !['verified','mismatch','unavailable'].includes(verification.result)) {
      if(enabled) results[results.length-1]={...pair,status:'invalid_verification_result'};
      else results.push({...pair,status:'invalid_verification_result'});
      await save(results); continue;
    }
    if(!enabled || verification.result!=='verified') {
      if(enabled) results[results.length-1]={...pair,status:'review',verification:verification.result};
      else results.push({...pair,status:'dry_run',verification:verification.result});
      await save(results); continue;
    }
    // Persist intent before the write: process death can leave an unknown
    // outcome, which must be reconciled against the database before retrying.
    if (!verification.verificationId) {
      results[results.length-1]={...pair,status:'invalid_verification_result'}; await save(results); continue;
    }
    results[results.length-1]={...pair,verificationId:verification.verificationId,status:'publication_in_flight'};
    await save(results);
    let decision;
    try { decision=await publish(pair,verification); }
    catch { results[results.length-1]={...pair,verificationId:verification.verificationId,status:'publication_outcome_unknown'}; await save(results); continue; }
    if(!['published','review','blocked'].includes(decision?.status)) {
      results[results.length-1]={...pair,verificationId:verification.verificationId,status:'publication_outcome_unknown'}; await save(results); continue;
    }
    results[results.length-1]={...pair,verificationId:verification.verificationId,status:decision.status,reasons:decision.reasons??[],idempotent:decision.idempotent===true};
    await save(results);
  }
  return results;
}

// Reconciliation never issues publication requests, even when no decision is
// visible: the original request may still arrive or be uncommitted.
export async function reconcileAssociated({runId, results, lookup, save}) {
  const updated=results.map(r=>({...r}));
  for(let index=0;index<updated.length;index++) {
    const row=updated[index];
    if (!['publication_in_flight','publication_outcome_unknown'].includes(row.status)) continue;
    if (!row.candidateId || !row.observationId || !row.verificationId) {
      updated[index]={...row,status:'publication_outcome_unknown',reconciliation:'missing_binding'};
      await save(updated); continue;
    }
    let result;
    try { result=await lookup({runId,candidateId:row.candidateId,observationId:row.observationId,verificationId:row.verificationId}); }
    catch { result={status:'unknown'}; }
    if(result?.status==='confirmed' && ['published','review','blocked'].includes(result.result)) {
      updated[index]={...row,status:result.result,decisionId:result.decision_id??null,eventId:result.event_id??null,reasons:result.reasons??[],reconciled:true};
    } else {
      updated[index]={...row,status:'publication_outcome_unknown',reconciliation:result?.status==='binding_conflict'?'binding_conflict':'unknown'};
    }
    await save(updated);
  }
  return updated;
}
