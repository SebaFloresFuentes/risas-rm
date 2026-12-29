// E2: reposición de una función agotada según la fuerza de la evidencia.
//
// Solo actúa cuando el estado vigente es `sold_out` y la observación nueva
// dice `available` o `limited`. La reposición la aplica después la RPC
// comercial a partir de la observación enviada; por eso, mientras la
// reposición no esté justificada, la observación se envía como `unknown`
// (sin `verified_at`): queda en el historial, no cambia el estado público y
// nunca se inventa un estado contrario.
//
// Nivel A (inmediato): evidencia oficial, inequívoca y específica de la
// función. Nivel B: cualquier otra confirmación; exige dos verificaciones
// consecutivas con la misma conclusión y sin señales contrarias. Una señal
// desconocida nunca cuenta como confirmación.

const RESTOCK_STATES = new Set(["available", "limited"]);
const TIME_IN_START = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Nivel de la evidencia de una observación de disponibilidad.
 * @returns {"A" | "B" | null} null si no hay confirmación utilizable.
 */
export function restockEvidenceTier(observation, { startDate } = {}) {
  const status = observation?.availabilityStatus;
  if (!RESTOCK_STATES.has(status) || !observation?.availabilityVerifiedAt) return null;
  const evidence = Array.isArray(observation.availabilityEvidence) ? observation.availabilityEvidence.map(String) : [];
  if (evidence.length === 0) return null;
  // Comedy Pass: producto principal visible de la función emparejada por
  // fecha y hora explícitas, con todas las variantes consideradas.
  // Con año inferido no basta una lectura: exige la segunda verificación.
  if (evidence.includes("comedypass:performance_matched") && !evidence.includes("comedypass:year_inferred") && evidence.some((e) => e.startsWith("comedypass:product_stock:"))) return "A";
  // Ticketéalo: tarjeta principal de la función emparejada por fecha y hora.
  if (evidence.some((e) => /^ticketealo:visible_primary_(available|limited)$/.test(e))) return "A";
  // JSON-LD del proveedor: solo es de la función si el emparejamiento se hizo
  // con fecha y hora conocidas; sin hora acepta nodos genéricos.
  if (observation.availabilitySource === "json_ld" && evidence.every((e) => e.startsWith("json_ld:"))
      && TIME_IN_START.test(String(startDate ?? ""))) return "A";
  return "B";
}

/** Normaliza la conclusión de una verificación a disponible/agotado/desconocido. */
function verdict(observation) {
  const s = observation?.availabilityStatus;
  if (RESTOCK_STATES.has(s) && observation?.availabilityVerifiedAt) return "restock";
  if (s === "sold_out" && observation?.availabilityVerifiedAt) return "sold_out";
  return "unknown";
}

/**
 * Decide si una función agotada puede marcarse como repuesta.
 * - previousStatus: estado vigente publicado.
 * - first: primera verificación del ciclo.
 * - second: verificación consecutiva independiente (o null si no se hizo).
 * @returns {{ action: "not_applicable" | "restock" | "needs_second_check" | "hold", tier: string | null, reason: string }}
 */
export function decideRestock({ previousStatus, first, second = null, startDate } = {}) {
  if (previousStatus !== "sold_out" || verdict(first) !== "restock") {
    return { action: "not_applicable", tier: null, reason: "no_restock_signal" };
  }
  if (first?.availabilityContradiction) return { action: "hold", tier: null, reason: "contradictory_evidence" };
  const tier = restockEvidenceTier(first, { startDate });
  if (tier === "A") return { action: "restock", tier, reason: "official_performance_evidence" };
  if (second === null || second === undefined) return { action: "needs_second_check", tier, reason: "weaker_evidence" };
  const v2 = verdict(second);
  if (v2 === "unknown") return { action: "hold", tier, reason: "second_check_unknown" };
  if (v2 === "sold_out" || second?.availabilityContradiction) return { action: "hold", tier, reason: "second_check_contradicts" };
  return { action: "restock", tier, reason: "two_consecutive_checks" };
}

/**
 * Observación que se envía a la base. Si la reposición no procede, se
 * retiene como `unknown` con un marcador de procedencia: el estado agotado
 * vigente se conserva y el historial registra por qué.
 */
export function observationForSubmission(observation, decision) {
  if (decision.action === "restock" || decision.action === "not_applicable") {
    return decision.tier ? { ...observation, availabilityEvidence: [...(observation.availabilityEvidence ?? []), `restock:${decision.reason}`] } : observation;
  }
  return {
    ...observation,
    availabilityStatus: "unknown",
    availabilitySource: null,
    availabilityVerifiedAt: null,
    availabilityEvidence: [...(observation.availabilityEvidence ?? []), `restock_withheld:${decision.reason}`],
  };
}
