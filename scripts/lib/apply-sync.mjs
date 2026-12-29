import { classifyBeforeIngest as defaultClassifyBeforeIngest } from "./history-gate.mjs";
import { classifySourceBeforeIngest as defaultClassifySourceBeforeIngest } from "./source-history-gate.mjs";
import { assertOnlyC2, c2SyntheticMode, isExactC2Candidate } from "./c2-synthetic.mjs";
import { classifyRpcResult, decideOutcome, isSecurityViolation, resolveTolerance } from "./ingest-outcome.mjs";

// Núcleo de apply-supabase-sync.mjs con dependencias inyectables (pruebas sin red).
// Cada registro se procesa en su propia RPC idempotente; un fallo o una retención
// no deshace los demás. Una violación de seguridad o una retención de motivo
// desconocido (o sobre el máximo) detiene el bucle de inmediato.
export async function applySync({ plan, writeEnabled, env = process.env, deps }) {
  const { callRpc, candidateRpcPayload, observationRpcPayload } = deps;
  const classifyBeforeIngest = deps.classifyBeforeIngest ?? defaultClassifyBeforeIngest;
  const classifySourceBeforeIngest = deps.classifySourceBeforeIngest ?? defaultClassifySourceBeforeIngest;
  const c2 = c2SyntheticMode(env);
  // Synthetic staging runs may only ingest the exact fixture and never apply
  // commercial observations; anything else aborts before the first RPC.
  if (c2) {
    assertOnlyC2((plan.candidateActions ?? []).map((action) => action.candidate), isExactC2Candidate, 'plan de ingesta');
    if (env.RADARRISAS_CANDIDATES_ONLY !== 'true') throw new Error('Modo sintético C.2: se requiere RADARRISAS_CANDIDATES_ONLY=true');
  }
  const tolerance = resolveTolerance(env, { writeEnabled, c2Synthetic: c2 });

  const results = [];
  const errors = [];
  const retained = [];
  const violations = [];
  const state = { halted: null };
  // v1.0.1: guarda título original e ID de producto en columnas propias. Apagado
  // hasta que la base tenga 202612240001; sin la variable no hay llamadas nuevas.
  const structuredIds = env.RADARRISAS_STRUCTURED_IDS === 'true';
  const candidatesByKey = new Map((plan.candidateActions ?? []).map((action) => [action.idempotencyKey, action.candidate]));
  const historicalStatuses = ['archived_or_review', 'approved_or_review', 'rejected_or_review', 'existing_or_review'];

  async function queueWeakReview(action, incomplete) {
    const candidate = action.candidate;
    const originalTitle = candidate.original_title ?? candidate.editorial_notes?.match(/^T[ií]tulo original:\s*([^;]+)/i)?.[1] ?? candidate.show ?? candidate.comedian;
    return execute('weak_identity_review', action.idempotencyKey, 'radarrisas_queue_weak_identity_v1', {
      p_candidate: { ...candidate, idempotency_key: action.idempotencyKey, original_title: originalTitle },
      p_incomplete: incomplete,
    });
  }

  /** Pregunta (sin escribir) si el registro ya existe bajo su enlace anterior. */
  async function knownUnderPreviousLink(action) {
    for (const url of action.previousLinks ?? []) {
      const probe = await callRpc('radarrisas_classify_candidate_history_v2', { p_candidate: { ...action.candidate, ticket_url: url, source_url: url } });
      // Un registro solo archivado no bloquea: puede ser una reposición.
      if (probe?.status === 'archived_or_review' || !historicalStatuses.includes(probe?.status)) continue;
      results.push({ kind: 'candidate', key: action.idempotencyKey, status: 'existing_under_previous_link', previousLink: url, historyClassification: probe.status });
      return true;
    }
    return false;
  }

  async function execute(kind, key, rpc, requestBody, candidate = null) {
    if (!writeEnabled) {
      results.push({ kind, key, status: "dry_run" });
      return;
    }
    let result;
    try {
      result = await callRpc(rpc, requestBody);
    } catch (error) {
      handleFailure(kind, key, error);
      return;
    }
    const verdict = classifyRpcResult(result, tolerance);
    if (verdict.class === 'processed') {
      results.push({ kind, key, status: "completed", result });
      const source = candidatesByKey.get(key);
      if (structuredIds && result?.status === 'inserted' && result.id && (source?.original_title || source?.source_product_id)) {
        try {
          await callRpc('radarrisas_set_candidate_identifiers_v1', { p_candidate_id: result.id, p_fields: { original_title: source.original_title ?? null, source_product_id: source.source_product_id ?? null } });
        } catch (error) {
          handleFailure('candidate_identifiers', key, error);
        }
      }
    } else if (verdict.class === 'retained') {
      // Retención preventiva: la RPC no escribió nada. Se conserva el motivo que ella misma devolvió.
      retained.push({
        kind, key, status: verdict.status, reason: verdict.reason,
        source_namespace: candidate?.source_namespace ?? null, source_record_id: candidate?.source_id ?? null,
        ticket_provider: candidate?.ticket_provider ?? null, event_date: candidate?.event_date ?? null, event_time: candidate?.event_time ?? null,
        detectedAt: new Date().toISOString(),
      });
      if (retained.length > tolerance.max) {
        state.halted = { class: 'retention_limit', kind, key, message: `Se superó el máximo de retenciones (${tolerance.max})` };
      }
    } else if (verdict.class === 'unknown_retention') {
      state.halted = { class: 'unknown_retention', kind, key, message: `Retención con motivo desconocido o ausente: ${verdict.reason ?? 'sin motivo'}` };
      errors.push({ kind, key, message: state.halted.message, ...(verdict.reason ? { reason: verdict.reason } : {}) });
    } else {
      // Mismo mensaje que antes; el motivo se añade aparte.
      errors.push({ kind, key, message: `La RPC retuvo el registro: ${verdict.status}`, ...(verdict.reason ? { reason: verdict.reason } : {}) });
    }
  }

  function handleFailure(kind, key, error) {
    // Solo en el modo nuevo (sombra + D5); fuera de él, el comportamiento anterior: error y continuar.
    if (tolerance.enabled && isSecurityViolation(error)) {
      violations.push({ kind, key, message: String(error.message).slice(0, 300) });
      state.halted = { class: 'security_violation', kind, key, message: String(error.message).slice(0, 300) };
      return;
    }
    errors.push({ kind, key, message: error.message });
  }

  for (const action of plan.candidateActions ?? []) {
    if (state.halted) break;
    if (process.env.RADARRISAS_SOURCE_ONLY && action.candidate?.ticket_provider !== process.env.RADARRISAS_SOURCE_ONLY) continue;
    if (process.env.RADARRISAS_INCOMPLETE_ONLY === "true" && (action.action !== "incomplete_history_check_required" || action.candidate.ticket_provider !== "Comedy Pass")) continue;
    if (['source_history_check_required', 'source_incomplete_history_check_required'].includes(action.action)) {
      if (!writeEnabled) {
        results.push({ kind: 'source_candidate', key: action.idempotencyKey, status: 'dry_run_history_check' });
        continue;
      }
      try {
        const classification = await classifySourceBeforeIngest(action.candidate, callRpc);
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
        await execute('source_candidate', action.idempotencyKey, rpc, { p_candidate: candidate, p_incomplete: action.action === 'source_incomplete_history_check_required' }, action.candidate);
        const recorded = results.at(-1);
        if (recorded?.key === action.idempotencyKey) recorded.historyClassification = classification;
      } catch (error) {
        handleFailure('candidate_history', action.idempotencyKey, error);
      }
      continue;
    }
    if (action.action === "incomplete_history_check_required") {
      if (!writeEnabled) {
        results.push({ kind: "incomplete_candidate", key: action.idempotencyKey, status: "dry_run_history_check" });
        continue;
      }
      try {
        const classification = await callRpc("radarrisas_classify_candidate_history_v2", { p_candidate: action.candidate });
        const status = classification?.status;
        if (historicalStatuses.includes(status)) {
          await queueWeakReview(action, true);
          if (results.at(-1)?.key === action.idempotencyKey) results.at(-1).historyClassification = status;
          continue;
        }
        if (!["review_required", "possible_match"].includes(status)) throw new Error("Clasificación histórica no reconocida");
        if (await knownUnderPreviousLink(action)) continue;
        const candidate = { ...action.candidate, editorial_notes: `${action.candidate.editorial_notes ?? ""}; Pendiente: ${(action.candidate.issues ?? []).join(", ")}; Historia: ${status}` };
        await execute("incomplete_candidate", action.idempotencyKey, "radarrisas_ingest_incomplete_candidate_v1", { p_candidate: candidateRpcPayload({ ...action, candidate }) });
        if (results.at(-1)?.key === action.idempotencyKey) results.at(-1).historyClassification = status;
      } catch (error) {
        handleFailure("candidate_history", action.idempotencyKey, error);
      }
      continue;
    }
    if (action.action === "history_check_required") {
      if (!writeEnabled) {
        results.push({ kind: "candidate", key: action.idempotencyKey, status: "dry_run_history_check" });
        continue;
      }
      try {
        const history = await callRpc('radarrisas_classify_candidate_history_v2', { p_candidate: action.candidate });
        if (historicalStatuses.includes(history?.status)) {
          await queueWeakReview(action, false);
          if (results.at(-1)?.key === action.idempotencyKey) results.at(-1).historyClassification = history.status;
          continue;
        }
        if (await knownUnderPreviousLink(action)) continue;
        const candidate = await classifyBeforeIngest(action.candidate, async () => history);
        await execute("candidate", action.idempotencyKey, "radarrisas_ingest_candidate_v1", { p_candidate: candidateRpcPayload({ ...action, candidate }) });
        if (results.at(-1)?.key === action.idempotencyKey) results.at(-1).historyClassification = history.status;
      } catch (error) {
        handleFailure("candidate_history", action.idempotencyKey, error);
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

  for (const observation of env.RADARRISAS_CANDIDATES_ONLY === "true" ? [] : plan.historyObservations ?? []) {
    if (state.halted) break;
    await execute(
      "commercial_observation",
      observation.observationKey,
      "radarrisas_apply_commercial_observation_v1",
      { p_observation: observationRpcPayload(observation) }
    );
  }

  // Vigencia: anota que la fuente sigue mostrando candidatos ya conocidos, sin escribir sobre ellos.
  // Apagado hasta que la base tenga 202612260001. Si falla se anota y la ingesta sigue siendo válida.
  if (env.RADARRISAS_RECORD_SIGHTINGS === 'true' && writeEnabled && !c2 && !state.halted) {
    const items = (plan.candidateActions ?? []).filter((action) => action.action !== 'blocked').map((action) => action.candidate);
    for (let from = 0; from < items.length; from += 500) {
      try {
        const result = await callRpc('radarrisas_record_sightings_v1', { p_items: items.slice(from, from + 500) });
        results.push({ kind: 'sightings', key: `sightings:${from}`, status: 'completed', result });
      } catch (error) {
        results.push({ kind: 'sightings', key: `sightings:${from}`, status: 'failed', message: String(error.message).slice(0, 300) });
      }
    }
  }

  // Con el mismo interruptor: estados de función y destino de los enlaces de venta (202612260002).
  if (env.RADARRISAS_RECORD_SIGHTINGS === 'true' && writeEnabled && !c2 && !state.halted && (deps.performanceStatuses || deps.redirectChecks)) {
    try {
      const urls = (plan.candidateActions ?? []).filter((action) => action.action !== 'blocked').map((action) => action.candidate.ticket_url);
      const statuses = deps.performanceStatuses ?? [];
      const links = deps.redirectChecks ? await deps.redirectChecks(urls) : [];
      const result = await callRpc('radarrisas_record_source_checks_v1', { p_checks: { statuses: statuses.slice(0, 1000), links: links.slice(0, 500) } });
      results.push({ kind: 'source_checks', key: 'source_checks', status: 'completed', result });
    } catch (error) {
      results.push({ kind: 'source_checks', key: 'source_checks', status: 'failed', message: String(error.message).slice(0, 300) });
    }
  }

  // Publicación automática en sombra: solo registra qué se habría publicado.
  // Es informativa: si falla se anota, pero no invalida la ingesta ya hecha.
  if (env.RADARRISAS_SHADOW_PUBLISH === 'true' && writeEnabled && !state.halted) {
    try {
      const result = await callRpc('radarrisas_shadow_evaluate_v1', {});
      results.push({ kind: 'shadow_evaluation', key: 'shadow_evaluation', status: 'completed', result });
    } catch (error) {
      results.push({ kind: 'shadow_evaluation', key: 'shadow_evaluation', status: 'failed', message: String(error.message).slice(0, 300) });
    }
  }

  const { outcome, exitCode } = decideOutcome({ errors, retained, halted: state.halted });
  const legacySummary = {
    planned: results.length + errors.length,
    completed: results.filter((item) => item.status === "completed").length,
    dryRun: results.filter((item) => item.status.startsWith("dry_run")).length,
    errors: errors.length,
  };
  // Sin el modo nuevo el informe conserva exactamente su forma anterior.
  const report = tolerance.enabled
    ? {
        generatedAt: new Date().toISOString(),
        mode: writeEnabled ? "write" : "dry-run",
        writesEnabled: writeEnabled,
        outcome,
        maxRetentions: tolerance.max,
        summary: { ...legacySummary, planned: legacySummary.planned + retained.length, retained: retained.length, violations: violations.length },
        results,
        errors,
        retained,
        violations,
        ...(state.halted ? { halted: state.halted } : {}),
      }
    : {
        generatedAt: new Date().toISOString(),
        mode: writeEnabled ? "write" : "dry-run",
        writesEnabled: writeEnabled,
        summary: legacySummary,
        results,
        errors,
      };
  return { report, exitCode };
}
