import { writeFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { fetchPage } from "./lib/http-client.mjs";
import { extractTicketealoCommercial } from "./lib/ticketealo.mjs";
import { extractPrice, protectComedyPassPublishedPrice } from "./lib/price-extractor.mjs";
import {
  extractAvailability,
  mergeCommercialObservation,
} from "./lib/availability-extractor.mjs";
import {
  normalizeEventUrl,
  normalizeProvider,
  santiagoEventInstant,
} from "./lib/event-normalization.mjs";
import { decideRestock, observationForSubmission } from "./lib/restock-policy.mjs";
import { redirectVerdict } from "./lib/performance-identity.mjs";
import { isSyntheticFixture } from "./lib/synthetic-fixture.mjs";
import { isPerformanceFinished } from "../lib/performance-schedule.mjs";

const verificationStartedAt = new Date();
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error("Faltan las variables públicas de Supabase.");
}

const todayChile = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Santiago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data, error } = await supabase
  .from("events")
  .select(
    "id,event_date,event_time,venue,venue_address,comuna,ticket_provider,ticket_url,price_from,sold_out,source_checked_at,availability_status,availability_verified_at"
  )
  .eq("verified", true)
  .is("archived_at", null)
  .gte("event_date", todayChile)
  .order("event_date")
  .order("event_time");

if (error) throw new Error(`Supabase: ${error.message}`);

const upcomingHours = Number(process.env.RADARRISAS_UPCOMING_HOURS ?? 0);
const restockRecheckSeconds = Number(process.env.RADARRISAS_RESTOCK_RECHECK_SECONDS ?? 60);
const restockRecheckMs = Number.isFinite(restockRecheckSeconds) && restockRecheckSeconds >= 0 ? Math.min(restockRecheckSeconds, 300) * 1000 : 60000;
const now = Date.now();
// Las funciones ya finalizadas (inicio + 120 min, America/Santiago) no se
// consultan: no tiene sentido observar su disponibilidad.
const finishedSkipped = (data ?? []).filter((event) => isPerformanceFinished(event, new Date(now))).length;
const events = (data ?? []).filter((event) => {
  if (!normalizeEventUrl(event.ticket_url)) return false;
  if (isPerformanceFinished(event, new Date(now))) return false;
  if (!Number.isFinite(upcomingHours) || upcomingHours <= 0) return true;
  const instant = santiagoEventInstant(event.event_date, event.event_time);
  if (!instant) return false;
  const delta = instant.getTime() - now;
  return delta >= 0 && delta <= upcomingHours * 60 * 60 * 1000;
});
const groups = new Map();

for (const event of events) {
  const url = normalizeEventUrl(event.ticket_url);
  if (!groups.has(url)) groups.set(url, []);
  groups.get(url).push(event);
}

const observations = [];
const failures = [];
// Fichas sintéticas antiguas (dominios reservados) que quedan en bases de prueba. Se listan aparte;
// en producción no existe la excepción.
const syntheticFailures = [];

