// D1 (etapa D): identificación de comediantes para la revisión editorial.
//
// Orden de evidencia, de más a menos fuerte:
//   1. intérpretes estructurados de la propia fuente (JSON-LD `performer`,
//      campo `artists` de la API del recinto) → confirmado;
//   2. alias del catálogo editorial `data/comedians.json` → confirmado;
//   3. nombre leído del título por una regla explícita que coincide con un
//      intérprete confirmado por (1) en otra ficha de la misma ejecución o con
//      el catálogo → confirmado por corroboración;
//   4. nombre leído del título sin corroboración → inferido (solo sugerencia,
//      la candidata sigue en verificación);
//   5. sin nombre → desconocido.
//
// Nunca se inventan nombres: solo se recorta texto publicado por la fuente.
// La confirmación sirve a la revisión editorial manual; no cambia las
// competencias de fuente ni los niveles de evidencia del motor de publicación.
import { normalizeText } from './event-normalization.mjs';

const MAX_PERFORMERS = 8;
const MONTHS = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre';

// Palabras que indican que el texto no es un nombre de intérprete.
const GENERIC = new Set([
  'comedia', 'stand', 'standup', 'up', 'open', 'mic', 'show', 'shows', 'especial', 'noche', 'noches', 'invitado', 'invitados',
  'invitada', 'invitadas', 'sorpresa', 'varios', 'artistas', 'podcast', 'vivo', 'club', 'teatro', 'bar', 'restobar', 'entradas',
  'funcion', 'humor', 'risas', 'festival', 'gira', 'tour', 'temporada', 'navidad', 'fiesta', 'fin', 'ano', 'estreno', 'evento',
  'impro', 'improvisacion', 'micro', 'abierto', 'lineup', 'elenco', 'comediantes', 'comediante', 'humoristas', 'hrs', 'hr',
  'santiago', 'region', 'metropolitana', 'chile', 'casa', 'sala', 'centro', 'cultural', 'happy', 'people', 'arena',
  'unipersonal', 'monologo', 'espectaculo',
]);
// Palabras funcionales: un nombre propio no está hecho de ellas.
const FUNCTION_WORDS = new Set([
  'no', 'pero', 'aqui', 'aca', 'estamos', 'que', 'es', 'un', 'una', 'unos', 'unas', 'los', 'las', 'para', 'por', 'mi', 'mis',
  'tu', 'tus', 'nos', 'se', 'si', 'era', 'ser', 'esta', 'este', 'esto', 'como', 'cuando', 'donde', 'todo', 'todos', 'nada',
  'mas', 'muy', 'ya', 'hay', 'al', 'lo', 'le', 'me', 'te', 'en', 'con', 'sin', 'sobre', 'hasta', 'desde',
]);
// Partículas admitidas dentro de un nombre («Gaby del Río», «Juan de la Cruz»).
const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'van', 'von', 'da', 'di']);
// Artículos admitidos al inicio de un apodo («La Kari», «El Jota»).
const LEADING_ARTICLES = new Set(['el', 'la', 'los', 'las']);

