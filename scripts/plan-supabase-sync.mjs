import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sourceRecordIdentity } from "./lib/source-record-identity.mjs";
import { planIdentity, previousLinkVariants, venueCatalogue } from "./lib/performance-identity.mjs";
import { transitionAction } from "./lib/source-identity-transition.mjs";
import {
  eventIdentity,
  normalizePrice,
} from "./lib/event-normalization.mjs";

const dataUrl = new URL("../data/", import.meta.url);
const feed = JSON.parse(
  await readFile(new URL("unified-review-feed.json", dataUrl), "utf8")
);
const normalized = JSON.parse(
  await readFile(new URL("normalized-candidates.json", dataUrl), "utf8")
);

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error("Faltan las variables públicas de Supabase.");
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const published = [];
const pageSize = 500;

for (let from = 0; ; from += pageSize) {
  const { data, error } = await supabase
    .from("events")
    .select(
      "id,event_date,event_time,comedian,venue,venue_address,comuna,ticket_url,price_from,sold_out,source_checked_at"
    )
    .eq("verified", true)
    .is("archived_at", null)
    .order("id")
    .range(from, from + pageSize - 1);

  if (error) throw new Error(`Supabase: ${error.message}`);
  published.push(...(data ?? []));
  if ((data ?? []).length < pageSize) break;
}

const publishedByIdentity = new Map(
  published
    .map((event) => [eventIdentity(event), event])
    .filter(([identity]) => identity)
);

const candidateActions = [];
// Recintos conocidos: cartelera publicada y lo observado en esta misma corrida.
const catalogue = venueCatalogue([...published, ...(normalized.candidates ?? []), ...(normalized.needsVerification ?? [])]);

for (const candidate of normalized.needsVerification ?? []) {
  if (candidate.region_status !== "rm" || !candidate.source_url || !candidate.original_title) continue;
  const transitioned = transitionAction(candidate, { incomplete: true });
  if (transitioned) { candidateActions.push(transitioned); continue; }
  if (candidate.source_id_verified) {
    const source = sourceRecordIdentity(candidate);
    if (!source) throw new Error('Identidad de origen verificada inválida');
    candidateActions.push({ action: 'source_incomplete_history_check_required', idempotencyKey: `${source.originKey}|${source.performanceKey ?? 'incomplete'}`, candidate });
    continue;
  }
  if (planIdentity(candidate, published, catalogue, candidateActions)) continue;
  const identity = eventIdentity(candidate) ?? `incomplete|${createHash("sha256").update([candidate.source_url, candidate.event_date ?? "", candidate.event_time ?? ""].join("|")).digest("hex")}`;
  candidateActions.push({ action: "incomplete_history_check_required", idempotencyKey: identity, candidate });
}

for (const candidate of normalized.candidates ?? []) {
  const transitioned = transitionAction(candidate);
  if (transitioned) { candidateActions.push(transitioned); continue; }
  if (candidate.source_id_verified) {
    const source = sourceRecordIdentity(candidate);
    if (!source) throw new Error('Identidad de origen verificada inválida');
    candidateActions.push({ action: 'source_history_check_required', idempotencyKey: `${source.originKey}|${source.performanceKey ?? 'incomplete'}`, candidate });
    continue;
  }
  const identity = eventIdentity(candidate);

  // Función ya publicada con otro enlace: se omite solo si la coincidencia es única y segura;
  // cualquier duda queda anotada para revisión editorial.
  if (identity && !publishedByIdentity.has(identity) && planIdentity(candidate, published, catalogue, candidateActions)) continue;

  if (!identity) {
    candidateActions.push({
      action: "blocked",
      reason: "identity_incomplete",
      candidate,
    });
    continue;
  }

  // Ninguna fuente decide identidad histórica por URL pública únicamente.
  candidateActions.push({ action: "history_check_required", idempotencyKey: identity, candidate });
}