for (const [url, performances] of groups) {
  const requestStarted = Date.now();
  try {
    const page = await fetchPage(url, {
      timeoutMs: 20000,
      retries: 2,
      backoffMs: 600,
    });

    const extract = (html, finalUrl, verifiedAt, event) => {
      const provider = normalizeProvider(event.ticket_provider);
      const startDate = `${event.event_date}T${String(event.event_time).slice(0, 5)}`;
      const ticketealo = new URL(finalUrl).hostname.replace(/^www\./, '') === 'ticketealo.cl';
      const ticketData = ticketealo ? extractTicketealoCommercial(html, finalUrl, { date: event.event_date, time: String(event.event_time).slice(0, 5) }, verifiedAt) : null;
      let price = ticketData ?? extractPrice(html, finalUrl, {
        provider,
        startDate,
      });
      // Año inferido solo si la ficha no redirige a otro producto: el enlace
      // publicado es parte de la identidad de la función.
      const availability = ticketData ?? extractAvailability(html, {
        provider,
        startDate,
        checkedAt: verifiedAt,
        inferYear: redirectVerdict(event, finalUrl).verdict === 'same',
      });
      if (provider === "Comedy Pass") price = protectComedyPassPublishedPrice(price, availability);
      return { provider, startDate, price, availability };
    };
    const previousOf = (event) => {
      const status = event.availability_status ?? (event.sold_out ? "sold_out" : "unknown");
      return {
        priceFrom: event.price_from,
        priceCurrency: event.price_from === null ? null : "CLP",
        availabilityStatus: status,
        availabilityVerifiedAt: status === "unknown" ? null : event.availability_verified_at ?? event.source_checked_at,
      };
    };

    const firstPass = performances.map((event) => {
      const first = extract(page.html, page.finalUrl, page.verifiedAt, event);
      const decision = decideRestock({ previousStatus: previousOf(event).availabilityStatus, first: first.availability, startDate: first.startDate });
      return { event, first, decision };
    });
    // Evidencia menos concluyente: una segunda verificación independiente de
    // la misma página, separada en el tiempo. Un fallo o una señal desconocida
    // no confirma la reposición.
    let secondPage = null;
    let secondError = null;
    if (firstPass.some((item) => item.decision.action === "needs_second_check")) {
      await new Promise((resolve) => setTimeout(resolve, restockRecheckMs));
      try {
        secondPage = await fetchPage(url, { timeoutMs: 20000, retries: 2, backoffMs: 600 });
      } catch (error) {
        secondError = error.message;
      }
    }

    for (const { event, first, decision: firstDecision } of firstPass) {
      let decision = firstDecision;
      if (decision.action === "needs_second_check") {
        const second = secondPage
          ? extract(secondPage.html, secondPage.finalUrl, secondPage.verifiedAt, event).availability
          : { availabilityStatus: "unknown", availabilityCheckedAt: new Date().toISOString() };
        decision = decideRestock({ previousStatus: "sold_out", first: first.availability, second, startDate: first.startDate });
      }
      const availability = observationForSubmission(first.availability, decision);
      const previous = previousOf(event);
      const effective = mergeCommercialObservation(previous, {
        ...first.price,
        ...availability,
      });

      observations.push({
        eventId: event.id,
        provider: first.provider,
        eventDate: event.event_date,
        eventTime: String(event.event_time).slice(0, 5),
        sourceUrl: url,
        requestDurationMs: Date.now() - requestStarted,
        observed: { ...first.price, ...availability },
        restock: decision.action === "not_applicable" ? null : { ...decision, secondCheckError: secondError },
        effective,
      });
    }
  } catch (requestError) {
    const attemptedAt = new Date().toISOString();

    for (const event of performances) {
      const effective = mergeCommercialObservation(
        {
          priceFrom: event.price_from,
          priceCurrency: event.price_from === null ? null : "CLP",
          availabilityStatus: event.availability_status ?? (event.sold_out ? "sold_out" : "unknown"),
          availabilityVerifiedAt: (event.availability_status ?? (event.sold_out ? "sold_out" : "unknown")) === "unknown" ? null : event.availability_verified_at ?? event.source_checked_at,
        },
        {
          priceFrom: null,
          availabilityStatus: "unknown",
          availabilityCheckedAt: attemptedAt,
        }
      );

      observations.push({
        eventId: event.id,
        provider: normalizeProvider(event.ticket_provider),
        eventDate: event.event_date,
        eventTime: String(event.event_time).slice(0, 5),
        sourceUrl: url,
        requestDurationMs: Date.now() - requestStarted,
        observed: {
          priceFrom: null,
          availabilityStatus: "unknown",
          availabilityCheckedAt: attemptedAt,
        },
        effective,
      });
    }

    (isSyntheticFixture(url, supabaseUrl) ? syntheticFailures : failures).push({
      sourceUrl: url,
      reason: requestError.message,
      attemptedAt,
      affectedPerformances: performances.length,
    });
  }

  await new Promise((resolve) => setTimeout(resolve, 350));
}

const output = {
  generatedAt: new Date().toISOString(),
  startedAt: verificationStartedAt.toISOString(),
  durationMs: Date.now() - verificationStartedAt.getTime(),
  todayChile,
  upcomingHours: upcomingHours > 0 ? upcomingHours : null,
  mode: "dry-run",
  writesPerformed: 0,
  summary: {
    eventsRead: data?.length ?? 0,
    eventsWithTicketUrl: events.length,
    uniquePagesFetched: groups.size,
    confirmedAvailable: observations.filter(
      (item) => item.observed.availabilityStatus === "available"
    ).length,
    confirmedLimited: observations.filter(
      (item) => item.observed.availabilityStatus === "limited"
    ).length,
    confirmedSoldOut: observations.filter(
      (item) => item.observed.availabilityStatus === "sold_out"
    ).length,
    unknown: observations.filter(
      (item) => item.observed.availabilityStatus === "unknown"
    ).length,
    pricesObserved: observations.filter(
      (item) => item.observed.priceFrom !== null
    ).length,
    restocked: observations.filter(
      (item) => item.effective.availabilityTransition === "restocked"
    ).length,
    restockWithheld: observations.filter(
      (item) => item.restock && item.restock.action !== "restock"
    ).length,
    finishedSkipped,
    failures: failures.length,
    syntheticFixtureFailures: syntheticFailures.length,
  },
  observations,
  failures,
  syntheticFailures,
};

await writeFile(
  new URL("../data/commercial-verification.json", import.meta.url),
  JSON.stringify(output, null, 2) + "\n",
  "utf8"
);

console.log("\n=== RADARRISAS COMMERCIAL VERIFICATION ===\n");
console.table(output.summary);
console.log("Modo dry-run: Supabase no fue modificado.");
