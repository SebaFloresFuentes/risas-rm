
import { readFile, writeFile, rename } from "node:fs/promises";
import { load } from "cheerio";
import { wooCommercePrimaryProductId } from "./lib/source-product-id.mjs";
import { fetchPage } from "./lib/http-client.mjs";
import { extractPrice } from "./lib/price-extractor.mjs";
import { extractAvailability } from "./lib/availability-extractor.mjs";
import { runPacedPool } from "./lib/paced-pool.mjs";

const LISTING_URL = "https://comedypass.online/santiago/";
// Limitar páginas protege ante enlaces cíclicos o cambios inesperados del sitio.
const MAX_LISTING_PAGES = 50;
const checkpointUrl = new URL(process.env.COMEDYPASS_AUDIT === "true" ? "../data/comedypass-audit-checkpoint.json" : process.env.COMEDYPASS_REFRESH === "true" ? "../data/comedypass-refresh-checkpoint.json" : "../data/comedypass-checkpoint.json", import.meta.url);
const batchSize = Number(process.env.COMEDYPASS_BATCH_SIZE ?? 20);
if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 20) {
  throw new Error("COMEDYPASS_BATCH_SIZE debe ser un entero entre 1 y 20.");
}

// El orquestador corta a los 240 s: se deja margen para escribir un resultado parcial.
const budgetMs = Number(process.env.COMEDYPASS_BUDGET_MS ?? 200000);
const concurrency = Math.min(4, Math.max(1, Number(process.env.COMEDYPASS_CONCURRENCY ?? 3) || 1));
const deadline = Date.now() + budgetMs;
const CHECKPOINT_MAX_AGE_MS = 6 * 60 * 60 * 1000;

const months = {
  enero: 1, febrero: 2, marzo: 3, abril: 4,
  mayo: 5, junio: 6, julio: 7, agosto: 8,
  septiembre: 9, setiembre: 9, octubre: 10,
  noviembre: 11, diciembre: 12,
};