// Para que la ingesta pregunte por el enlace anterior antes de crear un pendiente repetido.
for (const action of candidateActions) {
  if (action.action === "history_check_required" || action.action === "incomplete_history_check_required") {
    action.previousLinks = previousLinkVariants(action.candidate, catalogue);
  }
}

const commercialUpdates = [];
const historyObservations = [];

for (const observation of feed.events ?? []) {
  if (['Club San Miguel', 'Ticketealo', 'Palermo Teatro Bar'].includes(observation.source)) continue; // Verificación comercial independiente requerida.
  // Una hipótesis de fecha no debe asociar datos comerciales a un evento publicado.
  if (observation.dateStatus === "inferred") continue;
  const identity = eventIdentity(observation);
  const existing = identity ? publishedByIdentity.get(identity) : null;
  if (!existing) continue;

  const changes = {};
  const observedPrice = normalizePrice(observation.priceFrom);
  const status = observation.availabilityStatus ?? "unknown";
  const confirmedAvailability = ["available", "limited", "sold_out"].includes(status);
  const attemptedAt = observation.availabilityCheckedAt ?? feed.generatedAt;
  const transition =
    existing.sold_out && ["available", "limited"].includes(status)
      ? "restocked"
      : null;

  if (observedPrice !== null && observedPrice !== existing.price_from) {
    changes.price_from = observedPrice;
  }

  if (confirmedAvailability) {
    changes.availability_status = status;
    changes.availability_source = observation.availabilitySource ?? null;
    changes.availability_evidence = observation.availabilityEvidence ?? [];
    changes.availability_verified_at = observation.availabilityVerifiedAt;
    changes.sold_out = status === "sold_out";

  }

  if (attemptedAt) changes.availability_last_attempt_at = attemptedAt;

  const successfulCheck =
    observation.availabilityVerifiedAt ??
    (observedPrice !== null ? observation.availabilityCheckedAt : null);

  if (successfulCheck) changes.source_checked_at = successfulCheck;

  if (Object.keys(changes).length > 0) {
    commercialUpdates.push({
      action: "update_commercial_fields",
      eventId: existing.id,
      idempotencyKey: identity,
      transition,
      changes,
    });
  }

  const observationKey = createHash("sha256")
    .update(
      [existing.id, attemptedAt, observation.source, status, observedPrice].join("|")
    )
    .digest("hex");

  historyObservations.push({
    action: "record_commercial_observation",
    observationKey,
    eventId: existing.id,
    provider: observation.source,
    sourceUrl: observation.url,
    priceFrom: observedPrice,
    priceCurrency: observation.priceCurrency ?? null,
    availabilityStatus: status,
    availabilitySource: observation.availabilitySource ?? null,
    availabilityEvidence: observation.availabilityEvidence ?? [],
    attemptedAt,
    verifiedAt: observation.availabilityVerifiedAt ?? null,
  });
}

const output = {
  generatedAt: new Date().toISOString(),
  mode: "dry-run",
  writesPerformed: 0,
  summary: {
    publishedRead: published.length,
    candidatesPending: candidateActions.filter(
      (item) => item.action === "candidate_pending"
    ).length,
    candidatesNeedHistory: candidateActions.filter(
      (item) => item.action === 'history_check_required' || item.action.endsWith('_history_check_required')
    ).length,
    candidatesSkipped: candidateActions.filter(
      (item) => item.action === "skip_existing_published"
    ).length,
    candidatesBlocked: candidateActions.filter(
      (item) => item.action === "blocked"
    ).length,
    commercialUpdates: commercialUpdates.length,
    historyObservations: historyObservations.length,
    restocks: commercialUpdates.filter(
      (item) => item.transition === "restocked"
    ).length,
  },
  candidateActions,
  commercialUpdates,
  historyObservations,
};

await writeFile(
  new URL("supabase-sync-plan.json", dataUrl),
  JSON.stringify(output, null, 2) + "\n",
  "utf8"
);

console.log("\n=== RADARRISAS SUPABASE SYNC ===\n");
console.table(output.summary);
console.log("Modo dry-run: no se ejecutaron escrituras ni RPC.");
