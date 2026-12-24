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

const CHANGED = new Set(["accepted", "dismissed"]);
const UNCHANGED = new Set(["superseded_by_editorial_change", "candidate_not_pending", "already_resolved", "not_found"]);

/**
 * Tipo de resultado mostrado al editor:
 * - success: todas las seleccionadas se aceptaron o descartaron;
 * - partial: unas cambiaron y otras no (superadas, ya resueltas o sin confirmar);
 * - unchanged: ninguna cambió porque ya estaban resueltas o superadas;
 * - unconfirmed: hubo errores y nada se confirmó; recargar antes de reintentar;
 * - rejected: la solicitud se rechazó antes de tocar la base (validación o permisos).
 * @param {Record<string, number>} counts
 * @param {number} unknown
 * @returns {"success" | "partial" | "unchanged" | "unconfirmed" | "rejected"}
 */
function resultKind(counts, unknown) {
  const changed = [...CHANGED].reduce((n, k) => n + (counts[k] ?? 0), 0);
  const unchanged = [...UNCHANGED].reduce((n, k) => n + (counts[k] ?? 0), 0);
  if (unknown && !changed && !unchanged) return (counts.permission ?? 0) > 0 && !(counts.error ?? 0) ? "rejected" : "unconfirmed";
  if (unknown || (changed && unchanged)) return "partial";
  if (changed) return "success";
  return "unchanged";
}

export const RESULT_TITLES = /** @type {const} */ ({
  success: "Operación completada",
  partial: "Aplicada parcialmente",
  unchanged: "Sin cambios: ya estaban resueltas o superadas",
  unconfirmed: "Resultado sin confirmar",
  rejected: "Operación rechazada: no se cambió nada",
});

/**
 * @param {{ id: string, status: string }[]} items
 * @param {number} requested
 * @returns {{ ok: boolean, kind: "success" | "partial" | "unchanged" | "unconfirmed" | "rejected", message: string, counts: Record<string, number> }}
 */
export function summarizeResolutions(items, requested) {
  const counts = items.reduce((acc, item) => ({ ...acc, [item.status]: (acc[item.status] ?? 0) + 1 }), /** @type {Record<string, number>} */ ({}));
  const unknown = (counts.error ?? 0) + (counts.permission ?? 0) + Math.max(requested - items.length, 0);
  const parts = [];
  if (counts.accepted) parts.push(`${counts.accepted} aceptada${counts.accepted === 1 ? "" : "s"}`);
  if (counts.dismissed) parts.push(`${counts.dismissed} descartada${counts.dismissed === 1 ? "" : "s"}`);
  const superseded = (counts.superseded_by_editorial_change ?? 0) + (counts.candidate_not_pending ?? 0);
  if (superseded) parts.push(`${superseded} superada${superseded === 1 ? "" : "s"} sin cambios`);
  if (counts.already_resolved) parts.push(`${counts.already_resolved} ya resuelta${counts.already_resolved === 1 ? "" : "s"} antes`);
  if (counts.not_found) parts.push(`${counts.not_found} inexistente${counts.not_found === 1 ? "" : "s"}`);
  if (counts.permission) parts.push(`${counts.permission} rechazada${counts.permission === 1 ? "" : "s"} por permisos`);
  const pending = (counts.error ?? 0) + Math.max(requested - items.length, 0);
  if (pending) parts.push(`${pending} sin confirmar: recarga antes de reintentar`);
  const kind = items.length ? resultKind(counts, unknown) : "unconfirmed";
  return { ok: unknown === 0, kind, message: parts.length ? `${parts.join(" · ")}.` : "No se procesó ninguna sugerencia.", counts };
}

// Nombre provisional que la base trata como campo vacío
// (private.radarrisas_candidate_field_v1): aceptar lo reemplaza.
export const PROVISIONAL_SHOW = "Stand-up comedy";

/** @param {string} field @param {string | null | undefined} value */
export function isProvisionalValue(field, value) {
  return field === "show" && typeof value === "string" && value.trim() === PROVISIONAL_SHOW;
}

/**
 * Responsable legible sin consultar datos ajenos: «Tú» para el administrador
 * actual; para otro, un identificador corto del UUID (RLS solo permite leer la
 * propia fila de admin_users y no se exponen correos).
 * @param {string | null | undefined} resolvedBy
 * @param {string | null | undefined} currentUserId
 */
export function responsibleLabel(resolvedBy, currentUserId) {
  if (!resolvedBy) return "no registrado";
  if (currentUserId && resolvedBy.toLowerCase() === currentUserId.toLowerCase()) return "Tú";
  return `Otro administrador (${resolvedBy.slice(0, 8)})`;
}

/**
 * Etiqueta accesible de la casilla de selección.
 * @param {{ field: keyof typeof FIELD_LABELS, suggestedValue: string, candidate: { label: string, when: string } | null }} s
 */
export function selectionLabel(s) {
  const target = s.candidate ? `${s.candidate.label}, ${s.candidate.when}` : "candidata no disponible";
  return `Seleccionar sugerencia: ${FIELD_LABELS[s.field] ?? s.field} «${s.suggestedValue}» para ${target}`;
}

/** La tabla o la función no existen en este entorno (migración no aplicada). */
export function suggestionsUnavailable(error) {
  return Boolean(error && ["42P01", "42883", "PGRST202", "PGRST205"].includes(String(error.code)));
}
