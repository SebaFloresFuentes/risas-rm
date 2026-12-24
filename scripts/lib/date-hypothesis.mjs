// La hipótesis conserva su procedencia; no convierte el año en explícito.
export function hypothesizeDate({ day, month, year = null, weekday = null, currentListing = false }, now = new Date()) {
  if (!Number.isInteger(day) || !Number.isInteger(month) || day < 1 || month < 1 || month > 12) return { date: null, status: "ambiguous" };
  const valid = (y) => {
    const d = new Date(Date.UTC(y, month - 1, day));
    return d.getUTCFullYear() === y && d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? d : null;
  };
  if (year != null) {
    const d = valid(year);
    return d ? { date: d.toISOString().slice(0, 10), status: "confirmed" } : { date: null, status: "ambiguous" };
  }
  if (!currentListing || (weekday != null && (!Number.isInteger(weekday) || weekday < 0 || weekday > 6))) return { date: null, status: "ambiguous" };
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type).value;
  const today = `${get("year")}-${get("month")}-${get("day")}`;
  for (const y of [Number(get("year")), Number(get("year")) + 1]) {
    const d = valid(y);
    if (!d) continue;
    const date = d.toISOString().slice(0, 10);
    if (date >= today) {
      if (weekday != null && d.getUTCDay() !== weekday) return { date, status: "ambiguous", reason: "weekday_conflict" };
      return { date, status: "inferred" };
    }
  }
  return { date: null, status: "ambiguous" };
}
