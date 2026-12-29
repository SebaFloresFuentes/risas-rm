
import { readFile, writeFile } from "node:fs/promises";
import {
  normalizeEventUrl,
  normalizePrice,
  normalizeProvider,
} from "./lib/event-normalization.mjs";
import { C2_EDITORIAL_MARKER, c2SyntheticMode, isExactC2Event } from "./lib/c2-synthetic.mjs";
import { confirmedPerformerRegistry, identifyPerformers } from "./lib/performer-identification.mjs";
import { VENUES } from "./lib/evidence-assessment.mjs";
import { applyVenueCatalogue, communesMentioned } from "./lib/venue-catalogue.mjs";
import { identifyShow } from "./lib/show-title.mjs";
import { applyCorroboration, corroboratePerformers, crossSourceCorroborationEnabled } from "./lib/cross-source-corroboration.mjs";

const c2Synthetic = c2SyntheticMode();

async function readJson(path) {
  return JSON.parse(
    await readFile(new URL(path, import.meta.url), "utf8")
  );
}

const comedians = await readJson("../data/comedians.json");
const geography = await readJson("../data/rm-communes.json");
const feed = await readJson("../data/audited-review-feed.json");

function normalize(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function contains(text, term) {
  const a = normalize(text);
  const b = normalize(term);

  return Boolean(b) && ` ${a} `.includes(` ${b} `);
}

function todayChile() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const get = type => parts.find(p => p.type === type).value;

  return `${get("year")}-${get("month")}-${get("day")}`;
}

// D1: intérpretes estructurados de la fuente, catálogo editorial y
// corroboración dentro de la ejecución confirman; un nombre leído del título
// sin corroborar queda solo como sugerencia y la candidata sigue en verificación.
const performerContext = {
  catalogue: comedians,
  venueTerms: VENUES.flatMap(venue => venue.aliases),
  communeTerms: [...Object.values(geography.provinces).flat(), ...Object.keys(geography.aliases ?? {})],
};
performerContext.registry = confirmedPerformerRegistry(feed.events, performerContext);
// D7: corroboración entre fuentes independientes (apagada por defecto; ver
// scripts/lib/cross-source-corroboration.mjs). Confirma el intérprete, nunca la fecha.
const verifiedVenues = VENUES.filter(entry => entry.verified === true);
const corroboration = crossSourceCorroborationEnabled()
  ? { ...corroboratePerformers(feed.events, { ...performerContext, venues: verifiedVenues }), venues: verifiedVenues }
  : null;

function performerNote(identification) {
  if (identification.status === "confirmed") return `; comediante confirmado (${identification.provenance}): ${identification.names.join(" + ")}`;
  if (identification.status === "inferred") return `; comediante inferido del título (${identification.provenance}), sin confirmar: ${identification.names.join(" + ")}`;
  return "";
}

function venueNote(match) {
  if (match.conflicts.includes("venue_commune_conflict")) return `; conflicto de comuna con el recinto del catálogo (${match.provenance}): revisar`;
  if (match.conflicts.length) return `; recinto con evidencia contradictoria (${match.conflicts.join(", ")}): revisar`;
  if (match.provenance) return `; recinto y comuna según catálogo editorial (${match.provenance})`;
  return "";
}

const communeNames = Object.values(
  geography.provinces
).flat();

const geographicTerms = [
  ...communeNames.map(name => ({
    term: name,
    commune: name
  })),
  ...Object.entries(geography.aliases).map(
    ([term, commune]) => ({ term, commune })
  )
].sort((a, b) => b.term.length - a.term.length);


