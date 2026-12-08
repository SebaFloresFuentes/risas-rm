// Modo sombra de la publicación automática: diagnóstico SIN capacidad de
// publicación. Trabaja solo con archivos locales (instantáneas de solo lectura
// obtenidas por el propietario); no conecta con ninguna base ni servicio.
//
//   node scripts/shadow-mode-report.mjs predict <instantanea.json> <diario.json>
//   node scripts/shadow-mode-report.mjs compare <diario.json> <instantanea-posterior.json>
//   node scripts/shadow-mode-report.mjs daily <diario.json> <summary-lote.json|-> <metricas.json>
//   node scripts/shadow-mode-report.mjs sample <diario.json> <n> <muestra.json>
//
// predict: para cada candidata pendiente evalúa HYBRID y EXTENDED con el
//   evaluador compartido (evaluateInformational, con paridad validada frente a
//   radarrisas_diagnose_informational_v1) y registra la decisión que el motor
//   HABRÍA tomado. Nunca autoriza ni publica.
// compare: cruza las predicciones con la decisión editorial posterior de cada
//   candidata. Falso positivo = el motor habría publicado y el editor rechazó o
//   marcó duplicado. Es el criterio de aceptación del período de 7 días.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { evaluateInformational } from './lib/informational-eligibility.mjs';

const MODES = ['HYBRID', 'EXTENDED'];

export function predict(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.rows) || !snapshot.evaluatedAt) throw new Error('Instantánea inválida');
  const now = new Date(snapshot.evaluatedAt);
  if (!Number.isFinite(now.getTime())) throw new Error('Instante inválido');
  const predictions = [];
  for (const row of snapshot.rows) {
    if (row.candidate?.review_status !== 'pending') continue;
    const verification = row.verification ? { ...row.verification, yearEvidence: row.year_evidence ?? null } : null;
    for (const mode of MODES) {
      const r = evaluateInformational({ candidate: row.candidate, observation: row.observation ?? null, verification,
        identity: row.context?.identity ?? 'unknown', history: row.context?.history ?? 'unknown', now, mode });
      predictions.push({ candidateId: row.candidate.id, source: row.candidate.ticket_provider ?? null, mode,
        synthetic: /SYNTHETIC STAGING FIXTURE/i.test(row.candidate.editorial_notes ?? ''),
        wouldPublish: r.classification === 'eligible', classification: r.classification,
        reasons: r.reasons.map((x) => x.requirement), dateStatus: row.observation?.date_status ?? 'unknown',
        eventDate: row.candidate.event_date ?? null, eventTime: row.candidate.event_time ?? null });
    }
  }
  return { kind: 'radarrisas-shadow-journal', policy: 'diagnostico_sin_publicacion', evaluatedAt: now.toISOString(),
    project: snapshot.project ?? null, automatic: snapshot.automatic ?? null, snapshotSha256: createHash('sha256').update(JSON.stringify(snapshot.rows)).digest('hex'),
    pending: new Set(predictions.filter((p) => !p.synthetic).map((p) => p.candidateId)).size,
    syntheticExcluded: new Set(predictions.filter((p) => p.synthetic).map((p) => p.candidateId)).size, predictions,
    // Las fichas sintéticas de staging se registran pero no cuentan en las métricas.
    summary: Object.fromEntries(MODES.map((m) => [m, summarize(predictions.filter((p) => p.mode === m && !p.synthetic))])),
    // Motivos específicos por fuente y por estado de la fecha (solo reales).
    bySource: Object.fromEntries(MODES.map((m) => [m, groupBy(predictions.filter((p) => p.mode === m && !p.synthetic), 'source')])),
    byDateStatus: Object.fromEntries(MODES.map((m) => [m, groupBy(predictions.filter((p) => p.mode === m && !p.synthetic), 'dateStatus')])) };
}

function groupBy(list, key) {
  const groups = {};
  for (const p of list) (groups[p[key] ?? 'unknown'] ??= []).push(p);
  return Object.fromEntries(Object.entries(groups).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, summarize(v)]));
}

