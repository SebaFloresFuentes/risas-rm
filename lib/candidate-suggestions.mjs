// Reglas puras de la revisión administrativa de sugerencias de enriquecimiento
// (migración 202612070001). La base decide en cada resolución: bloquea la
// candidata, exige que siga pendiente y que el campo no haya cambiado desde la
// sugerencia; si cambió, la sugerencia queda superada y se conserva el valor
// editorial. Aquí solo se valida la solicitud y se resume el resultado.

export const MAX_BULK_SUGGESTIONS = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const FIELD_LABELS = /** @type {const} */ ({
  comedian: "Comediante",
  show: "Espectáculo",
  venue: "Recinto",
  venue_address: "Dirección",
  comuna: "Comuna",
  ticket_url: "Enlace de compra",
});

export const RESOLUTION_LABELS = /** @type {const} */ ({
  accepted: "Aceptada: el valor se copió a la candidata pendiente",
  dismissed: "Descartada",
  already_resolved: "Ya estaba resuelta; no se cambió nada",
  superseded_by_editorial_change: "Superada: el campo cambió desde la sugerencia y se conservó el valor editorial",
  candidate_not_pending: "Superada: la candidata ya no está pendiente",
  not_found: "No existe",
  error: "Sin confirmar: el resultado es desconocido",
  permission: "Rechazada por permisos",
});

/**
 * @param {{ ids: unknown[], decision: unknown, note: unknown, confirmBulk: unknown }} input
 * @returns {{ ok: true, ids: string[], decision: "accept" | "dismiss", note: string | null } | { ok: false, message: string }}
 */
export function parseSuggestionDecision({ ids, decision, note, confirmBulk }) {
  if (decision !== "accept" && decision !== "dismiss") return { ok: false, message: "Elige aceptar o descartar." };
  if (!Array.isArray(ids) || ids.length === 0) return { ok: false, message: "Selecciona al menos una sugerencia." };
  if (ids.some((id) => typeof id !== "string" || !UUID.test(id))) return { ok: false, message: "La selección contiene identificadores inválidos." };
  const unique = [...new Set(ids.map((id) => String(id).toLowerCase()))];
  if (unique.length > MAX_BULK_SUGGESTIONS) return { ok: false, message: `Se pueden resolver como máximo ${MAX_BULK_SUGGESTIONS} sugerencias por operación.` };
  if (note !== null && note !== undefined && typeof note !== "string") return { ok: false, message: "Nota inválida." };
  const text = typeof note === "string" ? note.trim() : "";
  if (text.length > 500) return { ok: false, message: "La nota admite como máximo 500 caracteres." };
  if (decision === "accept" && unique.length > 1 && confirmBulk !== "on") return { ok: false, message: "Confirma la aceptación en bloque: cada valor se copiará a su candidata pendiente." };
  return { ok: true, ids: unique, decision, note: text || null };
}

/**
 * Traduce la respuesta de la RPC o su error a un estado mostrado al editor.
 * @param {{ status?: string } | null | undefined} data
 * @param {{ code?: string, message?: string } | null | undefined} error
 */
export function resolutionStatus(data, error) {
  if (error) return error.code === "42501" ? "permission" : "error";
  const status = data?.status;
  return typeof status === "string" && status in RESOLUTION_LABELS && status !== "error" && status !== "permission" ? status : "error";
}

/**
 * @param {{ id: string, status: string }[]} items
 * @param {number} requested
 * @returns {{ ok: boolean, message: string, counts: Record<string, number> }}
 */
export function summarizeResolutions(items, requested) {
  const counts = items.reduce((acc, item) => ({ ...acc, [item.status]: (acc[item.status] ?? 0) + 1 }), /** @type {Record<string, number>} */ ({}));
  const unknown = (counts.error ?? 0) + (counts.permission ?? 0) + Math.max(requested - items.length, 0);
  const parts = [];
  if (counts.accepted) parts.push(`${counts.accepted} aceptada${counts.accepted === 1 ? "" : "s"}`);
  if (counts.dismissed) parts.push(`${counts.dismissed} descartada${counts.dismissed === 1 ? "" : "s"}`);
  const superseded = (counts.superseded_by_editorial_change ?? 0) + (counts.candidate_not_pending ?? 0);
  if (superseded) parts.push(`${superseded} superada${superseded === 1 ? "" : "s"} sin cambios`);
  if (counts.already_resolved) parts.push(`${counts.already_resolved} ya resuelta${counts.already_resolved === 1 ? "" : "s"}`);
  if (counts.not_found) parts.push(`${counts.not_found} inexistente${counts.not_found === 1 ? "" : "s"}`);
  if (unknown) parts.push(`${unknown} sin confirmar: recarga antes de reintentar`);
  return { ok: unknown === 0, message: parts.length ? `${parts.join(" · ")}.` : "No se procesó ninguna sugerencia.", counts };
}

/** La tabla o la función no existen en este entorno (migración no aplicada). */
export function suggestionsUnavailable(error) {
  return Boolean(error && ["42P01", "42883", "PGRST202", "PGRST205"].includes(String(error.code)));
}
