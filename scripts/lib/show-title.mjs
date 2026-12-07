// D2 (etapa D): título del espectáculo desde datos de la fuente, con
// procedencia. Solo reglas explícitas; si ninguna es segura, null (el
// normalizador mantiene su nombre provisional, que cuenta como vacío). No
// toca eventos publicados: solo alimenta candidatas nuevas.

import { normalizeText } from './event-normalization.mjs';

const MONTHS = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre';
// Texto que, solo, no es el nombre de un espectáculo.
const NOT_A_TITLE = new Set(['stand up', 'standup', 'stand up comedy', 'comedia', 'show', 'show de comedia', 'segunda funcion',
  'primera funcion', 'funcion', 'en vivo', 'entradas', 'sin censura', 'especial']);

// Siglas que se conservan en mayúsculas al convertir un título en versalitas
// («TALLAS XL» → «Tallas XL», «PARTE II»): tallas y números romanos de 2+ letras.
const KEEP_UPPER = /^(?:X{0,2}[SL]|XXL|(?=[IVX]{2,}$)X{0,3}(?:IX|IV|V?I{0,3}))$/;

function titleCase(text) {
  return text.split(/(\s+)/).map((word) => (KEEP_UPPER.test(word) ? word
    : word.toLocaleLowerCase('es-CL').replace(/(^|['’.-])(\p{L})/gu, (_, sep, letter) => sep + letter.toLocaleUpperCase('es-CL'))))
    .join('');
}

/**
 * Tipo de título según su procedencia. «official»: la fuente lo nombra
 * explícitamente (campo propio, comillas, segmento «Entradas <título> – …»).
 * «descriptive»: denominación derivada del título de la fuente; solo existe con
 * intérpretes confirmados y es conservadora: no afirma que sea el nombre oficial
 * de una gira o espectáculo, por lo que requiere confirmación editorial para
 * presentarse como tal.
 */
export const SHOW_TITLE_KIND = Object.freeze({
  source_show_field: 'official',
  title_quoted: 'official',
  title_segment_rule: 'official',
  title_after_confirmed_performer: 'descriptive',
  title_before_con: 'descriptive',
  title_without_performer_names: 'descriptive',
});

/** Limpia un posible título; null si no es plausible. */
export function cleanShowTitle(raw, { venueTerms = [], communeTerms = [] } = {}) {
  if (typeof raw !== 'string') return null;
  let text = raw.normalize('NFC').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}*]/gu, ' ').replace(/[«»"“”]/g, ' ')
    .replace(/\s+/g, ' ').trim().replace(/^[\s,;:.\-–—·|/]+|[\s,;:\-–—·|/!¡]+$/g, '').trim();
  const key = normalizeText(text);
  if (!key || key.length < 3 || text.length > 80) return null;
  if (NOT_A_TITLE.has(key)) return null;
  if (/https?:|www\.|@/i.test(text)) return null;
  if ([...venueTerms, ...communeTerms].some(term => normalizeText(term) === key)) return null;
  if (text === text.toUpperCase() && /\p{Lu}/u.test(text)) text = titleCase(text);
  return text;
}

/** Quita del título fecha, hora, recinto («en …», «. COMEDY RESTOBAR – SANTIAGO») y marcas finales. */
export function stripTitleContext(title, { venueTerms = [] } = {}) {
  let text = String(title ?? '').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, ' ');
  text = text.replace(new RegExp(`\\s*\\b\\d{1,2}\\s+(?:de\\s+)?(?:${MONTHS})\\b.*$`, 'iu'), '');
  text = text.replace(/\s*\b\d{1,2}[:.]\d{2}\s*(?:hrs?\.?|horas)?.*$/iu, '');
  const venues = venueTerms.map(v => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean);
  const venueAlt = ['el club', ...venues].join('|');
  text = text.replace(new RegExp(`\\s+en\\s+(?:${venueAlt})\\b.*$`, 'iu'), '');
  return text.replace(/\s+/g, ' ').trim();
}

const tokens = text => normalizeText(text).split(' ').filter(w => w.length >= 4);

/**
 * @param {{ name?: string, show?: string }} event
 * @param {{ status: string, names: string[], show: string|null }} identification resultado de identifyPerformers
 * @returns {{ show: string|null, provenance: string|null, kind: 'official'|'descriptive'|null }}
 */
export function identifyShow(event, identification, context = {}) {
  const match = matchShow(event, identification, context);
  const kind = match.show && match.provenance ? SHOW_TITLE_KIND[match.provenance] ?? null : null;
  // Una denominación descriptiva nunca existe sin intérpretes confirmados.
  if (kind === 'descriptive' && identification?.status !== 'confirmed') return { show: null, provenance: null, kind: null };
  return { ...match, kind };
}

/** Regla aplicada, sin tipo (ver identifyShow). */
function matchShow(event, identification, context = {}) {
  context = { ...context, venueTerms: [...(context.venueTerms ?? []), event?.venue].filter(Boolean) };
  const fromSource = cleanShowTitle(event?.show, context);
  if (fromSource) return { show: fromSource, provenance: 'source_show_field' };
  // Texto entre comillas: afirmación explícita del título.
  const quotedTitle = cleanShowTitle((String(event?.name ?? '').match(/[«"“]([^»"”]{1,80})[»"”]/) ?? [])[1], context);
  if (quotedTitle) return { show: quotedTitle, provenance: 'title_quoted' };
  // Segmento derivado que ya leyó D1 («Entradas <show> - …», texto antes de «con»).
  const fromTitleRule = cleanShowTitle(identification?.show, context);
  if (fromTitleRule) return { show: fromTitleRule, provenance: 'title_segment_rule' };
  const confirmed = identification?.status === 'confirmed' ? identification.names ?? [] : [];
  if (!confirmed.length) return { show: null, provenance: null };

  const core = stripTitleContext(event?.name, context);
  const coreKey = normalizeText(core);
  // «Intérprete + nombre del espectáculo»: lo que sigue a un nombre confirmado.
  for (const name of confirmed) {
    const nameKey = normalizeText(name);
    if (nameKey && coreKey.startsWith(`${nameKey} `)) {
      const words = core.split(/\s+/);
      const rest = words.slice(nameKey.split(' ').length).join(' ');
      // «en <lugar>», «y <otro intérprete>» o «+ invitados» no son un título.
      if (/^(?:(?:en|y|e|con|junto)(?:\s|$)|[+&,\/–-])/iu.test(rest)) return { show: null, provenance: null };
      // El resto no puede repetir a un intérprete («PEDRO RUMINOT PEDRO RUMINOT»).
      if (confirmed.some(n => ` ${normalizeText(rest)} `.includes(` ${normalizeText(n)} `))) return { show: null, provenance: null };
      const show = cleanShowTitle(rest, context);
      if (show) return { show, provenance: 'title_after_confirmed_performer' };
      return { show: null, provenance: null };
    }
  }
  // «Espectáculo con A y B»: lo que precede a «con» si siguen los confirmados.
  const con = core.match(/^(.+?)\s+con\s+(.+)$/iu);
  if (con && confirmed.some(n => normalizeText(con[2]).includes(normalizeText(n)))) {
    const show = cleanShowTitle(con[1], context);
    if (show) return { show, provenance: 'title_before_con' };
  }
  // Título sin ninguna palabra de los intérpretes confirmados por la fuente
  // («Docente Indecente» de Angelo Soul): el título es el espectáculo.
  const performerTokens = new Set(confirmed.flatMap(tokens));
  // Solo con intérpretes estructurados: un alias del catálogo puede ser un personaje.
  if (identification.provenance === 'source_structured_artists' && coreKey && !tokens(core).some(t => performerTokens.has(t))) {
    const show = cleanShowTitle(core, context);
    if (show) return { show, provenance: 'title_without_performer_names' };
  }
  return { show: null, provenance: null };
}
