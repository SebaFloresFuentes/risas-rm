// Convierte el formulario de una función publicada en los cambios que acepta
// radarrisas_admin_update_event_v1: solo viaja lo que la persona modificó.
export const AVAILABILITY = ["unknown", "available", "limited", "sold_out"];
const TEXT = ["comedian", "show", "venue", "venue_address", "comuna", "ticket_url", "image_url"];
const REQUIRED = ["comedian", "show", "venue", "comuna", "event_date", "event_time"];

/** @returns {{ error?: string, changes?: Record<string, unknown> }} */
export function buildEventChanges(form, original) {
  const read = (name) => String(form.get(name) ?? "").trim();
  const next = {};
  for (const name of TEXT) next[name] = read(name) || null;
  next.event_date = read("event_date") || null;
  next.event_time = read("event_time").slice(0, 5) || null;
  const price = read("price_from");
  next.price_from = price === "" ? null : Number(price);
  next.availability_status = read("availability_status");
  next.featured = form.get("featured") === "on";

  for (const name of REQUIRED) if (!next[name]) return { error: "Completa los campos obligatorios." };
  if (next.price_from !== null && (!Number.isSafeInteger(next.price_from) || next.price_from < 0)) return { error: "El precio debe ser un número entero." };
  if (!AVAILABILITY.includes(next.availability_status)) return { error: "Disponibilidad inválida." };
  for (const name of ["ticket_url", "image_url"]) if (next[name] && !/^https:\/\/\S+$/i.test(next[name])) return { error: "Los enlaces deben ser HTTPS." };

  const current = { ...original, event_time: original.event_time?.slice(0, 5) ?? null };
  /** @type {Record<string, unknown>} */
  const changes = {};
  for (const [name, value] of Object.entries(next)) if (value !== (current[name] ?? null)) changes[name] = value;
  if (form.get("release_automation") === "on") changes.release_automation = true;
  return { changes };
}
