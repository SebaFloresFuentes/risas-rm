// Frescura de la verificación comercial para el panel de administración (C.3).
// Se calcula con campos que ya existen en `events`; no requiere migraciones.
// Umbrales alineados con el monitor externo «Commercial» (periodo 6 h + 2 h):
// hasta 8 h es normal; más de 8 h, retraso; más de 24 h, crítico.

export const COMMERCIAL_STALE_HOURS = 8;
export const COMMERCIAL_CRITICAL_HOURS = 24;

/**
 * Tiempo transcurrido legible: minutos por debajo de una hora y horas con un
 * decimal a partir de ahí («hace 24 minutos», «hace 2.5 h»).
 * @param {number | null} elapsedMs
 */
export function formatElapsed(elapsedMs) {
  if (elapsedMs === null || !Number.isFinite(elapsedMs)) return null;
  const ms = Math.max(0, elapsedMs);
  if (ms < 36e5) {
    const minutes = Math.floor(ms / 6e4);
    if (minutes < 1) return "hace menos de 1 minuto";
    return minutes === 1 ? "hace 1 minuto" : `hace ${minutes} minutos`;
  }
  return `hace ${Math.round((ms / 36e5) * 10) / 10} h`;
}

/** @param {unknown} value */
function toTime(value) {
  if (typeof value !== "string" || value === "") return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

/**
 * @param {{latestAttemptAt?: string | null, latestVerifiedAt?: string | null, upcomingEvents?: number | null, upcomingUnknown?: number | null}} input
 * @param {Date} [now]
 * @returns {{level: "ok" | "stale" | "critical" | "unknown", hoursSinceAttempt: number | null, hoursSinceVerified: number | null, attemptLabel: string | null, verifiedLabel: string | null, upcomingEvents: number | null, upcomingUnknown: number | null, message: string}}
 */
export function commercialFreshness(input, now = new Date()) {
  const attempt = toTime(input.latestAttemptAt);
  const verified = toTime(input.latestVerifiedAt);
  const hours = (/** @type {number | null} */ time) =>
    time === null ? null : Math.max(0, Math.round(((now.getTime() - time) / 36e5) * 10) / 10);
  const hoursSinceAttempt = hours(attempt);
  const hoursSinceVerified = hours(verified);
  const attemptLabel = attempt === null ? null : formatElapsed(now.getTime() - attempt);
  const verifiedLabel = verified === null ? null : formatElapsed(now.getTime() - verified);
  const upcomingEvents = Number.isInteger(input.upcomingEvents) ? /** @type {number} */ (input.upcomingEvents) : null;
  const upcomingUnknown = Number.isInteger(input.upcomingUnknown) ? /** @type {number} */ (input.upcomingUnknown) : null;
  const base = { hoursSinceAttempt, hoursSinceVerified, attemptLabel, verifiedLabel, upcomingEvents, upcomingUnknown };

  if (hoursSinceAttempt === null) {
    return { ...base, level: "unknown", message: "Sin registro de verificaciones comerciales: no se puede confirmar que la automatización esté funcionando." };
  }
  if (hoursSinceAttempt > COMMERCIAL_CRITICAL_HOURS) {
    return { ...base, level: "critical", message: `Última verificación comercial ${attemptLabel}: la automatización parece detenida. Revisa GitHub Actions.` };
  }
  if (hoursSinceAttempt > COMMERCIAL_STALE_HOURS) {
    return { ...base, level: "stale", message: `Última verificación comercial ${attemptLabel}: más de lo esperado. GitHub puede estar retrasando los ciclos programados.` };
  }
  return { ...base, level: "ok", message: `Última verificación comercial ${attemptLabel}.` };
}
