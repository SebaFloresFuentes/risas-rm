// Caricaturas de comediantes para las tarjetas de la cartelera.
//
// Cada caricatura pertenece a un comediante identificado por un `id` estable
// (slug) del manifiesto `data/comedian-caricatures.json`, no al show ni al
// título del evento. Un evento se asocia a ese id solo si su campo
// `comedian` coincide exactamente (sin distinguir mayúsculas, tildes ni
// espacios) con un alias declarado. No hay coincidencias parciales: un evento
// con varios intérpretes («Pedro Ruminot + Alison Mandel») o un nombre
// parecido («Lucho Mellera» frente a «Lucho Miranda») no recibe caricatura y
// usa la portada de respaldo. Si un alias aparece en dos comediantes, se
// considera ambiguo y no se resuelve.

export const CARICATURE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** @param {unknown} text */
export function normalizeComedianName(text) {
  if (typeof text !== "string") return "";
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("es-CL")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Construye el índice alias → entrada a partir del manifiesto. Solo incluye
 * entradas con imagen generada. Los alias repetidos entre comediantes
 * distintos quedan marcados como ambiguos.
 * @param {{ comedians: Array<{ id: string, name: string, aliases: string[], image: { src: string, width: number, height: number } | null }> }} manifest
 */
export function buildCaricatureIndex(manifest) {
  const byId = new Map();
  const byAlias = new Map();
  const ambiguous = new Set();
  for (const entry of manifest?.comedians ?? []) {
    if (!entry || !CARICATURE_ID_PATTERN.test(entry.id) || !entry.image) continue;
    byId.set(entry.id, entry);
    for (const alias of [entry.name, ...(entry.aliases ?? [])]) {
      const key = normalizeComedianName(alias);
      if (!key) continue;
      const previous = byAlias.get(key);
      if (previous && previous.id !== entry.id) ambiguous.add(key);
      else byAlias.set(key, entry);
    }
  }
  for (const key of ambiguous) byAlias.delete(key);
  return { byId, byAlias, ambiguous };
}

/**
 * Resuelve la caricatura de un evento. Un `comedianId` explícito tiene
 * prioridad sobre el nombre; si se entrega y no existe, no se cae al nombre.
 * @param {ReturnType<typeof buildCaricatureIndex>} index
 * @param {{ comedianId?: string | null, comedian?: string | null }} event
 */
export function resolveCaricature(index, event) {
  if (event?.comedianId) return index.byId.get(event.comedianId) ?? null;
  const key = normalizeComedianName(event?.comedian);
  if (!key) return null;
  return index.byAlias.get(key) ?? null;
}