function detectCommune(event) {
  function findMatches(value) {
    return [
      ...new Set(
        geographicTerms
          .filter(item => contains(value, item.term))
          .map(item => item.commune)
      )
    ];
  }

  // Priorizar componentes completos de la dirección.
  const addressParts = clean(event.address)
    .split(",")
    .map(part => normalize(part))
    .filter(Boolean);

  const exactMatches = [...new Set(addressParts.flatMap(part =>
    geographicTerms.filter(item => normalize(item.term) === part).map(item => item.commune)
  ))];
  // "Providencia, Santiago" suele incluir la ciudad además de la comuna.
  const specificMatches = exactMatches.filter(name => name !== "Santiago");
  if (specificMatches.length === 1) return specificMatches[0];
  if (specificMatches.length > 1) return null;
  if (exactMatches.length === 1 && exactMatches[0] !== "Santiago") return exactMatches[0];
  if (exactMatches.length === 1 && /\b(?:santiago centro|stgo centro|comuna de santiago)\b/i.test(clean(event.address))) return "Santiago";
  if (exactMatches.length === 1) return null;

  // Buscar coincidencias en los campos restantes.
  for (const value of [
    event.address,
    event.venue,
    event.name
  ]) {
    const matches = findMatches(value);

    if (matches.length === 1 && matches[0] !== "Santiago") {
      return matches[0];
    }

    if (matches.length > 1) {
      return null;
    }
  }

  return null;
}


function normalizeVenue(value) {
  const venue = clean(value);

  if (!venue) return null;

  if (venue === venue.toUpperCase()) {
    return venue.toLocaleLowerCase("es-CL")
      .replace(/(^|\s)\p{L}/gu, letter =>
        letter.toLocaleUpperCase("es-CL")
      );
  }

  return venue;
}

function validDate(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) return false;

  const date = new Date(`${value}T00:00:00Z`);

  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value;
}

