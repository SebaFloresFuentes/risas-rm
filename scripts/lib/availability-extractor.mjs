import * as cheerio from "cheerio";
import { santiagoEventInstant } from "./event-normalization.mjs";

const CONFIRMED_STATES = new Set(["available", "limited", "sold_out"]);

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function schemaToken(value) {
  return clean(value).split("/").pop().toLowerCase();
}

function types(node) {
  return [node?.["@type"]].flat().filter(Boolean).map(schemaToken);
}

function availabilityToken(value) {
  return schemaToken(value);
}

function collectCommerceNodes(value, result = []) {
  if (!value || typeof value !== "object") return result;
  if (Array.isArray(value)) {
    value.forEach((item) => collectCommerceNodes(item, result));
    return result;
  }

  if (types(value).some((type) => type === "event" || type.endsWith("event"))) {
    result.push(value);
  }

  for (const key of ["@graph", "mainEntity", "itemListElement", "item"]) {
    if (value[key]) collectCommerceNodes(value[key], result);
  }

  return result;
}

function samePerformance(node, startDate) {
  if (!startDate) return true;
  if (!node?.startDate) return false;

  const expected = String(startDate).slice(0, 16);
  const actual = String(node.startDate).slice(0, 16);
  return actual === expected;
}

function readOfferSignals(offers) {
  const signals = [];

  for (const offer of [offers].flat()) {
    if (!offer || typeof offer !== "object") continue;

    if (offer.offers) {
      signals.push(...readOfferSignals(offer.offers));
    }

    const token = availabilityToken(offer.availability);
    if (token) signals.push(token);
  }

  return signals;
}

function classifySignals(signals) {
  const available = signals.filter((value) =>
    ["instock", "onlineonly", "preorder", "presale"].includes(value)
  ).length;
  const limited = signals.filter((value) => value === "limitedavailability").length;
  const unavailable = signals.filter((value) =>
    ["soldout", "outofstock", "discontinued"].includes(value)
  ).length;
  const recognized = available + limited + unavailable;

  if (available > 0) return "available";
  if (
    limited > 0 &&
    limited + unavailable === recognized &&
    recognized === signals.length
  ) {
    return "limited";
  }
  if (unavailable > 0 && unavailable === recognized && recognized === signals.length) {
    return "sold_out";
  }
  return "unknown";
}

function jsonLdAvailability($, startDate) {
  const matchingEvents = [];

  $('script[type="application/ld+json"]').each((_, element) => {
    try {
      const json = JSON.parse($(element).text());
      matchingEvents.push(
        ...collectCommerceNodes(json).filter((node) => samePerformance(node, startDate))
      );
    } catch {
      // Un bloque inválido no constituye evidencia de disponibilidad.
    }
  });

  const signals = matchingEvents.flatMap((event) => {
    const eventSignal = availabilityToken(event.availability);
    return [eventSignal, ...readOfferSignals(event.offers)].filter(Boolean);
  });

  return {
    status: classifySignals(signals),
    evidence: [...new Set(signals)].map((signal) => `json_ld:${signal}`),
  };
}

