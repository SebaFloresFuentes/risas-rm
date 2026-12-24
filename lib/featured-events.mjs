// Selección del panel «Shows destacados».
//
// Si hay destacados vigentes, se muestran solo esos (hasta dos). Si no hay
// ninguno, se muestran hasta las dos próximas funciones vigentes.

import { activePerformances } from "./performance-schedule.mjs";

export const HIGHLIGHTS_LIMIT = 2;

/**
 * `fetchRows(featuredOnly)` devuelve las filas verificadas desde el día
 * anterior, ordenadas por fecha y hora. La segunda consulta solo se hace si la
 * de destacados no deja ninguna función vigente. Los errores se propagan.
 */
export async function loadHighlights(fetchRows, now = new Date()) {
  // Una función cancelada sigue en la cartelera, pero nunca se destaca.
  const open = async (featuredOnly) => activePerformances(await fetchRows(featuredOnly), now).filter((event) => !event.cancelled);
  const featured = await open(true);
  const rows = featured.length ? featured : await open(false);
  return rows.slice(0, HIGHLIGHTS_LIMIT);
}