// Métricas diarias: elegibilidad, revisión, bloqueo (diario) y resultados y
// errores del verificador por lotes (summary.json del job shadow-verify).
export function daily(journal, batch = null) {
  if (journal?.kind !== 'radarrisas-shadow-journal') throw new Error('Diario inválido');
  if (batch && batch.kind !== 'radarrisas-independent-batch-summary') throw new Error('Resumen de lote inválido');
  const verifier = batch ? {
    runId: batch.runId, writeEnabled: batch.writeEnabled, ...batch.coverage,
    errors: (batch.statuses?.outcome_unknown ?? 0) + (batch.coverage?.notCompleted ?? 0),
    outcomeUnknown: batch.statuses?.outcome_unknown ?? 0, skipped: batch.skipped ?? {}, bySource: batch.bySource ?? {}, byDateStatus: batch.byDateStatus ?? {},
  } : null;
  return { kind: 'radarrisas-shadow-daily', evaluatedAt: journal.evaluatedAt, snapshotSha256: journal.snapshotSha256,
    pending: journal.pending, syntheticExcluded: journal.syntheticExcluded,
    modes: Object.fromEntries(MODES.map((m) => [m, { ...journal.summary[m], bySource: journal.bySource?.[m] ?? {}, byDateStatus: journal.byDateStatus?.[m] ?? {} }])),
    verifier, verifierMissing: !batch,
    // Decisiones del motor en la base (deben quedar iguales a la línea base del día 0).
    automatic: journal.automatic ?? null };
}

