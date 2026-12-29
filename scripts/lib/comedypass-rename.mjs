import { normalizeEventUrl } from './event-normalization.mjs';

// Comedy Pass añadió «-seminario» a sus direcciones de Comedy Restobar (29-12-2026) y redirige las
// antiguas. Solo ese cambio conserva la identidad de la función; cualquier otra redirección no.
export function isSameComedyPassProduct(storedUrl, finalUrl) {
  const stored = normalizeEventUrl(storedUrl), final = normalizeEventUrl(finalUrl);
  if (!stored || !final) return false;
  if (stored === final) return true;
  const a = new URL(stored), b = new URL(final);
  if (a.hostname !== 'comedypass.online' || b.hostname !== a.hostname || !b.pathname.startsWith('/tienda/')) return false;
  return !a.pathname.includes('-seminario') && b.pathname.replace('-comedy-restobar-seminario', '-comedy-restobar') === a.pathname;
}
