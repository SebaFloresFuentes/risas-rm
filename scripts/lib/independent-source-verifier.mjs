import { parseClubShows } from './club-san-miguel.mjs';
import { parsePalermoPage, normalizePalermoEvent } from './palermo.mjs';
import { normalizeEventUrl, normalizeText, normalizeTime, chileDateTime } from './event-normalization.mjs';
import * as cheerio from 'cheerio';
import { allowedSourceUrl, fetchOfficialSource, fetchStagingSyntheticSource } from './independent-source-fetch.mjs';
import { comedyPassApiUrl, parseComedyPassApi, evaluateComedyPassApi, COMEDYPASS_API_MAX_BYTES } from './comedypass-store-api.mjs';
import { C2_FIXTURE, c2SyntheticMode, isExactC2PersistedObservation } from './c2-synthetic.mjs';
import { resolveVenue } from './evidence-assessment.mjs';
import { hypothesizeDate } from './date-hypothesis.mjs';
import { jsonLdProductId, wooCommercePrimaryProductId } from './source-product-id.mjs';
import { parseTicketealoCalendar, parseTicketealoDetail } from './ticketealo.mjs';
import { communesMentioned } from './venue-catalogue.mjs';
import { readFileSync } from 'node:fs';

const geography=JSON.parse(readFileSync(new URL('../../data/rm-communes.json',import.meta.url),'utf8'));
const communes=Object.values(geography.provinces).flat();
export const TICKETEALO_CALENDAR='https://ticketealo.cl/calendario';
const spanishMonths=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];

// A public product can remain online after its performance. Extract the
// partial date only from the primary product title, but never turn that fact
// or a generic buy button into evidence that the performance is upcoming.
export function inspectComedyPassPartialDate(observation, html) {
  const $=cheerio.load(html);
  const title=$('h1.product_title').first().text().trim() || $('h1').first().text().trim();
  const canonical=normalizeEventUrl($('link[rel="canonical"]').first().attr('href'));
  if (!canonical || canonical!==normalizeEventUrl(observation.source_url) || !title || normalizeText(title)!==normalizeText(observation.evidence?.fields?.title?.value)) return {result:'unavailable',attributes:{},conflicts:['primary_performance_not_unique']};
  const dates=[...title.toLowerCase().matchAll(/\b(\d{1,2})\s+(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?:\s+(?:de\s+)?(20\d{2}))?\b/g)];
  const times=[...title.toLowerCase().matchAll(/\b([01]?\d|2[0-3])[:.]?([0-5]\d)\s*(?:hrs?\.?|horas?)\b/g)];
  if (dates.length!==1 || times.length!==1) return {result:'unavailable',attributes:{},conflicts:['partial_date_or_time_ambiguous']};
  const day=Number(dates[0][1]),month=spanishMonths.indexOf(dates[0][2])+1,year=dates[0][3]?Number(dates[0][3]):null,time=`${times[0][1].padStart(2,'0')}:${times[0][2]}`;
  const valid=new Date(Date.UTC(2000,month-1,day));
  if(valid.getUTCMonth()!==month-1 || valid.getUTCDate()!==day) return {result:'unavailable',attributes:{},conflicts:['partial_date_invalid']};
  const attributes={title,event_time:time,evidence_excerpt:`Fecha original: ${day}/${month}; ${year===null?'año no indicado':`año ${year}`}; sin evidencia de vigencia`};
  const date=String(observation.normalized_date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !normalizeTime(observation.normalized_time)) return {result:'unavailable',attributes,conflicts:['observation_date_or_time_missing']};
  if (Number(date.slice(5,7))!==month || Number(date.slice(8,10))!==day || (year!==null && Number(date.slice(0,4))!==year) || normalizeTime(observation.normalized_time)!==time) return {result:'mismatch',attributes,conflicts:['date_or_time_conflict']};
  return {result:'unavailable',attributes,conflicts:['upcoming_performance_not_independently_established']};
}

