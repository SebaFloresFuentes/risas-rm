
import { readFile, writeFile } from "node:fs/promises";
import { normalizeProvider } from "./lib/event-normalization.mjs";
import { hypothesizeDate } from "./lib/date-hypothesis.mjs";
import { discoveryObservationKey } from './lib/discovery-observation-key.mjs';
import { resolveCatalogueVenue } from './lib/venue-region.mjs';
import { scheduleConflict } from './lib/schedule-conflict.mjs';

const base = new URL("../data/", import.meta.url);
let manifest = null;
if (process.env.RADARRISAS_REQUIRE_SOURCE_MANIFEST === 'true') {
  manifest = JSON.parse(await readFile(new URL('discovery-source-manifest.json', base), 'utf8'));
  if (!Array.isArray(manifest.sources)) throw new Error('Manifiesto de fuentes inválido');
}

async function readOptional(filename) {
  if (manifest && !manifest.sources.some(source => source.file === filename && source.usable === true)) {
    console.warn(`Fuente no disponible en esta ejecución: ${filename}`);
    return { events: [] };
  }
  try {
    return JSON.parse(
      await readFile(new URL(filename, base), "utf8")
    );
  } catch (error) {
    if (error.code === "ENOENT") {
      console.warn(`Archivo no encontrado: ${filename}`);
      return { events: [] };
    }
    throw error;
  }
}

function normalize(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const geography = JSON.parse(await readFile(new URL('rm-communes.json', base), 'utf8'));

const venueCatalogue = JSON.parse(await readFile(new URL('venue-catalogue.json', base), 'utf8')).entries;

const rmComunas = [
  ...Object.values(geography.provinces).flat(),
  ...Object.keys(geography.aliases)
];

const outside = [
  "Arica", "Antofagasta", "Iquique",
  "Viña del Mar", "Valparaíso",
  "San Felipe", "La Serena", "Coquimbo",
  "Concepción", "Temuco", "Puerto Montt",
];

function containsPlace(text, place) {
  return (` ${normalize(text)} `)
    .includes(` ${normalize(place)} `);
}

function regionStatus(address) {
  if (!address) return "unknown";

  if (containsPlace(address, "Región Metropolitana")) {
    return "rm";
  }

  if (outside.some((place) => containsPlace(address, place))) {
    return "outside_rm";
  }

  if (rmComunas.some((place) => containsPlace(address, place))) {
    return "rm";
  }

  return "unknown";
}

const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Santiago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const parts = formatter.formatToParts(new Date());
const part = (type) =>
  parts.find((p) => p.type === type)?.value;

const today = `${part("year")}-${part("month")}-${part("day")}`;
const currentTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());

const ticketplus = await readOptional(
  "ticketplus-discovered.json"
);
const multisource = await readOptional(
  "multisource-discovered.json"
);
const comedypass = await readOptional(
  "comedypass-discovered.json"
);
const club = await readOptional("club-san-miguel-discovered.json");
const ticketealo = await readOptional("ticketealo-discovered.json");
const palermo = await readOptional("palermo-discovered.json");

const entries = [];

for (const event of ticketplus.events ?? []) {
  entries.push({
    source: normalizeProvider("Ticketplus"),
    sourceProductId: event.sourceProductId ?? null,
    sourceUrl: event.sourceUrl ?? event.url,
    observedAt: event.availabilityCheckedAt ?? null,
    sourceEvidence: { originalDate: event.startDate ?? null, extractionMethod: 'json_ld', categoryContext: 'stand-up-y-shows' },
    name: event.name,
    date: event.startDate?.slice(0, 10) ?? null,
    time: event.startDate?.slice(11, 16) ?? null,
    venue: event.location ?? null,
    address: event.venueAddress ?? null,
    url: event.url,
    priceFrom: event.priceFrom ?? null,
    priceCurrency: event.priceCurrency ?? null,
    priceMethod: event.priceMethod ?? null,
    priceIssues: event.priceIssues ?? [],
    availabilityStatus: event.availabilityStatus ?? "unknown",
    availabilitySource: event.availabilitySource ?? null,
    availabilityEvidence: event.availabilityEvidence ?? [],
    availabilityCheckedAt: event.availabilityCheckedAt ?? null,
    availabilityVerifiedAt: event.availabilityVerifiedAt ?? null,
    issues: [],
  });
}

