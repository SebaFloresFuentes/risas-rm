const allowed = new Set(['review_required', 'possible_match', 'same_source_record', 'shared_url', 'reused_url', 'confirmed_performance', 'historical_confirmed', 'incomplete_source_record']);

export async function classifySourceBeforeIngest(candidate, call) {
  const result = await call('radarrisas_classify_candidate_history_v3', { p_candidate: candidate });
  if (!allowed.has(result?.status)) throw new Error('Clasificación histórica no reconocida o requiere revisión');
  return result.status;
}
