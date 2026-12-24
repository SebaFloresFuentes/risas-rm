import { normalizeText } from './event-normalization.mjs';

// Clave para eliminar únicamente observaciones repetidas en el mismo feed;
// no afirma que dos anuncios describan la misma función.
export function discoveryObservationKey(event) {
  const discriminator = ['Ticketealo', 'Club San Miguel', 'Palermo Teatro Bar'].includes(event.source) ? event.sourceId ?? event.name : event.name;
  return JSON.stringify([normalizeText(event.source), event.url ?? null, event.date ?? `${event.day}-${event.month}`, event.time ?? null, discriminator ?? null]);
}