for (const event of multisource.events ?? []) {
  entries.push({
    source: normalizeProvider(event.source ?? event.sourceId),
    sourceUrl: event.sourceUrl ?? event.url,
    observedAt: event.availabilityCheckedAt ?? null,
    sourceEvidence: { originalDate: event.startDate ?? null, extractionMethod: event.extractionMethod ?? null, categoryContext: null, ...(Array.isArray(event.performers) && event.performers.length ? { artists: event.performers } : {}) },
    name: event.name,
    date: event.startDate?.slice(0, 10) ?? null,
    time: event.startDate?.slice(11, 16) ?? null,
    venue: event.location ?? null,
    address: event.venueAddress ?? null,
    url: event.url,
    priceFrom: event.priceFrom ?? null,
    priceCurrency: event.priceCurrency ?? null,
    priceMethod: event.priceMethod ?? null,
    priceIssues: event.priceIssues ?? [],
    availabilityStatus: event.availabilityStatus ?? "unknown",
    availabilitySource: event.availabilitySource ?? null,
    availabilityEvidence: event.availabilityEvidence ?? [],
    availabilityCheckedAt: event.availabilityCheckedAt ?? null,
    availabilityVerifiedAt: event.availabilityVerifiedAt ?? null,
    issues: [],
  });
}

for (const event of club.events ?? []) {
  if (normalize(event.category) !== 'stand up') continue;
  entries.push({ ...event, source: 'Club San Miguel', sourceUrl: event.sourceUrl, observedAt: club.generatedAt, sourceEvidence: { originalDate: event.evidence?.fechaHoraISO ?? null, originalTime: event.evidence?.hora ?? null, categoryContext: event.category ?? null }, priceIssues: [], availabilitySource: null, availabilityCheckedAt: club.generatedAt, availabilityVerifiedAt: null });
}

for (const event of ticketealo.events ?? []) {
  if (!event.comedy) continue;
  entries.push({ ...event, source: 'Ticketealo', sourceEvidence: { originalDate: event.evidence?.listingDate ?? null, categoryContext: event.evidence?.category ?? null }, priceIssues: [], availabilitySource: null, availabilityCheckedAt: ticketealo.generatedAt, availabilityVerifiedAt: null });
}

for (const event of palermo.events ?? []) {
  if (!event.comedy) continue;
  entries.push({ ...event, source: 'Palermo Teatro Bar', sourceEvidence: { originalDate: event.evidence?.sourceDate ?? null, originalTime: event.evidence?.sourceTime ?? null, categoryContext: event.category ?? null, artists: event.evidence?.artists ?? [] }, availabilitySource: null, availabilityCheckedAt: palermo.generatedAt, availabilityVerifiedAt: null });
}

