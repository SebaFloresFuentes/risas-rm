// D6: Atrápalo Chile. Las fichas y categorías están tras un desafío anti-bots
// («Client Challenge») que no se elude; solo la portada pública de entradas
// fue accesible en la exploración (2026-12-06). De ella se extraen PISTAS de
// cobertura (ID de ficha, URL y texto del enlace), nunca candidatas: sin la
// ficha no hay fecha, hora, recinto, precio ni disponibilidad verificables.
// Atrápalo no tiene competencias en evidence-assessment.mjs: no es fuente
// oficial ni autorizada para publicación automática.
import { load } from 'cheerio';

const HOST = 'www.atrapalo.cl';
const COMEDY = /(stand-?up|comedia|humor|impro|happy-people|palermo|risas?)/i;

export function atrapaloLeads(html, baseUrl = `https://${HOST}/entradas/`) {
  const $ = load(String(html ?? ''));
  const leads = new Map();
  $('a[href]').each((_, el) => {
    let url;
    try { url = new URL($(el).attr('href'), baseUrl); } catch { return; }
    if (url.protocol !== 'https:' || url.hostname !== HOST) return;
    const match = url.pathname.match(/^\/entradas\/([a-z0-9-]+)_e(\d{1,12})\/?$/);
    if (!match) return;
    const id = match[2];
    if (leads.has(id)) return;
    leads.set(id, {
      source: 'Atrápalo',
      sourceEventId: id,
      url: `https://${HOST}/entradas/${match[1]}_e${id}/`,
      linkText: $(el).text().replace(/\s+/g, ' ').trim() || null,
      slug: match[1],
      comedyHint: COMEDY.test(match[1]),
      kind: 'coverage_lead',
    });
  });
  return [...leads.values()];
}