function normalizeTime(value) {
  const match = clean(value).match(
    /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/
  );

  if (!match) return null;

  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

// D2: título del espectáculo con procedencia; sin regla segura se mantiene
// el nombre provisional, que requiere revisión editorial.
function detectShow(showMatch) {
  return showMatch.show ?? "Stand-up comedy";
}

function showNote(showMatch) {
  if (!showMatch.provenance) return "";
  // D2: el editor distingue el título oficial de una denominación descriptiva.
  const kind = showMatch.kind === "descriptive" ? "denominación descriptiva (no es título oficial; confirmar)" : "título oficial de la fuente";
  return `; espectáculo según ${showMatch.provenance}: ${showMatch.show} [${kind}]`;
}

const today = todayChile();
const candidates = [];
const needsVerification = [];
const duplicates = [];
const excluded = [];
const comedianIdentification = [];
const showIdentification = [];

for (const event of feed.events) {
  if (!['needs_manual_review', 'possible_duplicate'].includes(event.auditStatus)) {
    continue;
  }

  const issues = [...(event.issues ?? [])];
  if (event.auditStatus === 'possible_duplicate') issues.push('possible_duplicate');

  const baseIdentification = identifyPerformers(event, performerContext);
  const identification = corroboration ? applyCorroboration(baseIdentification, event, corroboration) : baseIdentification;
  const showMatch = identifyShow(event, identification, performerContext);
  const comedian = identification.status === "confirmed" ? identification.names.join(" + ") : null;
  // D4: un recinto del catálogo editorial verificado aporta comuna y región
  // con procedencia; una comuna contradictoria queda sin confirmar.
  const venueMatch = applyVenueCatalogue({
    venue: normalizeVenue(event.venue),
    address: clean(event.address) || null,
    commune: detectCommune(event),
    mentionedCommunes: communesMentioned(event.address, geography),
  }, VENUES.filter(entry => entry.verified === true));
  const comuna = venueMatch.commune;
  const venue = venueMatch.venue;
  const date = validDate(event.date) ? event.date : null;
  const time = normalizeTime(event.time);
  const url = normalizeEventUrl(event.url);

  if (date && date < today) {
    excluded.push({
      name: event.name,
      reason: "past_event"
    });
    continue;
  }

  if (!comedian) issues.push("comedian_not_confirmed");
  comedianIdentification.push({ source: event.source, source_url: normalizeEventUrl(event.sourceUrl) ?? url, event_date: date, event_time: time, status: identification.status, names: identification.names, provenance: identification.provenance });
  showIdentification.push({ source: event.source, source_url: normalizeEventUrl(event.sourceUrl) ?? url, event_date: date, event_time: time, show: showMatch.show, provenance: showMatch.provenance, kind: showMatch.kind });
  if (!comuna) issues.push("commune_not_confirmed");
  if (!venue) issues.push("venue_not_confirmed");
  if (!date) issues.push("date_not_confirmed");
  if (!time) issues.push("time_not_confirmed");
  if (!url) issues.push("invalid_ticket_url");
  if (!clean(event.source)) issues.push("source_not_confirmed");

  if (event.region !== "rm") {
    issues.push("region_not_confirmed");
  }

  const candidate = {
    comedian,
    show: detectShow(showMatch),
    event_date: date,
    event_time: time,
    venue,
    venue_address: clean(event.address) || null,
    comuna,
    price_from: normalizePrice(
      event.priceFrom ?? event.price_from
    ),
    ticket_provider: normalizeProvider(event.source),
    // Solo fuentes cuyo campo sourceId es un identificador de ficha, no un
    // nombre fijo del proveedor (como ocurre en descubridores anteriores).
    source_id: ['Ticketealo', 'Club San Miguel', 'Palermo Teatro Bar'].includes(event.source) ? clean(event.sourceId) || null : null,
    source_namespace: ['Ticketealo', 'Club San Miguel', 'Palermo Teatro Bar'].includes(event.source) && clean(event.sourceId) ? normalize(event.source) : null,
    source_id_verified: ['Ticketealo', 'Club San Miguel', 'Palermo Teatro Bar'].includes(event.source) && Boolean(clean(event.sourceId)),
    // D5: ID estable de la ficha (Comedy Pass, Ticketplus). Evidencia; solo es
    // identidad de ingesta con la transición activada (source-identity-transition.mjs).
    source_product_id: ['Comedy Pass', 'Ticketplus'].includes(event.source) ? clean(event.sourceProductId) || null : null,
    ticket_url: url,
    source_url: normalizeEventUrl(event.sourceUrl) ?? url,
    // The staging fixture carries its marker first so the database guards can
    // recognise it; only the exact fixture in explicit synthetic mode.
    editorial_notes: `${c2Synthetic && isExactC2Event(event) ? `${C2_EDITORIAL_MARKER}; ` : ''}Título original: ${event.name}${event.dateStatus === "inferred" ? "; año inferido, verificar antes de publicar" : ""}${event.source === 'Club San Miguel' ? `; cartelera: ${event.listingUrl}; ID fuente: ${event.sourceId}` : ''}${event.source === 'Ticketealo' && event.sourceId ? `; ID fuente Ticketéalo: ${event.sourceId}` : ''}${event.source === 'Palermo Teatro Bar' ? `; artistas indicados por la fuente: ${(event.evidence?.artists ?? []).join(', ') || 'sin confirmar'}; ID fuente: ${event.sourceId}` : ''}${performerNote(identification)}${showNote(showMatch)}${venueNote(venueMatch)}${event.scheduleConflict ? `; ${event.scheduleConflict}` : ''}`
  };

  if (issues.length) {
    needsVerification.push({
      ...candidate,
      show: showMatch.show,
      original_title: clean(event.name),
      region_status: event.region,
      issues: [...new Set(issues)]
    });
    continue;
  }

  candidates.push(candidate);
}

const output = {
  generatedAt: new Date().toISOString(),
  summary: {
    readyForReview: candidates.length,
    needsVerification: needsVerification.length,
    possibleDuplicates: duplicates.length,
    excluded: excluded.length
  },
  candidates,
  needsVerification,
  duplicates,
  excluded,
  // Trazabilidad de D1 y D2; no se envía a Supabase.
  comedianIdentification,
  showIdentification
};

await writeFile(
  new URL("../data/normalized-candidates.json", import.meta.url),
  JSON.stringify(output, null, 2) + "\n",
  "utf8"
);

console.log("\n=== RADARRISAS NORMALIZER ===\n");
console.table(output.summary);

console.table(candidates.map(event => ({
  comedian: event.comedian,
  date: event.event_date,
  time: event.event_time,
  venue: event.venue,
  comuna: event.comuna,
  source: event.ticket_provider
})));

console.log(
  "\nResultados guardados en data/normalized-candidates.json"
);

console.log("Modo local: Supabase no fue modificado.");
