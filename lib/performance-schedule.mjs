// Ciclo de vida temporal de una función en America/Santiago.
//
// La cartelera activa retira una función 120 minutos después de su inicio o,
// si la fuente confirma la hora de término, cuando termina. Solo decide qué
// se muestra: no archiva, no borra y nunca reactiva nada (el archivado lo
// sigue haciendo la base).

export const TIME_ZONE = "America/Santiago";
export const FINISHED_MARGIN_MINUTES = 120;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/;

function parseDate(value) {
  const m = DATE_RE.exec(String(value ?? "").trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return { y, mo, d };
}

function parseTime(value) {
  const m = TIME_RE.exec(String(value ?? "").trim());
  return m ? { h: Number(m[1]), mi: Number(m[2]) } : null;
}

function wallClockParts(instantMs) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(instantMs));
  const get = (type) => Number(parts.find((p) => p.type === type)?.value);
  return { y: get("year"), mo: get("month"), d: get("day"), h: get("hour"), mi: get("minute"), s: get("second") };
}

function offsetMs(instantMs) {
  const p = wallClockParts(instantMs);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.trunc(instantMs / 1000) * 1000;
}

/**
 * Instante de una hora local de Santiago. En el salto de primavera (hora
 * inexistente) se desplaza la duración del salto; en el retroceso de otoño
 * (hora repetida) toma la segunda ocurrencia, igual que PostgreSQL
 * (`AT TIME ZONE`): así el sitio y el archivado de la base coinciden y una
 * función nunca se retira antes de tiempo.
 */
export function santiagoInstant(dateValue, timeValue) {
  const date = parseDate(dateValue);
  const time = parseTime(timeValue);
  if (!date || !time) return null;
  const wall = Date.UTC(date.y, date.mo - 1, date.d, time.h, time.mi);
  const candidates = new Set();
  for (const probe of [wall - 36e5 * 6, wall, wall + 36e5 * 6]) candidates.add(wall - offsetMs(probe));
  const exact = [...candidates].filter((ms) => {
    const p = wallClockParts(ms);
    return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) === wall;
  }).sort((a, b) => a - b);
  if (exact.length) return new Date(exact[exact.length - 1]);
  // Hora inexistente (salto de primavera): se desplaza con el desfase previo
  // al cambio, como hace JavaScript con las horas locales (00:30 → 01:30).
  return new Date(wall - offsetMs(wall - 36e5 * 6));
}

/** Fecha civil de Santiago (YYYY-MM-DD) de un instante. */
export function santiagoDate(now = new Date()) {
  const p = wallClockParts(now.getTime());
  return `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** Día civil anterior: límite inferior de la consulta de la cartelera activa. */
export function activeListingFromDate(now = new Date()) {
  const today = parseDate(santiagoDate(now));
  const prev = new Date(Date.UTC(today.y, today.mo - 1, today.d - 1));
  return prev.toISOString().slice(0, 10);
}

/**
 * Instante a partir del cual la función se considera finalizada.
 * - Hora de término confirmada (`confirmedEndTime`): se usa; si es anterior
 *   o igual al inicio, se entiende que termina al día siguiente.
 * - Si no: inicio + 120 min.
 * - Hora de inicio desconocida: final del día civil (00:00 del día
 *   siguiente), para no retirar antes de tiempo una función de ese día.
 * Devuelve null si la fecha no es válida (no se oculta nada por error).
 */
export function performanceFinishedAt(event, { marginMinutes = FINISHED_MARGIN_MINUTES } = {}) {
  const date = parseDate(event?.event_date ?? event?.date);
  if (!date) return null;
  const startTime = event?.event_time ?? event?.time;
  const start = santiagoInstant(event?.event_date ?? event?.date, startTime);
  if (!start) {
    const next = new Date(Date.UTC(date.y, date.mo - 1, date.d + 1)).toISOString().slice(0, 10);
    return santiagoInstant(next, "00:00");
  }
  const end = parseTime(event?.confirmedEndTime ?? event?.confirmed_end_time);
  if (end) {
    const startParts = parseTime(startTime);
    const sameDay = end.h * 60 + end.mi > startParts.h * 60 + startParts.mi;
    const endDate = sameDay ? event?.event_date ?? event?.date : new Date(Date.UTC(date.y, date.mo - 1, date.d + 1)).toISOString().slice(0, 10);
    const endInstant = santiagoInstant(endDate, `${String(end.h).padStart(2, "0")}:${String(end.mi).padStart(2, "0")}`);
    if (endInstant) return endInstant;
  }
  return new Date(start.getTime() + marginMinutes * 60_000);
}

/** true solo cuando consta que la función ya terminó (o pasó su margen). */
export function isPerformanceFinished(event, now = new Date(), options) {
  const finishedAt = performanceFinishedAt(event, options);
  return finishedAt !== null && now.getTime() >= finishedAt.getTime();
}

/** Filtra la cartelera activa conservando el orden recibido. */
export function activePerformances(events, now = new Date(), options) {
  return (events ?? []).filter((event) => !isPerformanceFinished(event, now, options));
}
