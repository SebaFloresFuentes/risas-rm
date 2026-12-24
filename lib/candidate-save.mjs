// Guardado de «Editar información». Los errores esperables se devuelven como estado
// (no se lanzan) para que el panel muestre el motivo y conserve lo escrito.
import { preserveInferredYear } from './inferred-year.mjs';

export const SAVE_MESSAGES = {
  saved: 'Cambios guardados.',
  session: 'No se guardó: tu sesión ya no es válida. Inicia sesión en otra pestaña y vuelve a pulsar «Guardar cambios».',
  denied: 'No se guardó: tu cuenta no tiene permisos administrativos.',
  read: 'No se guardó: no se pudo leer el candidato. Reintenta en unos segundos.',
  write: 'No se pudo guardar. Comprueba que el candidato siga pendiente y vuelve a intentarlo.',
  unconfirmed: 'No se pudo confirmar el guardado. Tus datos siguen en el formulario: revisa la conexión y vuelve a intentarlo.',
};

const fail = (message) => ({ ok: false, message });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Valida el formulario. Devuelve { error } o { id, values, notes }. */
export function parseCandidateForm(formData) {
  const field = (name) => {
    const value = formData.get(name);
    return typeof value === 'string' ? value.trim() : '';
  };
  const id = field('id');
  if (!UUID.test(id)) return { error: 'No se guardó: identificador inválido.' };

  const comedian = field('comedian');
  const show = field('show');
  const eventDate = field('event_date');
  const eventTime = field('event_time');
  const venue = field('venue');
  const comuna = field('comuna');
  const priceInput = field('price_from');

  if (comedian.length > 200 || show.length > 200 || venue.length > 200 || comuna.length > 120) {
    return { error: 'No se guardó: uno de los textos es demasiado largo.' };
  }
  if (eventDate && !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return { error: 'No se guardó: fecha inválida.' };
  if (eventTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(eventTime)) return { error: 'No se guardó: hora inválida.' };

  const price = priceInput === '' ? null : Number(priceInput);
  if (price !== null && (!Number.isSafeInteger(price) || price < 0)) return { error: 'No se guardó: precio inválido.' };

  const urls = {};
  for (const [name, label] of [['ticket_url', 'enlace de entradas'], ['source_url', 'fuente oficial']]) {
    const value = field(name);
    urls[name] = null;
    if (!value) continue;
    let url;
    try { url = new URL(value); } catch { url = null; }
    if (!url || !['https:', 'http:'].includes(url.protocol)) return { error: `No se guardó: URL inválida en ${label}.` };
    urls[name] = url.toString();
  }

  return {
    id,
    notes: field('editorial_notes'),
    values: {
      comedian: comedian || null,
      show: show || null,
      event_date: eventDate || null,
      event_time: eventTime || null,
      venue: venue || null,
      venue_address: field('venue_address') || null,
      comuna: comuna || null,
      price_from: price,
      ticket_provider: field('ticket_provider') || null,
      ...urls,
    },
  };
}

/** Comprueba permisos y actualiza solo una candidata pendiente. */
export async function persistCandidate(supabase, parsed) {
  const { data: auth, error: authError } = await supabase.auth.getClaims();
  if (authError || !auth?.claims?.sub) return fail(SAVE_MESSAGES.session);

  const { data: admin, error: adminError } = await supabase
    .from('admin_users').select('user_id').eq('user_id', auth.claims.sub).maybeSingle();
  if (adminError || !admin) return fail(SAVE_MESSAGES.denied);

  const { data: current, error: currentError } = await supabase
    .from('event_candidates').select('editorial_notes').eq('id', parsed.id).maybeSingle();
  if (currentError || !current) return fail(SAVE_MESSAGES.read);

  const { data, error } = await supabase
    .from('event_candidates')
    .update({ ...parsed.values, editorial_notes: preserveInferredYear(current.editorial_notes, parsed.notes) })
    .eq('id', parsed.id)
    .eq('review_status', 'pending')
    .select('id')
    .maybeSingle();
  if (error || !data) return fail(SAVE_MESSAGES.write);

  return { ok: true, message: SAVE_MESSAGES.saved };
}

/**
 * Envoltura del envío en el navegador: un solo envío a la vez y ningún fallo de
 * red sin mensaje. `begin` devuelve false mientras hay un guardado en curso.
 */
export function createSaveGuard(action) {
  let busy = false;
  return {
    begin() {
      if (busy) return false;
      busy = true;
      return true;
    },
    async run(previous, formData) {
      try {
        return await action(previous, formData);
      } catch {
        return fail(SAVE_MESSAGES.unconfirmed);
      } finally {
        busy = false;
      }
    },
  };
}