function titleCase(text) {
  return text.toLocaleLowerCase('es-CL').replace(/(^|[\s'’.-])(\p{L})/gu, (_, sep, letter) => sep + letter.toLocaleUpperCase('es-CL'));
}

/** Limpia un nombre publicado por la fuente; devuelve null si no es plausible. */
export function cleanPerformerName(raw, { venueTerms = [], communeTerms = [] } = {}) {
  if (typeof raw !== 'string') return null;
  let text = raw.normalize('NFC').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, ' ').replace(/[«»"“”]/g, ' ')
    .replace(/\s+/g, ' ').trim().replace(/^[\s,;:.\-–—·|/]+|[\s,;:\-–—·|/]+$/g, '').trim();
  // «El unipersonal de X» publicado como intérprete: el intérprete es X.
  text = text.replace(/^(?:(?:el|la)\s+)?(?:unipersonal|mon[oó]logo|espect[aá]culo|show)\s+(?:de|con)\s+/iu, '').trim();
  if (!text || text.length > 60) return null;
  if (/\d|@|https?:|www\./i.test(text)) return null;
  if (!/^[\p{L}\s.'’-]+$/u.test(text)) return null;
  const words = normalizeText(text).split(' ').filter(Boolean);
  if (!words.length || words.length > 5) return null;
  if (words.some(w => GENERIC.has(w))) return null;
  const meaningful = words.filter(w => !PARTICLES.has(w));
  if (!meaningful.length || meaningful.some(w => FUNCTION_WORDS.has(w))) return null;
  if ((PARTICLES.has(words[0]) && !(LEADING_ARTICLES.has(words[0]) && words.length > 1)) || PARTICLES.has(words[words.length - 1])) return null;
  if (meaningful.join('').length < 3) return null;
  const key = normalizeText(text);
  if ([...venueTerms, ...communeTerms].some(term => { const t = normalizeText(term); return t && (key === t || ` ${key} `.includes(` ${t} `)); })) return null;
  if (text === text.toUpperCase() && /\p{Lu}/u.test(text)) text = titleCase(text);
  return text;
}

/** Nombres de un campo estructurado (JSON-LD `performer`, lista `artists`). */
export function structuredPerformerNames(value) {
  const names = [];
  const visit = node => {
    if (names.length >= MAX_PERFORMERS * 2 || node == null) return;
    if (typeof node === 'string') { names.push(node); return; }
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (typeof node === 'object') {
      const type = [].concat(node['@type'] ?? []).map(String);
      // Una organización suele ser la productora, no quien actúa.
      if (type.length && !type.some(t => ['Person', 'PerformingGroup', 'MusicGroup', 'TheaterGroup', 'DanceGroup'].includes(t))) return;
      if (typeof node.name === 'string') names.push(node.name);
    }
  };
  visit(value);
  return [...new Set(names.map(n => n.replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean))].slice(0, MAX_PERFORMERS);
}

/** Divide una lista de intérpretes («A + B», «A y B», «A, B y C»). */
export function splitPerformerList(text) {
  return String(text ?? '')
    .split(/\s*(?:\+|&|,|\s+y\s+|\s+e\s+|\s+junto\s+a\s+)\s*/i)
    .map(part => part.trim())
    .filter(part => part && !/^(?:m[aá]s\s+)?invitad[oa]s?(?:\s+sorpresa)?$|^y\s+m[aá]s$|^m[aá]s$/i.test(part));
}

/**
 * Nombres limpios de un campo estructurado. Una entrada que publica varias
 * personas («Rodrigo González y Mauricio Flores») se separa solo si todas las
 * partes son nombres plausibles; si no, se evalúa la entrada completa.
 */
export function cleanStructuredPerformers(value, context = {}) {
  const out = [];
  for (const raw of structuredPerformerNames(value)) {
    const parts = splitPerformerList(raw);
    const cleaned = parts.map(part => cleanPerformerName(part, context));
    if (parts.length > 1 && cleaned.every(Boolean)) out.push(...cleaned);
    else { const whole = cleanPerformerName(raw, context); if (whole) out.push(whole); }
  }
  return dedupe(out).slice(0, MAX_PERFORMERS);
}

/** Elimina repeticiones que solo difieren en tildes o mayúsculas. */
function dedupe(names) {
  const seen = new Map();
  for (const name of names) { const key = normalizeText(name); if (key && !seen.has(key)) seen.set(key, name); }
  return [...seen.values()];
}

const stripQuoted = text => String(text).replace(/[«"“][^»"”]{1,80}[»"”]/g, ' ').replace(/\s+/g, ' ').trim();
const quoted = text => (String(text).match(/[«"“]([^»"”]{1,80})[»"”]/) ?? [])[1]?.trim() ?? null;

/**
 * Lee intérpretes del título con reglas explícitas. Devuelve {names, rule, show}
 * o null. Los nombres son inferidos: ninguna regla confirma por sí sola.
 */
export function titlePerformers(title, context = {}) {
  let text = String(title ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  text = text.replace(/\s*\|\s*[^|]*$/, '').replace(/^entradas\s+/i, '');
  const show = quoted(text);
  const venueWord = '(?:el\\s+|la\\s+)?(?:club|teatro|casa|bar|restobar|sala|centro|arena|palermo|happy|comedy|teatro\\s+bar)';
  const known = [...(context.venueTerms ?? [])].map(t => normalizeText(t)).filter(Boolean);
  const startsWithVenue = rest => { const r = normalizeText(rest); return new RegExp(`^${venueWord}\\b`, 'i').test(rest) || known.some(k => r.startsWith(k)); };
  const attempts = [];

  // «Nombre / Recinto / Comuna / fecha / hora» (Ticketplus).
  if (/\s\/\s/.test(text)) attempts.push({ rule: 'slash_first_segment', raw: text.split(/\s\/\s/)[0] });
  // «Espectáculo - A y B en Recinto - fecha» (Instaticket y similares).
  const segments = text.split(/\s+[-–—]\s+/);
  for (const segment of segments) {
    const m = segment.match(/^(.*?)\s+en\s+(.+)$/i);
    if (m && startsWithVenue(m[2])) { attempts.push({ rule: 'names_en_venue', raw: m[1], show: segments.length > 1 && segment !== segments[0] ? segments[0] : null }); break; }
  }
  // «[«Espectáculo»] NOMBRE 8 DE DICIEMBRE 20:00 HRS. RECINTO» (Comedy Pass, Ticketéalo).
  const dateHead = stripQuoted(text).match(new RegExp(`^(.*?)\\s+\\d{1,2}\\s+(?:de\\s+)?(?:${MONTHS})\\b`, 'i'));
  if (dateHead) attempts.push({ rule: 'names_before_date', raw: dateHead[1].replace(new RegExp(`\\s+en\\s+${venueWord}.*$`, 'i'), '') });

  for (const attempt of attempts) {
    let raw = stripQuoted(attempt.raw);
    let rule = attempt.rule;
    let attemptShow = attempt.show ?? show;
    // «Espectáculo con A y B»: los intérpretes van después de «con».
    const withCon = raw.match(/^(.+?)\s+con\s+(.+)$/i);
    if (withCon) { raw = withCon[2]; rule = `${rule}_after_con`; attemptShow = attemptShow ?? withCon[1].trim(); }
    const parts = splitPerformerList(raw);
    const cleaned = parts.map(n => cleanPerformerName(n, context));
    // Todo o nada: si una parte no es un nombre plausible, la regla no aplica.
    if (!parts.length || cleaned.some(n => !n)) continue;
    const names = dedupe(cleaned);
    if (names.length <= MAX_PERFORMERS) return { names, rule, show: attemptShow };
  }
  return null;
}

function catalogueMatches(title, catalogue) {
  const key = ` ${normalizeText(title)} `;
  return catalogue.filter(artist => [artist.name, ...(artist.aliases ?? [])].some(alias => { const a = normalizeText(alias); return a && key.includes(` ${a} `); }))
    .map(artist => artist.name);
}

/**
 * Registro de intérpretes confirmados en una ejecución: nombre normalizado →
 * {name, source}. Solo con campos estructurados de la propia fuente.
 */
export function confirmedPerformerRegistry(events, context = {}) {
  const registry = new Map();
  for (const event of events ?? []) {
    for (const name of cleanStructuredPerformers(event?.sourceEvidence?.artists ?? event?.evidence?.artists, context)) {
      if (!registry.has(normalizeText(name))) registry.set(normalizeText(name), { name, source: event.source });
    }
  }
  return registry;
}

/**
 * @returns {{status: 'confirmed'|'inferred'|'unknown', names: string[], provenance: string|null, show: string|null}}
 */
export function identifyPerformers(event, { catalogue = [], registry = new Map(), venueTerms = [], communeTerms = [] } = {}) {
  const context = { venueTerms: [...venueTerms, event?.venue].filter(Boolean), communeTerms };
  const structured = cleanStructuredPerformers(event?.sourceEvidence?.artists ?? event?.evidence?.artists, context);
  const fromTitle = titlePerformers(event?.name, context);
  const show = fromTitle?.show ?? null;
  if (structured.length) return { status: 'confirmed', names: structured, provenance: 'source_structured_artists', show };
  const catalogued = catalogueMatches(event?.name, catalogue);
  if (catalogued.length) return { status: 'confirmed', names: catalogued, provenance: 'catalogue_alias', show };
  // Nombre de dos o más palabras confirmado por datos estructurados de otra
  // ficha de la ejecución y mencionado en el título (misma fuerza que un alias
  // del catálogo). Los nombres de una sola palabra exigen coincidencia exacta.
  const titleKey = ` ${normalizeText(event?.name)} `;
  const mentioned = [...registry.entries()].filter(([key]) => key.includes(' ') && titleKey.includes(` ${key} `)).map(([, value]) => value);
  // Si el título nombra además a otros intérpretes sin corroborar, el elenco
  // confirmado sería incompleto: se deja como inferido con la lista completa.
  const mentionedKeys = new Set(mentioned.map(x => normalizeText(x.name)));
  // Un nombre del título que contiene a un intérprete corroborado («Angelo Soul
  // Docente Indecente») es ese intérprete más el título del espectáculo.
  const containsMentioned = key => [...mentionedKeys].some(m => ` ${key} `.includes(` ${m} `));
  const othersInTitle = fromTitle ? fromTitle.names.map(normalizeText).filter(key => !registry.has(key) && !containsMentioned(key)) : [];
  if (mentioned.length && mentioned.length <= MAX_PERFORMERS && !othersInTitle.length) {
    const sources = [...new Set(mentioned.map(x => x.source))].sort().join(', ');
    return { status: 'confirmed', names: dedupe(mentioned.map(x => x.name)), provenance: `title_mentions_structured_performer:${sources}`, show };
  }
  if (fromTitle) {
    const corroborated = fromTitle.names.map(n => registry.get(normalizeText(n)));
    if (corroborated.every(Boolean)) {
      const sources = [...new Set(corroborated.map(x => x.source))].sort().join(', ');
      return { status: 'confirmed', names: corroborated.map(x => x.name), provenance: `title_${fromTitle.rule}_corroborated:${sources}`, show };
    }
    return { status: 'inferred', names: fromTitle.names, provenance: `title_${fromTitle.rule}`, show };
  }
  return { status: 'unknown', names: [], provenance: null, show };
}
