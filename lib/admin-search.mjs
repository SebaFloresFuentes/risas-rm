// Término de búsqueda del panel. Los nombres llevan puntos y apóstrofos
// («Mr. Feromonas»): se conservan y el valor va entre comillas en el filtro,
// porque PostgREST trata el punto, la coma y los paréntesis como sintaxis.
export function sanitizeSearch(value) {
  return String(value ?? "").slice(0, 80).replace(/[^\p{L}\p{N}\s.'’-]/gu, "").replace(/\s+/g, " ").trim();
}

export function candidateSearchFilter(search) {
  return ["comedian", "show", "venue"].map((column) => `${column}.ilike."%${search}%"`).join(",");
}
