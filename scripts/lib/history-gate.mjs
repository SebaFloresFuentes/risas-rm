export async function classifyBeforeIngest(candidate, call) {
  const classification = await call("radarrisas_classify_candidate_history_v2", { p_candidate: candidate });
  const statuses = ["review_required", "possible_match", "existing_or_review", "approved_or_review", "rejected_or_review", "archived_or_review"];
  if (!statuses.includes(classification?.status)) throw new Error("Clasificación histórica no reconocida");
  const warning = classification.status === "review_required" ? "Revisión histórica requerida" : `Posible coincidencia histórica: ${classification.status}`;
  return { ...candidate, editorial_notes: `${candidate.editorial_notes ?? ""}; ${warning}` };
}