function clean(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function plain(value) {
  return clean(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

async function download(url) {
  return fetchPage(url, {
    timeoutMs: 15000,
    retries: 2,
    backoffMs: 500,
  });
}

function findDate(text) {
  const normalized = plain(text);

  const match = normalized.match(
    /\b(\d{1,2})\s+(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+(?:de\s+)?(20\d{2}))?\b/
  );

  if (!match) return null;

  const day = Number(match[1]);
  const month = months[match[2]];
  const year = match[3] ? Number(match[3]) : null;

  if (day < 1 || day > 31) return null;

  if (year) {
    const date = new Date(Date.UTC(year, month - 1, day));

    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
  }

  return {
    day,
    month,
    year,
    date: year
      ? `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
      : null,
  };
}

function findTime(text) {
  const normalized = plain(text);

  // Ejemplos: 20:00 hrs, 2000 hrs, 19:30 hrs
  const match = normalized.match(
    /\b([01]?\d|2[0-3])[:.]?([0-5]\d)\s*(?:hrs?\.?|horas?)\b/
  );

  if (!match) return null;

  return `${match[1].padStart(2, "0")}:${match[2]}`;
}


function findVenue(title, description) {
  const normalized = plain(title);

  // Recintos identificados en las fichas de Comedy Pass.
  // Estos nombres deben mantenerse actualizados y verificarse.
  const venues = [
    ["distrito 04", "Distrito 04"],
    ["happy people", "Happy People"],
    ["la cantera restobeer", "La Cantera Restobeer"],
    ["club suizo", "Club Suizo"],
    ["zermantt restaurant", "Zermatt Restaurant"],
    ["jardin teresa", "Jardín Teresa"],
    ["gales 6030", "Gales 6030 Restobar"],
    ["comedy restobar", "Comedy Restobar"],
    ["palermo teatro bar", "Palermo Teatro Bar"],
    ["fuente san miguelina", "Fuente San Miguelina"],
  ];

  for (const [keyword, venue] of venues) {
    if (normalized.includes(keyword)) {
      return venue;
    }
  }

  // Si el título no permite identificarlo, intentar
  // obtener el nombre desde la descripción.
  const match = clean(description).match(
    /\ben\s+(.{3,100}?)\s+ubicad[oa]\s+en\b/i
  );

  if (!match) return null;

  const value = clean(match[1]);

  return value.length <= 60 ? value : null;
}


function findAddress(description) {
  const match = clean(description).match(
    /\bubicad[oa]\s+en\s+(.{5,120}?)(?=\s+IMPORTANTE\b|\s+\*\*|$)/i
  );

  return match ? clean(match[1]) : null;
}

console.log("🎭 RADARRISAS - COMEDY PASS");

const links = new Set();
// Fichas enlazadas como producto en la cartelera de Santiago (no la tienda).
// Es la afirmación del extractor; el verificador la comprueba por su cuenta.
const cityListed = new Set();
const listingQueue = [LISTING_URL, "https://comedypass.online/tienda/"];
const listingVisited = new Set();
const listingFailures = [];

while (listingQueue.length > 0 && listingVisited.size < MAX_LISTING_PAGES) {
  const listingUrl = listingQueue.shift();
  if (listingVisited.has(listingUrl)) continue;
  listingVisited.add(listingUrl);
  let listingHtml;
  try {
    ({ html: listingHtml } = await download(listingUrl));
  } catch (error) {
    listingFailures.push({ url: listingUrl, reason: error.message });
    continue;
  }
  const $listing = load(listingHtml);
  $listing("a[href]").each((_, element) => {
  try {
    const url = new URL(
      $listing(element).attr("href"),
      listingUrl
    );

    if (url.protocol === "https:" && url.hostname === "comedypass.online" &&
        /^\/(?:santiago|tienda)\/page\/\d+\/?$/.test(url.pathname)) {
      url.search = "";
      url.hash = "";
      if (!listingVisited.has(url.toString()) && !listingQueue.includes(url.toString())) {
        listingQueue.push(url.toString());
      }
      return;
    }

    if (
      url.protocol !== "https:" ||
      url.hostname !== "comedypass.online" ||
      !url.pathname.startsWith("/tienda/") ||
      url.pathname.replace(/\/+$/, "") === "/tienda" ||
      /^\/tienda\/(?:page|feed)\//.test(url.pathname) ||
      (listingUrl.includes("/tienda/") && !$listing(element).closest(".product-grid-item").length)
    ) {
      return;
    }

    url.search = "";
    url.hash = "";
    links.add(url.toString());
    if (/^\/santiago\/(?:page\/\d+\/?)?$/.test(new URL(listingUrl).pathname) && $listing(element).is("a.woocommerce-loop-product__link")) {
      cityListed.add(url.toString());
    }
  } catch {
    // Ignorar enlaces inválidos.
  }
  });
}

const urls = [...links];

console.log(`Fichas encontradas: ${urls.length}`);

let checkpoint = { version: 1, events: {}, failures: {} };
if (process.env.COMEDYPASS_RESUME === "true") {
  try {
    checkpoint = JSON.parse(await readFile(checkpointUrl, "utf8"));
    if (checkpoint.version !== 1 || !checkpoint.events || !checkpoint.failures) {
      throw new Error("Checkpoint incompatible");
    }
    // Precio y disponibilidad caducan: un punto de control antiguo no se reutiliza.
    if (checkpoint.createdAt && Date.now() - Date.parse(checkpoint.createdAt) > CHECKPOINT_MAX_AGE_MS) {
      checkpoint = { version: 1, events: {}, failures: {} };
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
checkpoint.createdAt ??= new Date().toISOString();
let saving = Promise.resolve();
// Las escrituras van en serie: comparten el archivo temporal.
function saveCheckpoint() {
  saving = saving.then(async () => {
    const temporary = new URL(`${checkpointUrl.href}.tmp`);
    await writeFile(temporary, JSON.stringify(checkpoint, null, 2) + "\n", "utf8");
    await rename(temporary, checkpointUrl);
  });
  return saving;
}
await saveCheckpoint();

async function processDetail(url, control) {
  const index = urls.indexOf(url);

  try {
    const page = await download(url);
    const html = page.html;
    const $ = load(html);

    const title = clean($("h1").first().text());
    const description = clean(
      $(".woocommerce-product-details__short-description")
        .first()
        .text()
    );
    const ogDescription = clean(
      $('meta[property="og:description"]').attr("content")
    );

    const date = findDate(title) ??
      findDate(description);

    const time = findTime(title) ??
      findTime(description);

    const event = {
      source: "Comedy Pass",
      sourceId: "comedypass",
      // D5: ID del producto principal como evidencia; aún no es identidad de ingesta.
      sourceProductId: wooCommercePrimaryProductId(html),
      sourceUrl: url,
      url,
      name: title || null,
      date,
      eventTime: time,
      location: findVenue(title, description),
      venueAddress: findAddress(description),
      description: description || ogDescription || null,
      extractionMethod: "woocommerce_html",
      activeCityListing: cityListed.has(url) ? LISTING_URL : null,
      reviewRequired: true,
      issues: [],
      ...extractPrice(html, page.finalUrl, {
        provider: "Comedy Pass",
      }),
      ...extractAvailability(html, {
        provider: "Comedy Pass",
        checkedAt: page.verifiedAt,
        // Sin año solo se asocia el stock a fichas de la cartelera vigente.
        inferYear: cityListed.has(url),
      }),
    };

    if (!event.name) event.issues.push("missing_title");
    if (!date) event.issues.push("missing_date");
    if (date && !date.year) {
      event.issues.push("year_not_confirmed");
    }
    if (!time) event.issues.push("missing_time");
    if (!event.location) {
      event.issues.push("venue_not_confirmed");
    }
    if (!event.venueAddress) {
      event.issues.push("address_not_confirmed");
    }

    checkpoint.events[url] = event;
    delete checkpoint.failures[url];

    console.log(`\n[${index + 1}/${urls.length}] ${url}`);
    console.log(`Título: ${event.name}`);
    console.log(
      `Fecha: ${date?.day ?? "?"}/${date?.month ?? "?"}/${date?.year ?? "sin año"}`
    );
    console.log(`Hora: ${time ?? "No encontrada"}`);
    console.log(`Recinto: ${event.location ?? "Por revisar"}`);
    console.log(`Dirección: ${event.venueAddress ?? "Por revisar"}`);
    console.log(`Precio: ${event.priceFrom ?? "No encontrado"}`);
    console.log(`Observaciones: ${event.issues.join(", ") || "Ninguna"}`);
  } catch (error) {
    checkpoint.failures[url] = { url, reason: error.message };
    console.log(`Error en ${url}: ${error.message}`);
    if (error.code === "access_restricted") control.stop("access_restricted");
    else if (error.status === 429) control.slowDown();
  }

  if (++processed % batchSize === 0) await saveCheckpoint();
}

let processed = 0;
let pendingByBudget = 0;
const pool = { concurrency, minIntervalMs: 300, deadline };
let outcome = await runPacedPool(urls.filter((url) => !checkpoint.events[url]), processDetail, pool);
// Segundo intento, una sola vez, para los errores transitorios.
if (!outcome.stopReason) {
  outcome = await runPacedPool(urls.filter((url) => checkpoint.failures[url]), processDetail, { ...pool, concurrency: 1, minIntervalMs: 1000 });
}
for (const url of urls) {
  if (checkpoint.events[url] || checkpoint.failures[url]) continue;
  const reason = outcome.stopReason ?? "time_budget";
  if (reason === "time_budget") pendingByBudget += 1;
  checkpoint.failures[url] = { url, reason: `pending_${reason}` };
}
await saveCheckpoint();



const events = urls.flatMap((url) => checkpoint.events[url] ? [checkpoint.events[url]] : []);
const failures = urls.flatMap((url) => checkpoint.failures[url] ? [checkpoint.failures[url]] : []);

const output = {
  generatedAt: new Date().toISOString(),
  source: "Comedy Pass",
  total: events.length,
  coverage: {
    listingPagesVisited: listingVisited.size,
    listingFailures,
    paginationComplete: listingQueue.length === 0 && listingFailures.length === 0,
    detailLinks: urls.length,
    pendingByBudget,
  },
  events,
  failures,
};

await writeFile(
  new URL(process.env.COMEDYPASS_AUDIT === "true" ? "../data/comedypass-audit.json" : "../data/comedypass-discovered.json", import.meta.url),
  JSON.stringify(output, null, 2) + "\n",
  "utf8"
);

console.log("\n--- RESUMEN COMEDY PASS ---");
console.log(`Fichas revisadas: ${urls.length}`);
console.log(`Registros extraídos: ${events.length}`);
console.log(`Errores de consulta: ${failures.length}`);
console.log(
  `Con año sin confirmar: ${
    events.filter((e) => e.issues.includes("year_not_confirmed")).length
  }`
);
console.log("Archivo: data/comedypass-discovered.json");
console.log("Supabase no fue modificado.");