// Comedy Pass without an explicit year (owner decision, 2026-12-07): the
// verifier confirms existence and identity of the ANNOUNCED performance with
// its own requests; the year comes from the permanent next-occurrence rule and
// is never attested as explicit. Required, all read independently:
//   - product page: canonical = observation URL, unique primary title equal to
//     the observation, exactly one day/month and one time;
//   - description: every date/time/year it states agrees with the title;
//   - comedy context in title or description; venue confirmed by the title;
//   - geography: verified venue catalogue or one explicit RM commune in the
//     address (Santiago alone is the city), with no contradiction;
//   - official active city listing (/santiago/) lists this exact product with
//     the same title (a generic buy button, related products or the shop
//     archive are not evidence);
//   - not a historical page: when the product publication date is known, the
//     next occurrence from that date must be the same performance.
// Not required: explicit year, second ticketer, weekday, 180-day horizon,
// price or availability. Any gap stays `unavailable` with a specific reason.
export const COMEDYPASS_CITY_LISTING='https://comedypass.online/santiago/';
const COMEDY_CONTEXT=/stand.?up|comedia|comedy|humor|humorista|comediante/i;
export function verifyComedyPassListedPerformance(observation, productHtml, listingHtml, now=new Date(), api=undefined) {
  const partial=inspectComedyPassPartialDate(observation, productHtml);
  if (partial.result!=='unavailable' || JSON.stringify(partial.conflicts)!=='["upcoming_performance_not_independently_established"]') return partial;
  const $=cheerio.load(productHtml);
  const title=$('h1.product_title').first().text().trim() || $('h1').first().text().trim();
  const canonical=normalizeEventUrl($('link[rel="canonical"]').first().attr('href'));
  const lower=title.toLowerCase();
  const [,dayText,monthName]=lower.match(/\b(\d{1,2})\s+(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/);
  const day=Number(dayText), month=spanishMonths.indexOf(monthName)+1, time=partial.attributes.event_time;
  const fail=(conflicts,result='unavailable')=>({result,attributes:partial.attributes,conflicts});
  const description=$('.woocommerce-product-details__short-description').first().text().replace(/\s+/g,' ').trim();
  // Description must not contradict the title (date, time or explicit year).
  const descDates=[...description.toLowerCase().matchAll(/\b(\d{1,2})\s+(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?:\s+(?:de\s+)?(20\d{2}))?\b/g)];
  if (descDates.some(m=>Number(m[1])!==day || spanishMonths.indexOf(m[2])+1!==month)) return fail(['description_date_conflict'],'mismatch');
  const descTimes=[...description.toLowerCase().matchAll(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\s*(?:hrs?\.?|horas?)\b/g)].map(m=>`${m[1].padStart(2,'0')}:${m[2]}`);
  if (descTimes.some(t=>t!==time)) return fail(['description_time_conflict'],'mismatch');
  const next=hypothesizeDate({day,month,currentListing:true},now);
  if (next.status!=='inferred' || next.date!==String(observation.normalized_date ?? '')) return fail(['date_conflict'],'mismatch');
  if (descDates.some(m=>m[3] && Number(m[3])!==Number(next.date.slice(0,4)))) return fail(['description_year_conflict'],'mismatch');
  if (!COMEDY_CONTEXT.test(`${title} ${description}`)) return fail(['category_unconfirmed']);
  // Venue: the observed venue must appear in the title after the time.
  const afterTime=title.replace(/^.*?\b(?:[01]?\d|2[0-3])[:.]?[0-5]\d\s*(?:hrs?\.?|horas?)?\s*/i,'');
  const [titleVenue,...localityParts]=afterTime.split(/\s+[-–]\s+/);
  const observedVenue=observation.evidence?.fields?.venue?.value;
  const venueKey=normalizeText(observedVenue || titleVenue);
  if (!venueKey || !normalizeText(afterTime).includes(venueKey)) return fail(['venue_conflict'],'mismatch');
  const venue=observedVenue || titleVenue.trim();
  // Geography: explicit RM communes in the title locality and the address.
  const address=(description.match(/ubicad[oa]\s+en\s+([^.]*)/i)?.[1] ?? '');
  const tokens=[...localityParts, ...address.split(/[,;]/)].map(normalizeText).filter(Boolean);
  const found=[...new Set(communes.filter(c=>tokens.includes(normalizeText(c))))];
  const explicit=found.filter(c=>c!=='Santiago');
  if (explicit.length>1) return fail(['geography_conflict'],'mismatch');
  const catalogue=resolveVenue(venue, explicit[0] ?? null);
  if (catalogue.conflicts.length) return fail(['geography_conflict'],'mismatch');
  const commune=catalogue.inherited?.commune ?? explicit[0] ?? null;
  if (!commune) return fail(['geography_unconfirmed']);
  // Vigencia: the active city listing (as before) OR, when a Store API read is
  // supplied, the same-provider API. The API can resolve a technical gap but
  // never overrides an explicit identity/content/sale contradiction, and an
  // absence from a paginated listing is not a contradiction.
  let listingState='unavailable';
  if (typeof listingHtml==='string') {
    const $l=cheerio.load(listingHtml);
    const entries=$l('a.woocommerce-loop-product__link').toArray().map(a=>({href:normalizeEventUrl($l(a).attr('href')),title:$l(a).text().trim()}));
    if (normalizeText($l('h1').first().text())==='santiago' && entries.length) {
      const listed=entries.filter(x=>x.href===canonical);
      listingState=(listed.length===1 && normalizeText(listed[0].title)===normalizeText(title)) ? 'listed' : 'not_listed';
    }
  }
  const listingConflict=listingState==='not_listed'?'not_in_active_city_listing':'active_listing_unavailable';
  let vigency='city_listing';
  if (api===undefined) {
    if (listingState!=='listed') return fail([listingConflict]);
  } else {
    const apiState=evaluateComedyPassApi(observation, productHtml, api);
    if (apiState.status==='contradiction') return fail(apiState.conflicts,'mismatch');
    if (apiState.status==='closed' || apiState.status==='ambiguous') return fail(apiState.conflicts);
    if (listingState==='listed') vigency='city_listing';
    else if (apiState.status==='open') vigency='store_api';
    else return fail([listingConflict,...apiState.conflicts]);
  }
  // Historical page guard: a product published before the previous occurrence
  // of this day/month cannot be this performance.
  let published=null;
  $('script[type="application/ld+json"]').each((_,el)=>{try{const d=JSON.parse($(el).text());for(const g of (Array.isArray(d['@graph'])?d['@graph']:[d])) if(g?.['@type']==='WebPage' && normalizeEventUrl(g.url ?? g['@id'])===canonical && typeof g.datePublished==='string') published=g.datePublished;}catch{/* invalid structured data is not evidence */}});
  if (published) {
    const at=new Date(published);
    if (Number.isNaN(at.getTime()) || at>now) return fail(['product_publication_date_invalid']);
    if (hypothesizeDate({day,month,currentListing:true},at).date!==next.date) return fail(['historical_product_page']);
  }
  const productId=$('body').attr('class')?.match(/\bpostid-(\d+)\b/)?.[1] ?? null;
  // D5: un ID de producto en la observación debe reconfirmarse en la ficha
  // descargada ahora (producto principal, simple y único).
  if(observation.source_record_id && wooCommercePrimaryProductId(productHtml)!==observation.source_record_id)return {result:'unavailable',attributes:{},conflicts:['source_identifier_not_confirmed']};
  return {result:'verified',attributes:{title,event_date:next.date,event_time:time,venue,category:'comedia',commune,region:'rm',source_record_id:observation.source_record_id ?? productId,
    evidence_excerpt:`${vigency==='store_api'?`active_upcoming_store_api: producto ${observation.source_record_id} publicado y con venta abierta en la API pública del mismo proveedor (same_provider; no es segunda fuente ni prueba de ubicación o disponibilidad)`:`active_upcoming_calendar: ficha en ${COMEDYPASS_CITY_LISTING}`}; día/mes ${day}/${month} sin año; año por próxima ocurrencia${published?`; publicada ${published.slice(0,10)}`:''}${catalogue.inherited?'; geografía: catálogo de recintos':'; geografía: comuna explícita en la dirección'}`},
    ticketUrl:canonical,conflicts:[],vigencyMethod:vigency,independence:vigency==='store_api'?'same_provider':undefined};
}

// The verifier reads independently; no observed candidate text is used as
// source evidence. Missing geography or identity never becomes confirmation.
export function compareClubListing(observation, payload) {
  if (!Array.isArray(payload) || !observation.source_record_id) return { result:'unavailable',attributes:{},conflicts:['missing_source_identity_or_listing'] };
  const raw=payload.filter(x=>x?.activo===true && String(x._id ?? '')===observation.source_record_id);
  if (raw.length!==1) return { result:'unavailable',attributes:{},conflicts:['source_record_not_unique'] };
  const event=parseClubShows(raw)[0];
  const attrs={title:event.name,event_date:event.date,event_time:event.time,venue:event.venue,category:event.category,source_record_id:event.sourceId};
  if (!event.date || !event.time || !event.name || !event.category || !event.venue) return {result:'unavailable',attributes:attrs,conflicts:['required_source_fields_missing']};
  const conflicts=[];
  if (event.date!==observation.normalized_date) conflicts.push('date_conflict');
  if (event.time!==normalizeTime(observation.normalized_time) || event.issues.includes('time_conflict') || event.issues.includes('ticket_url_time_conflict')) conflicts.push('time_conflict');
  if (normalizeText(event.name)!==normalizeText(observation.evidence?.fields?.title?.value)) conflicts.push('title_conflict');
  if (observation.evidence?.fields?.venue?.value && normalizeText(event.venue)!==normalizeText(observation.evidence.fields.venue.value)) conflicts.push('venue_conflict');
  if (!/stand.?up|comedia|humor/i.test(String(event.category ?? ''))) conflicts.push('category_unconfirmed');
  if (conflicts.length) return { result:'mismatch',attributes:attrs,conflicts };
  // Geography is either explicit in the response or inherited from the
  // separately verified venue catalogue; provenance remains distinguishable.
  const commune=String(raw[0].comuna ?? '').trim(), region=String(raw[0].region ?? '').trim();
  const venue=resolveVenue(event.venue,commune || null);
  if (venue.conflicts.length || (region && !/metropolitana/i.test(region))) return {result:'mismatch',attributes:attrs,conflicts:['geography_conflict']};
  if (!venue.inherited) return {result:'unavailable',attributes:attrs,conflicts:['geography_unconfirmed']};
  return { result:'verified',attributes:{...attrs,commune:venue.inherited.commune,region:venue.inherited.region,evidence_excerpt:commune && region ? 'Geografía: fuente y catálogo de recintos verificado' : 'Geografía: catálogo de recintos verificado'},ticketUrl:event.url,yearEvidence:'explicit_year_from_source',conflicts:[] };
}

export function compareStructuredDetail(observation,html) {
  const $=cheerio.load(html), candidates=[];
  const visit=value=>{if(!value || typeof value!=='object') return; if(Array.isArray(value)){value.forEach(visit);return;} const types=Array.isArray(value['@type'])?value['@type']:[value['@type']];if(types.some(t=>typeof t==='string' && /event$/i.test(t))) candidates.push(value);for(const k of ['@graph','mainEntity','itemListElement','item']) if(value[k])visit(value[k]);};
  $('script[type="application/ld+json"]').each((_,el)=>{try{visit(JSON.parse($(el).text()));}catch{/* invalid structured data is not evidence */}});
  const canonical=normalizeEventUrl($('link[rel="canonical"]').first().attr('href'));
  const sameSource=normalizeEventUrl(observation.source_url);
  const exact=candidates.filter(x=>{
    const href=normalizeEventUrl(x.url ?? x['@id']);
    return (href ? href===sameSource : canonical===sameSource) && normalizeText(x.name)===normalizeText(observation.evidence?.fields?.title?.value);
  });
  if(exact.length!==1)return {result:'unavailable',attributes:{},conflicts:['primary_performance_not_unique']};
  const x=exact[0], rawStart=typeof x.startDate==='string'?x.startDate:'', dateTime=chileDateTime(rawStart) ?? (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(rawStart)?{date:rawStart.slice(0,10),time:rawStart.slice(11,16)}:null);
  const venue=typeof x.location==='object'?x.location?.name:null, address=typeof x.location?.address==='object'?x.location.address:null;
  const category=/comedy|comedia|stand.?up|humorista|comediante/i.test(`${x['@type'] ?? ''} ${x.description ?? ''}`)?'comedia':null;
  // D5 (Comedy Pass, Ticketplus): el ID de producto se recalcula de forma
  // independiente sobre la ficha descargada ahora; nunca se copia de la
  // observación. Otras fuentes siguen usando el `identifier` del evento.
  const productSource=['Comedy Pass','Ticketplus'].includes(observation.source);
  const id=productSource
    ? (observation.source==='Comedy Pass' ? wooCommercePrimaryProductId(html) : jsonLdProductId(html,observation.source_url,{eventCount:candidates.length}))
    : (typeof x.identifier==='string'?x.identifier:null);
  if(observation.source_record_id && id!==observation.source_record_id)return {result:'unavailable',attributes:{},conflicts:['source_identifier_not_confirmed']};
  if(!dateTime || !venue || !category)return {result:'unavailable',attributes:{},conflicts:['specific_fields_not_confirmed']};
  const attrs={title:x.name,event_date:dateTime.date,event_time:dateTime.time,venue,category,source_record_id:id};
  const conflicts=[];
  if(dateTime.date!==observation.normalized_date)conflicts.push('date_conflict');
  if(normalizeTime(dateTime.time)!==normalizeTime(observation.normalized_time))conflicts.push('time_conflict');
  if(observation.evidence?.fields?.venue?.value && normalizeText(venue)!==normalizeText(observation.evidence.fields.venue.value))conflicts.push('venue_conflict');
  const inherited=resolveVenue(venue,address?.addressLocality ?? null);
  if(inherited.conflicts.length)conflicts.push('geography_conflict');
  if(conflicts.length)return {result:'mismatch',attributes:attrs,conflicts};
  const offers=Array.isArray(x.offers)?x.offers:[x.offers];
  const ticketUrls=[...new Set(offers.map(offer=>normalizeEventUrl(offer?.url)).filter(Boolean))];
  if(inherited.inherited)return {result:'verified',attributes:{...attrs,commune:inherited.inherited.commune,region:'rm',evidence_excerpt:'Geografía: catálogo de recintos verificado'},ticketUrl:ticketUrls.length===1?ticketUrls[0]:null,yearEvidence:'explicit_year_from_source',conflicts:[]};
  // Without the catalog, locality must explicitly name a non-ambiguous RM
  // commune and the region must be explicit; Santiago alone is a city.
  const locality=normalizeText(address?.addressLocality), region=normalizeText(address?.addressRegion), country=normalizeText(typeof address?.addressCountry==='object'?address.addressCountry?.name:address?.addressCountry);
  const known=locality && locality!=='santiago' ? communes.find(name=>normalizeText(name)===locality) : null;
  if(known && ['rm','region metropolitana','metropolitana','region metropolitana de santiago'].includes(region) && (!country || ['chile','cl'].includes(country))) {
    const originalCommune=observation.evidence?.fields?.commune;
    if(originalCommune?.status==='confirmed' && normalizeText(originalCommune.value)!==locality)return {result:'mismatch',attributes:attrs,conflicts:['geography_conflict']};
    return {result:'verified',attributes:{...attrs,commune:known,region:'rm',evidence_excerpt:'Geografía explícita en dirección estructurada'},ticketUrl:ticketUrls.length===1?ticketUrls[0]:null,yearEvidence:'explicit_year_from_source',conflicts:[]};
  }
  return {result:'unavailable',attributes:attrs,conflicts:['geography_unconfirmed']};
}

// D5 (Ticketéalo): su JSON-LD no trae URL ni canonical, así que la función
// primaria se reconfirma contra el calendario oficial descargado ahora: un
// único registro con el ID de la observación y el mismo slug, cuya fecha y
// hora coinciden con el JSON-LD de la ficha. «No encontrada» y «no única» son
// conflictos distintos; ninguno verifica ni sustituye a una revisión.
export function compareTicketealoListing(observation, calendarHtml, detailHtml) {
  const fail=(conflicts,result='unavailable',attributes={})=>({result,attributes,conflicts});
  const slug=normalizeEventUrl(observation.source_url)?.match(/^https:\/\/ticketealo\.cl\/events\/([a-z0-9-]+)$/)?.[1];
  if(!slug || !observation.source_record_id)return fail(['missing_source_identity_or_listing']);
  let entries;
  try{entries=parseTicketealoCalendar(calendarHtml);}catch{return fail(['listing_unavailable_or_ambiguous']);}
  const byId=entries.filter(x=>x.id===observation.source_record_id);
  if(byId.length===0)return fail(['performance_not_found_in_listing']);
  if(byId.length>1)return fail(['source_record_not_unique']);
  const raw=byId[0];
  if(raw.slug!==slug)return fail(['source_url_identity_conflict'],'mismatch');
  const entry={...raw,date:typeof raw.date==='string'?raw.date.replace(/^\$D/,''):raw.date};
  const event=parseTicketealoDetail(detailHtml,entry);
  if(event.issues.includes('performance_not_confirmed'))return fail(['performance_not_confirmed_on_detail']);
  const attrs={title:event.name,event_date:event.date,event_time:event.time,venue:event.venue,category:event.comedy?'comedia':null,source_record_id:entry.id};
  if(!event.date || !event.time || !event.name || !event.venue)return fail(['specific_fields_not_confirmed'],'unavailable',attrs);
  const conflicts=[];
  if(event.date!==observation.normalized_date)conflicts.push('date_conflict');
  if(event.time!==normalizeTime(observation.normalized_time) || event.issues.includes('title_time_conflict'))conflicts.push('time_conflict');
  if(event.issues.includes('title_date_conflict'))conflicts.push('date_conflict');
  if(normalizeText(event.name)!==normalizeText(observation.evidence?.fields?.title?.value))conflicts.push('title_conflict');
  if(observation.evidence?.fields?.venue?.value && normalizeText(event.venue)!==normalizeText(observation.evidence.fields.venue.value))conflicts.push('venue_conflict');
  if(!event.comedy)conflicts.push('category_unconfirmed');
  // Geografía: comuna explícita en la dirección del calendario o catálogo de
  // recintos verificado; varias comunas o una contradicción quedan en revisión.
  const mentioned=communesMentioned(event.address,geography);
  if(mentioned.length>1)conflicts.push('geography_conflict');
  const venue=resolveVenue(event.venue,mentioned.length===1?mentioned[0]:null);
  if(venue.conflicts.length)conflicts.push('geography_conflict');
  const unique=[...new Set(conflicts)];
  if(unique.length)return fail(unique,'mismatch',attrs);
  const originalCommune=observation.evidence?.fields?.commune;
  const commune=venue.inherited?.commune ?? (mentioned.length===1 && /regi[oó]n metropolitana/i.test(event.address ?? '') ? mentioned[0] : null);
  if(!commune)return fail(['geography_unconfirmed'],'unavailable',attrs);
  if(originalCommune?.status==='confirmed' && normalizeText(originalCommune.value)!==normalizeText(commune))return fail(['geography_conflict'],'mismatch',attrs);
  return {result:'verified',attributes:{...attrs,commune,region:'rm',evidence_excerpt:`calendario oficial: ID ${entry.id} único con slug ${slug}; ${venue.inherited?'geografía: catálogo de recintos verificado':'geografía explícita en dirección'}`},ticketUrl:event.url,yearEvidence:'explicit_year_from_source',conflicts:[]};
}

export function comparePalermoItem(observation,item) {
  let event;try{event=normalizePalermoEvent(item,new Date(0).toISOString());}catch{return {result:'unavailable',attributes:{},conflicts:['invalid_source_record']};}
  if(event.sourceId!==observation.source_record_id || normalizeEventUrl(event.sourceUrl)!==normalizeEventUrl(observation.source_url))return {result:'unavailable',attributes:{},conflicts:['source_identifier_not_confirmed']};
  const attrs={title:event.name,event_date:event.date,event_time:event.time,venue:event.venue,category:event.category,source_record_id:event.sourceId};
  if(!event.date || !event.time || !event.venue || !event.category)return {result:'unavailable',attributes:attrs,conflicts:['specific_fields_not_confirmed']};
  if(event.performanceStatus==='cancelled')return {result:'mismatch',attributes:attrs,conflicts:['performance_cancelled']};
  const conflicts=[];
  if(event.date!==observation.normalized_date)conflicts.push('date_conflict');
  if(event.time!==normalizeTime(observation.normalized_time) || event.issues.length)conflicts.push('time_or_performance_ambiguous');
  if(normalizeText(event.name)!==normalizeText(observation.evidence?.fields?.title?.value))conflicts.push('title_conflict');
  if(!event.comedy)conflicts.push('category_conflict');
  const venue=resolveVenue(event.venue);
  if(conflicts.length)return {result:'mismatch',attributes:attrs,conflicts};
  if(!venue.inherited)return {result:'unavailable',attributes:attrs,conflicts:['geography_unconfirmed']};
  const urls=[...new Set((Array.isArray(item.ticketing)?item.ticketing:[]).map(x=>normalizeEventUrl(x.url)).filter(Boolean))];
  return {result:'verified',attributes:{...attrs,commune:venue.inherited.commune,region:'rm',evidence_excerpt:'Geografía: catálogo de recintos verificado'},ticketUrl:urls.length===1?urls[0]:null,yearEvidence:'explicit_year_from_source',conflicts:[]};
}

// Staging-only verification of the exact C.2 fixture. The synthetic host is
// never an official source: it requires explicit synthetic mode, the staging
// project and the exact persisted identity, and it never attests a year.
async function verifyC2Synthetic(observation, options) {
  const env=options.env ?? process.env;
  if (!c2SyntheticMode(env) || !isExactC2PersistedObservation(observation)) throw new Error('Observación sintética no autorizada');
  const read=options.syntheticFetch ?? ((url)=>fetchStagingSyntheticSource(url,env.RADARRISAS_EXPECTED_SUPABASE_PROJECT,options));
  try {
    const listing=await read(C2_FIXTURE.sourceUrl);
    const compared=compareClubListing(observation,JSON.parse(listing.body));
    const base={...compared,yearEvidence:undefined,fetchedUrl:listing.fetchedUrl};
    if (compared.result!=='verified') return base;
    if (compared.ticketUrl!==C2_FIXTURE.ticketUrl) return {...base,result:'mismatch',conflicts:['ticket_url_conflict'],ticketUrl:undefined};
    const ticket=await read(C2_FIXTURE.ticketUrl);
    if (!ticket.body.includes('COMPRA FICTICIA') || /<form\b/i.test(ticket.body)) return {...base,result:'unavailable',conflicts:['synthetic_ticket_page_unverified'],ticketUrl:undefined};
    return base;
  } catch { return {result:'unavailable',attributes:{},conflicts:['source_unavailable_or_invalid'],fetchedUrl:observation.source_url}; }
}


// At most COMEDYPASS_API_MAX_REQUESTS reads: the product and, for a grouped
// product, its own ticket options. Any failure is a technical gap (`error`).
export async function loadComedyPassApi(observation, options={}) {
  const id=String(observation.source_record_id ?? '');
  if (!/^[1-9]\d{0,11}$/.test(id)) return {error:'source_identifier_not_confirmed'};
  const read=async ids=>{
    const response=await (options.fetchOfficial ?? fetchOfficialSource)('Comedy Pass',comedyPassApiUrl(ids),{...options,maxBytes:COMEDYPASS_API_MAX_BYTES,maxRedirects:0});
    if (response.type!=='application/json') throw new Error('Tipo de respuesta no permitido');
    return parseComedyPassApi(response.body,ids);
  };
  try {
    const products=await read([id]);
    const parent=products.find(p=>String(p.id)===id);
    if (parent?.type==='grouped') {
      const children=(Array.isArray(parent.grouped_products)?parent.grouped_products:[]).map(String);
      if (children.length>0 && children.length<=10 && children.every(c=>/^[1-9]\d{0,11}$/.test(c) && c!==id) && new Set(children).size===children.length) products.push(...await read(children));
    }
    return {products};
  } catch (error) { return error?.blocking===true ? {error:'store_api_duplicate_product',blocking:true} : {error:'store_api_unavailable'}; }
}

export async function verifySourceObservation(observation, options={}) {
  if (observation?.source_url===C2_FIXTURE.sourceUrl) return verifyC2Synthetic(observation,options);
  allowedSourceUrl(observation.source,observation.source_url);
  try {
    if(observation.source==='Club San Miguel'){
      const listing=await fetchOfficialSource('Club San Miguel',observation.source_url,options);
      if (!listing.body.includes('https://linktree-premium-production.up.railway.app/api') || !listing.body.includes('${API_URL}/shows')) throw new Error('API no confirmada por cartelera oficial');
      const response=await fetchOfficialSource('Club San Miguel','https://linktree-premium-production.up.railway.app/api/shows',options);
      return {...compareClubListing(observation,JSON.parse(response.body)),fetchedUrl:response.fetchedUrl};
    }
    if(observation.source==='Palermo Teatro Bar'){
      let total=1;
      for(let page=1;page<=total && page<=10;page++){
        const response=await fetchOfficialSource('Palermo Teatro Bar',`https://www.palermoteatrobar.cl/?page=${page}`,options);
        const listing=parsePalermoPage(response.body);
        if(listing.currentPage!==page || (page>1 && listing.totalPages!==total)) throw new Error('Paginación inconsistente');
        total=listing.totalPages;
        const matching=listing.events.filter(x=>String(x.documentId ?? '')===observation.source_record_id);
        if(matching.length>1)throw new Error('Identidad duplicada');
        if(matching.length===1)return {...comparePalermoItem(observation,matching[0]),fetchedUrl:response.fetchedUrl};
      }
      return {result:'unavailable',attributes:{},conflicts:['performance_not_found_or_pagination_limit'],fetchedUrl:observation.source_url};
    }
    const response=await (options.fetchOfficial ?? fetchOfficialSource)(observation.source,observation.source_url,options);
    if(observation.source==='Ticketealo') {
      const cache=options.listingCache;
      let calendar=cache?.get(TICKETEALO_CALENDAR);
      if(!calendar){ calendar=await fetchOfficialSource('Ticketealo',TICKETEALO_CALENDAR,options); cache?.set(TICKETEALO_CALENDAR,calendar); }
      return {...compareTicketealoListing(observation,calendar.body,response.body),fetchedUrl:response.fetchedUrl};
    }
    const structured=compareStructuredDetail(observation,response.body);
    if(observation.source==='Comedy Pass' && structured.result==='unavailable' && observation.date_status==='inferred') {
      // Vigency: Store API first (same provider, closed endpoint list), the city
      // listing only when the API does not establish it. Never fatal by itself.
      const api=await loadComedyPassApi(observation,options);
      let listingBody=null;
      if (evaluateComedyPassApi(observation,response.body,api).status==='unavailable') {
        const cache=options.listingCache;
        try {
          let listing=cache?.get(COMEDYPASS_CITY_LISTING);
          if(!listing){ listing=await (options.fetchOfficial ?? fetchOfficialSource)('Comedy Pass',COMEDYPASS_CITY_LISTING,options); cache?.set(COMEDYPASS_CITY_LISTING,listing); }
          listingBody=listing.body;
        } catch { listingBody=null; }
      }
      return {...verifyComedyPassListedPerformance(observation,response.body,listingBody,options.now ?? new Date(),api),fetchedUrl:response.fetchedUrl};
    }
    return {...structured,fetchedUrl:response.fetchedUrl};
  } catch { return {result:'unavailable',attributes:{},conflicts:['source_unavailable_or_invalid'],fetchedUrl:observation.source_url}; }
}
