import { readFile, writeFile } from "node:fs/promises";
import { classifyBeforeIngest } from "./lib/history-gate.mjs";
import { classifySourceBeforeIngest } from "./lib/source-history-gate.mjs";
import {
  automationWritesEnabled,
  callAutomationRpc,
  candidateRpcPayload,
  observationRpcPayload,
} from "./lib/supabase-automation.mjs";
import { assertOnlyC2, c2SyntheticMode, isExactC2Candidate } from "./lib/c2-synthetic.mjs";

const dataUrl = new URL("../data/", import.meta.url);
const plan = JSON.parse(
  await readFile(new URL("supabase-sync-plan.json", dataUrl), "utf8")
);
const writeEnabled = automationWritesEnabled();
// Synthetic staging runs may only ingest the exact fixture and never apply
// commercial observations; anything else aborts before the first RPC.
if (c2SyntheticMode()) {
  assertOnlyC2((plan.candidateActions ?? []).map((action) => action.candidate), isExactC2Candidate, 'plan de ingesta');
  if (process.env.RADARRISAS_CANDIDATES_ONLY !== 'true') throw new Error('Modo sintético C.2: se requiere RADARRISAS_CANDIDATES_ONLY=true');
}
const results = [];
const errors = [];
const historicalStatuses = ['archived_or_review', 'approved_or_review', 'rejected_or_review', 'existing_or_review'];

async function queueWeakReview(action, incomplete) {
  const candidate = action.candidate;
  const originalTitle = candidate.original_title ?? candidate.editorial_notes?.match(/^T[ií]tulo original:\s*([^;]+)/i)?.[1] ?? candidate.show ?? candidate.comedian;
  return execute('weak_identity_review', action.idempotencyKey, 'radarrisas_queue_weak_identity_v1', {
    p_candidate: { ...candidate, idempotency_key: action.idempotencyKey, original_title: originalTitle },
    p_incomplete: incomplete,
  });
}

async function execute(kind, key, rpc, body) {
  if (!writeEnabled) {
    results.push({ kind, key, status: "dry_run" });
    return;
  }

  try {
    const result = await callAutomationRpc(rpc, body);
    if (['conflict', 'conflict_review', 'history_review_required', 'identity_review_required'].includes(result?.status)) {
      throw new Error(`La RPC retuvo el registro: ${result.status}`);
    }
    results.push({ kind, key, status: "completed", result });
  } catch (error) {
    errors.push({ kind, key, message: error.message });
  }
}