for (const event of comedypass.events ?? []) {
  const inferred = event.date?.date ? { date: event.date.date, status: "confirmed" } : hypothesizeDate({
    day: event.date?.day,
    month: event.date?.month,
    currentListing: Boolean(comedypass.coverage?.paginationComplete && comedypass.generatedAt && Date.now() - Date.parse(comedypass.generatedAt) < 24 * 60 * 60 * 1000),
  });
  entries.push({
    source: normalizeProvider("Comedy Pass"),
    sourceProductId: event.sourceProductId ?? null,
    sourceUrl: event.sourceUrl ?? event.url,
    observedAt: event.availabilityCheckedAt ?? null,
    sourceEvidence: { originalDate: event.date ?? null, originalTime: event.eventTime ?? null, extractionMethod: event.extractionMethod ?? null, activeCityListing: inferred.status === "inferred" && typeof event.activeCityListing === "string" ? event.activeCityListing : null },
    name: event.name,
    date: inferred.date,
    dateStatus: inferred.status,
    day: event.date?.day ?? null,
    month: event.date?.month ?? null,
    time: event.eventTime ?? null,
    venue: event.location ?? null,
    address: event.venueAddress ?? null,
    scheduleConflict: scheduleConflict(event.name, event.description),
    url: event.url,
    priceFrom: event.priceFrom ?? null,
    priceCurrency: event.priceCurrency ?? null,
    priceMethod: event.priceMethod ?? null,
    priceIssues: event.priceIssues ?? [],
    availabilityStatus: event.availabilityStatus ?? "unknown",
    availabilitySource: event.availabilitySource ?? null,
    availabilityEvidence: event.availabilityEvidence ?? [],
    availabilityCheckedAt: event.availabilityCheckedAt ?? null,
    availabilityVerifiedAt: event.availabilityVerifiedAt ?? null,
    issues: (event.issues ?? []).filter((issue) => !(issue === "year_not_confirmed" && inferred.status === "inferred")),
  });
}

// Eliminar únicamente repeticiones exactas entre resultados.
const unique = [
  ...new Map(
    entries.map((event) => [
      discoveryObservationKey(event),
      event,
    ])
  ).values(),
];

const results = unique.map((event) => {
  let region = regionStatus(event.source === 'Ticketealo' ? `${event.address ?? ''} ${event.name ?? ''}` : event.address);
  // Sin dirección, un recinto del catálogo verificado sitúa la función en la RM.
  const known = region === "unknown" ? resolveCatalogueVenue(event, venueCatalogue) : null;
  if (known) region = "rm";
  const issues = [...event.issues];

  if (!event.date && !issues.includes("year_not_confirmed")) {
    issues.push("date_not_confirmed");
  }

  if (!event.time) {
    issues.push("time_not_confirmed");
  }

  if (region === "unknown") {
    issues.push("region_not_confirmed");
  }

  const status =
    region === "outside_rm"
      ? "excluded"
      : event.date && (event.date < today || (event.source === 'Palermo Teatro Bar' && event.date === today && event.time && event.time <= currentTime))
        ? "past"
        : issues.length > 0
          ? "needs_verification"
          : "review_candidate";

  return { ...event, ...(known ? { venue: known.name } : {}), region, status, issues };
});

const summary = {
  total: results.length,
  reviewCandidates: results.filter(
    (e) => e.status === "review_candidate"
  ).length,
  needsVerification: results.filter(
    (e) => e.status === "needs_verification"
  ).length,
  excluded: results.filter(
    (e) => e.status === "excluded"
  ).length,
  past: results.filter(
    (e) => e.status === "past"
  ).length,
};

const output = {
  generatedAt: new Date().toISOString(),
  pipelineRunId: manifest?.pipelineRun?.runId ?? null,
  todayChile: today,
  summary,
  events: results,
};

await writeFile(
  new URL("unified-review-feed.json", base),
  JSON.stringify(output, null, 2) + "\n",
  "utf8"
);

console.log("\n🎭 RADARRISAS — CARTELERA UNIFICADA");
console.log("---------------------------------");
console.log("Total:", summary.total);
console.log("Para revisión:", summary.reviewCandidates);
console.log("Datos por verificar:", summary.needsVerification);
console.log("Fuera de la RM:", summary.excluded);
console.log("Eventos pasados:", summary.past);

console.log("\nPOR FUENTE:");

for (const source of [...new Set(results.map((e) => e.source))]) {
  console.log(
    source + ":",
    results.filter((e) => e.source === source).length
  );
}

console.log("\nArchivo: data/unified-review-feed.json");
console.log("Supabase no fue modificado.");