// Muestra editorial representativa y determinista (semilla: huella de la
// instantánea). Incluye TODAS las que algún modo habría publicado y, del
// resto, un reparto por fuente y clasificación HYBRID. Solo identificadores:
// el editor decide sin ver las predicciones.
export function sample(journal, n) {
  if (journal?.kind !== 'radarrisas-shadow-journal' || !Number.isInteger(n) || n < 1 || n > 500) throw new Error('Entradas inválidas');
  const byId = new Map();
  for (const p of journal.predictions.filter((x) => !x.synthetic)) {
    const e = byId.get(p.candidateId) ?? { candidateId: p.candidateId, source: p.source, eventDate: p.eventDate, eventTime: p.eventTime, wouldPublishAny: false, hybrid: null };
    e.wouldPublishAny ||= p.wouldPublish; if (p.mode === 'HYBRID') e.hybrid = p.classification; byId.set(p.candidateId, e);
  }
  const rank = (id) => createHash('sha256').update(`${journal.snapshotSha256}:${id}`).digest('hex');
  const all = [...byId.values()].sort((a, b) => rank(a.candidateId).localeCompare(rank(b.candidateId)));
  const chosen = all.filter((e) => e.wouldPublishAny);
  const strata = new Map();
  for (const e of all.filter((x) => !x.wouldPublishAny)) (strata.get(`${e.source}|${e.hybrid}`) ?? strata.set(`${e.source}|${e.hybrid}`, []).get(`${e.source}|${e.hybrid}`)).push(e);
  const queues = [...strata.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
  for (let i = 0; chosen.length < Math.max(n, chosen.length) && queues.some((q) => q.length); i++) {
    const q = queues[i % queues.length]; if (q.length) chosen.push(q.shift());
  }
  return { kind: 'radarrisas-shadow-sample', evaluatedAt: journal.evaluatedAt, snapshotSha256: journal.snapshotSha256, size: chosen.length,
    mandatoryWouldPublish: chosen.filter((e) => e.wouldPublishAny).length, decidedAt: null,
    candidates: chosen.map((e) => ({ candidateId: e.candidateId, source: e.source, eventDate: e.eventDate ?? null, eventTime: e.eventTime ?? null, decision: null })) };
}

function summarize(list) {
  const s = { evaluated: list.length, wouldPublish: 0, review: 0, blocked: 0, reasons: {} };
  for (const p of list) {
    if (p.wouldPublish) s.wouldPublish++; else s[p.classification]++;
    for (const r of p.reasons) s.reasons[r] = (s.reasons[r] ?? 0) + 1;
  }
  return s;
}

// En staging las guardas B.3 impiden aprobar candidatas reales: la decisión
// editorial de la muestra se registra aparte (sample.json con `decision`
// rellenada por el editor sin ver las predicciones) y se compara igual.
const DECISIONS = new Set(['approved', 'rejected', 'duplicate', 'pending']);
export function verdictRows(sampleWithDecisions) {
  if (sampleWithDecisions?.kind !== 'radarrisas-shadow-sample' || !Array.isArray(sampleWithDecisions.candidates)) throw new Error('Muestra inválida');
  return { evaluatedAt: sampleWithDecisions.decidedAt ?? null, rows: sampleWithDecisions.candidates.filter((c) => c.decision != null).map((c) => {
    if (!DECISIONS.has(c.decision)) throw new Error(`Decisión editorial inválida: ${c.decision}`);
    return { candidate: { id: c.candidateId, review_status: c.decision } };
  }) };
}

export function compare(journal, laterInput) {
  const later = laterInput?.kind === 'radarrisas-shadow-sample' ? verdictRows(laterInput) : laterInput;
  if (journal?.kind !== 'radarrisas-shadow-journal' || !Array.isArray(later?.rows)) throw new Error('Entradas inválidas');
  const status = new Map(later.rows.map((r) => [r.candidate.id, r.candidate.review_status]));
  const out = {};
  for (const mode of MODES) {
    const s = { wouldPublish: 0, falsePositives: [], confirmedByEditor: 0, stillPending: 0, missing: 0,
      notPublishedButApproved: [] };
    for (const p of journal.predictions.filter((x) => x.mode === mode && !x.synthetic)) {
      const st = status.get(p.candidateId);
      if (st === undefined) { s.missing++; continue; }
      if (p.wouldPublish) {
        s.wouldPublish++;
        if (st === 'rejected' || st === 'duplicate') s.falsePositives.push({ candidateId: p.candidateId, editor: st });
        else if (st === 'approved') s.confirmedByEditor++;
        else s.stillPending++;
      } else if (st === 'approved') s.notPublishedButApproved.push({ candidateId: p.candidateId, reasons: p.reasons });
    }
    const bySource = {};
    for (const p of journal.predictions.filter((x) => x.mode === mode && !x.synthetic)) {
      const st = status.get(p.candidateId); const g = (bySource[p.source ?? 'unknown'] ??= { decided: 0, falsePositives: 0, falseNegatives: 0, agree: 0 });
      if (!['approved', 'rejected', 'duplicate'].includes(st)) continue;
      g.decided++;
      if (p.wouldPublish && st !== 'approved') g.falsePositives++; else if (!p.wouldPublish && st === 'approved') g.falseNegatives++; else g.agree++;
    }
    out[mode] = { ...s, falsePositiveCount: s.falsePositives.length, falseNegativeCount: s.notPublishedButApproved.length, bySource };
  }
  return { kind: 'radarrisas-shadow-comparison', journalAt: journal.evaluatedAt, comparedAt: later.evaluatedAt ?? null,
    acceptance: Object.fromEntries(MODES.map((m) => [m, out[m].falsePositiveCount === 0 ? 'sin_falsos_positivos' : 'FALSOS_POSITIVOS'])), modes: out };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, a, b] = process.argv.slice(2);
  const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
  if (cmd === 'predict' && a && b) {
    const journal = predict(read(a));
    writeFileSync(b, `${JSON.stringify(journal, null, 2)}\n`, { mode: 0o600 });
    console.log(JSON.stringify({ journal: b, pending: journal.pending, syntheticExcluded: journal.syntheticExcluded, summary: Object.fromEntries(Object.entries(journal.summary).map(([m, s]) => [m, { wouldPublish: s.wouldPublish, review: s.review, blocked: s.blocked }])) }));
  } else if (cmd === 'daily' && a && b && process.argv[5]) {
    writeFileSync(process.argv[5], `${JSON.stringify(daily(read(a), b === '-' ? null : read(b)), null, 2)}\n`, { mode: 0o600 });
    console.log(JSON.stringify({ daily: process.argv[5] }));
  } else if (cmd === 'sample' && a && b && process.argv[5]) {
    const result = sample(read(a), Number(b));
    writeFileSync(process.argv[5], `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
    console.log(JSON.stringify({ sample: process.argv[5], size: result.size, mandatoryWouldPublish: result.mandatoryWouldPublish }));
  } else if (cmd === 'compare' && a && b) {
    console.log(JSON.stringify(compare(read(a), read(b)), null, 2));
  } else {
    console.error('uso: shadow-mode-report.mjs predict <instantanea> <diario> | compare <diario> <instantanea-posterior> | daily <diario> <summary|-> <salida> | sample <diario> <n> <salida>');
    process.exit(2);
  }
}
