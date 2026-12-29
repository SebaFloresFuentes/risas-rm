// Funciones sin dirección: el recinto del catálogo verificado, nombrado por la
// fuente como recinto o dentro del título, permite situarlas en la RM. Con
// dirección publicada, o con dos recintos posibles, no se decide nada aquí.
import { normalizeText } from "./event-normalization.mjs";

const has = (text, term) => Boolean(term) && ` ${text} `.includes(` ${term} `);

export function resolveCatalogueVenue({ venue, address, name }, entries) {
  if (String(address ?? "").trim()) return null;
  const named = normalizeText(venue ?? "");
  const title = normalizeText(name ?? "");
  const matches = entries.filter((entry) => (entry.aliases ?? [entry.name]).some((alias) => {
    const key = normalizeText(alias);
    return named ? named === key : has(title, key);
  }));
  return matches.length === 1 && matches[0].region === "rm" ? matches[0] : null;
}