for (const action of plan.candidateActions ?? []) {
  if (process.env.RADARRISAS_SOURCE_ONLY && action.candidate?.ticket_provider !== process.env.RADARRISAS_SOURCE_ONLY) continue;
  if (process.env.RADARRISAS_INCOMPLETE_ONLY === "true" && (action.action !== "incomplete_history_check_required" || action.candidate.ticket_provider !== "Comedy Pass")) continue;
  if (['source_history_check_required', 'source_incomplete_history_check_required'].includes(action.action)) {
    if (!writeEnabled) {
      results.push({ kind: 'source_candidate', key: action.idempotencyKey, status: 'dry_run_history_check' });
      continue;
    }
    try {
      const classification = await classifySourceBeforeIngest(action.candidate, callAutomationRpc);
      if (classification === 'historical_confirmed') {
        results.push({ kind: 'source_candidate', key: action.idempotencyKey, status: 'historical_confirmed' });
        continue;
      }
      if (classification === 'incomplete_source_record') {
        await queueWeakReview(action, action.action === 'source_incomplete_history_check_required');
        continue;
      }
      const issues = action.candidate.issues ?? [];
      const candidate = { ...action.candidate, editorial_notes: `${action.candidate.editorial_notes ?? ''}${issues.length ? `; Pendiente: ${issues.join(', ')}` : ''}; Historia: ${classification}` };
      // D5: solo la transición usa la v2 (reconoce la candidata heredada).
      const rpc = action.rpc === 'radarrisas_ingest_source_candidate_v2' ? action.rpc : 'radarrisas_ingest_source_candidate_v1';
      await execute('source_candidate', action.idempotencyKey, rpc, { p_candidate: candidate, p_incomplete: action.action === 'source_incomplete_history_check_required' });
      const recorded = results.at(-1);
      if (recorded?.key === action.idempotencyKey) recorded.historyClassification = classification;
    } catch (error) {
      errors.push({ kind: 'candidate_history', key: action.idempotencyKey, message: error.message });
    }
    continue;
  }
  if (action.action === "incomplete_history_check_required") {
    if (!writeEnabled) {
      results.push({ kind: "incomplete_candidate", key: action.idempotencyKey, status: "dry_run_history_check" });
      continue;
    }
    try {
      const classification = await callAutomationRpc("radarrisas_classify_candidate_history_v2", { p_candidate: action.candidate });
      const status = classification?.status;
      if (historicalStatuses.includes(status)) {
        await queueWeakReview(action, true);
        if (results.at(-1)?.key === action.idempotencyKey) results.at(-1).historyClassification = status;
        continue;
      }
      if (!["review_required", "possible_match"].includes(status)) throw new Error("Clasificación histórica no reconocida");
      const candidate = { ...action.candidate, editorial_notes: `${action.candidate.editorial_notes ?? ""}; Pendiente: ${(action.candidate.issues ?? []).join(", ")}; Historia: ${status}` };
      await execute("incomplete_candidate", action.idempotencyKey, "radarrisas_ingest_incomplete_candidate_v1", { p_candidate: candidateRpcPayload({ ...action, candidate }) });
      if (results.at(-1)?.key === action.idempotencyKey) results.at(-1).historyClassification = status;
    } catch (error) {
      errors.push({ kind: "candidate_history", key: action.idempotencyKey, message: error.message });
    }
    continue;
  }
  if (action.action === "history_check_required") {
    if (!writeEnabled) {
      results.push({ kind: "candidate", key: action.idempotencyKey, status: "dry_run_history_check" });
      continue;
    }
    try {
      const history = await callAutomationRpc('radarrisas_classify_candidate_history_v2', { p_candidate: action.candidate });
      if (historicalStatuses.includes(history?.status)) {
        await queueWeakReview(action, false);
        if (results.at(-1)?.key === action.idempotencyKey) results.at(-1).historyClassification = history.status;
        continue;
      }
      const candidate = await classifyBeforeIngest(action.candidate, async () => history);
      await execute("candidate", action.idempotencyKey, "radarrisas_ingest_candidate_v1", { p_candidate: candidateRpcPayload({ ...action, candidate }) });
      if (results.at(-1)?.key === action.idempotencyKey) results.at(-1).historyClassification = history.status;
    } catch (error) {
      errors.push({ kind: "candidate_history", key: action.idempotencyKey, message: error.message });
    }
    continue;
  }
  if (action.action !== "candidate_pending") continue;
  await execute(
    "candidate",
    action.idempotencyKey,
    "radarrisas_ingest_candidate_v1",
    { p_candidate: candidateRpcPayload(action) }
  );
}

for (const observation of process.env.RADARRISAS_CANDIDATES_ONLY === "true" ? [] : plan.historyObservations ?? []) {
  await execute(
    "commercial_observation",
    observation.observationKey,
    "radarrisas_apply_commercial_observation_v1",
    { p_observation: observationRpcPayload(observation) }
  );
}

const report = {
  generatedAt: new Date().toISOString(),
  mode: writeEnabled ? "write" : "dry-run",
  writesEnabled: writeEnabled,
  summary: {
    planned: results.length + errors.length,
    completed: results.filter((item) => item.status === "completed").length,
    dryRun: results.filter((item) => item.status.startsWith("dry_run")).length,
    errors: errors.length,
  },
  results,
  errors,
};

await writeFile(
  new URL("supabase-sync-result.json", dataUrl),
  `${JSON.stringify(report, null, 2)}\n`,
  "utf8"
);

console.table(report.summary);
console.log(`Modo: ${report.mode}.`);

if (errors.length > 0) {
  process.exitCode = 1;
}
