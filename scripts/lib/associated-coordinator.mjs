// The callbacks hold the separate technical identities and server-side checks.
// This function never infers publication permission from local artifacts.
export async function coordinateAssociated({pairs, enabled, verify, publish, save}) {
  const results=[];
  for(const pair of pairs) {
    let verification;
    try { verification=await verify(pair); }
    catch { results.push({...pair,status:'verification_error'}); await save(results); continue; }
    if(verification.observationId!==pair.observationId || verification.dryRun===enabled || !['verified','mismatch','unavailable'].includes(verification.result)) {
      results.push({...pair,status:'invalid_verification_result'}); await save(results); continue;
    }
    if(!enabled || verification.result!=='verified') {
      results.push({...pair,status:enabled?'review':'dry_run',verification:verification.result}); await save(results); continue;
    }
    // Persist intent before the write: process death can leave an unknown
    // outcome, which must be reconciled against the database before retrying.
    results.push({...pair,status:'publication_in_flight'});
    await save(results);
    let decision;
    try { decision=await publish(pair,verification); }
    catch { results[results.length-1]={...pair,status:'publication_outcome_unknown'}; await save(results); continue; }
    if(!['published','review','blocked'].includes(decision?.status)) {
      results[results.length-1]={...pair,status:'publication_outcome_unknown'}; await save(results); continue;
    }
    results[results.length-1]={...pair,status:decision.status,reasons:decision.reasons??[],idempotent:decision.idempotent===true};
    await save(results);
  }
  return results;
}