// PuntoTicket declara el estado de cada función en su selector:
// getDiaFuncion('AAAA-MM-DDTHH:MM:SS') y getTextoDisponible('True'|'False' == 'True', motivo),
// donde motivo 1 es agotado. Otros motivos (no disponible, día siguiente) no prueban nada.
function puntoticketAvailability($, startDate) {
  if (!startDate) return { status: "unknown", evidence: [] };
  const states = $("#accordion .card").map((_, element) => {
    const card = $.html(element).replace(/&#(?:x27|39);|&apos;/g, "'");
    const when = card.match(/getDiaFuncion\('(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/);
    if (!when || when[1] !== String(startDate).slice(0, 16)) return null;
    const flags = [...card.matchAll(/getTextoDisponible\('(True|False)' == 'True', (\d+)\)/g)];
    if (flags.length !== 1) return "unknown";
    if (flags[0][1] === "False") return "instock";
    return flags[0][2] === "1" ? "soldout" : "unknown";
  }).get();
  return {
    status: classifySignals(states),
    evidence: [...new Set(states)].filter((s) => s !== "unknown").map((s) => `puntoticket:function_status:${s}`),
  };
}

function htmlAvailability($, provider) {
  const normalizedProvider = clean(provider).toLowerCase();
  const stockText = clean($("p.stock, .stock, [class*='stock']").first().text()).toLowerCase();
  const primaryText = clean(
    $("main, .summary, article, .event-detail").first().text()
  ).toLowerCase();
  const statusText = clean(
    $(
      "[class*='sold-out'], [class*='soldout'], .event-status, .availability-status, p.stock"
    )
      .first()
      .text()
  ).toLowerCase();

  if (/últimas entradas|ultimas entradas|últimos tickets|ultimos tickets/.test(primaryText)) {
    return { status: "limited", evidence: ["html:explicit_last_tickets"] };
  }

  if (normalizedProvider.includes("comedy pass")) {
    if (/hay existencias|en stock/.test(stockText)) {
      return { status: "available", evidence: ["html:woocommerce_in_stock"] };
    }
    if (/agotado|sin existencias/.test(stockText)) {
      return { status: "sold_out", evidence: ["html:woocommerce_out_of_stock"] };
    }
  }

  const wholeEventMarkers = [
    "evento agotado",
    "función agotada",
    "funcion agotada",
    "entradas agotadas",
    "tickets agotados",
  ];

  if (wholeEventMarkers.some((marker) => statusText.includes(marker))) {
    return { status: "sold_out", evidence: ["html:explicit_whole_event_sold_out"] };
  }

  return { status: "unknown", evidence: [] };
}

// Próxima ocurrencia (America/Santiago) de un día, mes y hora sin año. Una
// función que ya empezó pasa al año siguiente, así que nunca coincide con la
// publicada de hoy: queda sin verificar.
function nextOccurrenceDate(day, month, time, now) {
  const year = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric" }).format(now));
  for (const candidate of [year, year + 1]) {
    const date = `${candidate}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const instant = santiagoEventInstant(date, time);
    if (instant && instant.getTime() > now.getTime()) return date;
  }
  return null;
}

function comedyPassAvailability($, startDate, { inferYear = false, now = new Date() } = {}) {
  const product = $(".elementor-location-single.product").first();
  const hidden = (node) => node.closest('[hidden], [aria-hidden="true"], [style*="display:none"], [style*="display: none"], [style*="visibility:hidden"], [style*="visibility: hidden"]').length > 0;
  if (!product.length || hidden(product) || !product.find("h1").length) return { status: "unknown", evidence: [] };
  // Sin fecha explícita completa no podemos asociar el stock a una función anual.
  const title = clean(product.find("h1").first().text()).toLowerCase();
  const months = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
  const dates = [...title.matchAll(/\b(\d{1,2})\s+(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?:\s+(?:de\s+)?(20\d{2}))?\b/g)];
  const date = dates[0];
  const inferred = Boolean(date) && !date[3];
  if (!date || (inferred && (!inferYear || dates.length !== 1))) return { status: "unknown", evidence: ["comedypass:year_unverified"] };
  const time = title.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\s*(?:hrs?|horas?)\b/);
  if (!time) return { status: "unknown", evidence: ["comedypass:time_unverified"] };
  if ([...title.matchAll(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\s*(?:hrs?|horas?)\b/g)].length !== 1) return { status: "unknown", evidence: ["comedypass:multiple_performances"] };
  const timeText = `${time[1].padStart(2, "0")}:${time[2]}`;
  const dateText = inferred
    ? nextOccurrenceDate(Number(date[1]), months[date[2]], timeText, now)
    : `${date[3]}-${String(months[date[2]]).padStart(2, "0")}-${date[1].padStart(2, "0")}`;
  if (!dateText) return { status: "unknown", evidence: ["comedypass:year_unverified"] };
  const matched = ["comedypass:performance_matched", ...(inferred ? ["comedypass:year_inferred"] : [])];
  if (startDate && (String(startDate).slice(0, 10) !== dateText || String(startDate).slice(11, 16) !== timeText)) return { status: "unknown", evidence: ["comedypass:performance_mismatch"] };
  const form = product.find("form.cart").first();
  if (!form.length || hidden(form)) return { status: "unknown", evidence: matched };
  const rows = form.find(".woocommerce-grouped-product-list-item");
  const scope = rows.length ? rows : form.parent();
  const signals = scope.map((_, element) => {
    const target = $(element);
    if (hidden(target) || target.find(".stock").length !== 1) return "unknown";
    const stock = target.find(".stock").first();
    if (hidden(stock)) return "unknown";
    const text = clean(stock.text()).toLowerCase();
    if (/^(sin existencias|agotado)$/.test(text)) return "outofstock";
    if (/^(hay existencias|en stock)$/.test(text)) return target.find('input[disabled], button[disabled], [aria-disabled="true"]').length ? "unknown" : "instock";
    if (/^(últimas entradas|ultimas entradas)$/.test(text)) return "limitedavailability";
    return "unknown";
  }).get();
  const status = classifySignals(signals);
  return { status, evidence: [...matched, ...(status === "unknown" ? [] : [...new Set(signals)].map(signal => `comedypass:product_stock:${signal}`))] };
}

export function extractAvailability(html, options = {}) {
  const checkedAt = options.checkedAt ?? new Date().toISOString();
  const $ = cheerio.load(html);
  const isComedyPass = clean(options.provider).toLowerCase().includes("comedy pass");
  const structured = isComedyPass ? { status: "unknown", evidence: [] } : jsonLdAvailability($, options.startDate);
  const isPuntoTicket = clean(options.provider).toLowerCase().includes("puntoticket");
  const fallback = isComedyPass ? comedyPassAvailability($, options.startDate, options)
    : isPuntoTicket ? puntoticketAvailability($, options.startDate)
      : htmlAvailability($, options.provider);
  const selected = structured.status !== "unknown" ? structured : fallback;
  // Señales confirmadas opuestas (agotado frente a disponible) en la misma
  // página: se conserva el comportamiento anterior, pero se marca la
  // contradicción para que nunca justifique una reposición.
  const restockish = (s) => s === "available" || s === "limited";
  const contradiction = (structured.status === "sold_out" && restockish(fallback.status))
    || (fallback.status === "sold_out" && restockish(structured.status));

  return {
    availabilityStatus: selected.status,
    availabilitySource:
      selected.status === "unknown"
        ? null
        : structured.status !== "unknown"
          ? "json_ld"
          : "provider_html",
    availabilityEvidence: selected.evidence,
    availabilityCheckedAt: checkedAt,
    availabilityVerifiedAt:
      CONFIRMED_STATES.has(selected.status) ? checkedAt : null,
    ...(contradiction ? { availabilityContradiction: true } : {}),
  };
}

export function mergeCommercialObservation(previous = {}, observation = {}) {
  const confirmed = CONFIRMED_STATES.has(observation.availabilityStatus);
  const priceConfirmed = Number.isSafeInteger(observation.priceFrom) && observation.priceFrom >= 0;

  return {
    ...previous,
    ...observation,
    priceFrom: priceConfirmed
      ? observation.priceFrom
      : previous.priceFrom ?? null,
    priceCurrency: priceConfirmed
      ? observation.priceCurrency ?? "CLP"
      : previous.priceCurrency ?? null,
    availabilityStatus: confirmed
      ? observation.availabilityStatus
      : previous.availabilityStatus ?? "unknown",
    availabilitySource: confirmed
      ? observation.availabilitySource
      : previous.availabilitySource ?? null,
    availabilityEvidence: confirmed
      ? observation.availabilityEvidence ?? []
      : previous.availabilityEvidence ?? [],
    availabilityVerifiedAt: confirmed
      ? observation.availabilityVerifiedAt ?? observation.availabilityCheckedAt
      : previous.availabilityVerifiedAt ?? null,
    availabilityCheckedAt:
      observation.availabilityCheckedAt ?? previous.availabilityCheckedAt ?? null,
    availabilityStale: !confirmed && Boolean(previous.availabilityVerifiedAt),
    availabilityTransition:
      confirmed &&
      previous.availabilityStatus === "sold_out" &&
      ["available", "limited"].includes(observation.availabilityStatus)
        ? "restocked"
        : null,
  };
}
