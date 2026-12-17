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

// Metodología v2 (2026-12-08): las métricas cuentan solo candidatas REALES.
// - synthetic: fixture sintética de staging o ficha de QA (fuente o nota
//   «STAGING QA», «NO TRANSFERIR»);
// - indeterminate: sin fuente o con una fuente fuera de las seis reales;
// - real: una de las seis fuentes y sin marcas de prueba.
// Los diarios v1 (día 0) no se recalculan: conservan sus cifras originales.
export const METHODOLOGY = 'v2-origin-2026-12-08';
export const REAL_SOURCES = Object.freeze(['Club San Miguel', 'Comedy Pass', 'Palermo Teatro Bar', 'PuntoTicket', 'Ticketealo', 'Ticketplus']);
const TEST_MARK = /SYNTHETIC STAGING FIXTURE|STAGING\s*QA|NO TRANSFERIR/i;
export function originOf(candidate) {
  const source = candidate?.ticket_provider ?? null;
  if (TEST_MARK.test(candidate?.editorial_notes ?? '') || TEST_MARK.test(source ?? '')) return 'synthetic';
  return REAL_SOURCES.includes(source) ? 'real' : 'indeterminate';
}
// Compatibilidad con diarios v1 (sin `origin`): solo excluían las sintéticas.
const isReal = (p) => (p.origin ?? (p.synthetic ? 'synthetic' : 'real')) === 'real';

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
        origin: originOf(row.candidate), synthetic: originOf(row.candidate) === 'synthetic',
        wouldPublish: r.classification === 'eligible', classification: r.classification,
        reasons: r.reasons.map((x) => x.requirement), dateStatus: row.observation?.date_status ?? 'unknown',
        eventDate: row.candidate.event_date ?? null, eventTime: row.candidate.event_time ?? null });
    }
  }
  const real = predictions.filter(isReal);
  const uniq = (o) => new Set(predictions.filter((p) => p.origin === o).map((p) => p.candidateId)).size;
  const journal = { kind: 'radarrisas-shadow-journal', methodology: METHODOLOGY, policy: 'diagnostico_sin_publicacion', evaluatedAt: now.toISOString(),
    project: snapshot.project ?? null, automatic: snapshot.automatic ?? null, snapshotSha256: createHash('sha256').update(JSON.stringify(snapshot.rows)).digest('hex'),
    // Denominador de todas las métricas: candidatas pendientes reales (únicas).
    pending: uniq('real'), origins: { real: uniq('real'), synthetic: uniq('synthetic'), indeterminate: uniq('indeterminate') },
    syntheticExcluded: uniq('synthetic'), indeterminateExcluded: uniq('indeterminate'), predictions,
    summary: Object.fromEntries(MODES.map((m) => [m, summarize(real.filter((p) => p.mode === m))])),
    bySource: Object.fromEntries(MODES.map((m) => [m, groupBy(real.filter((p) => p.mode === m), 'source')])),
    byDateStatus: Object.fromEntries(MODES.map((m) => [m, groupBy(real.filter((p) => p.mode === m), 'dateStatus')])) };
  reconcile(journal);
  return journal;
}

// Conciliación: cada desglose debe sumar exactamente el total del modo, y el
// total debe coincidir con el denominador declarado.
export function reconcile(journal) {
  for (const m of MODES) {
    const t = journal.summary[m];
    if (t.wouldPublish + t.review + t.blocked !== t.evaluated) throw new Error(`Conciliación ${m}: clases ≠ evaluadas`);
    if (journal.methodology && t.evaluated !== journal.pending) throw new Error(`Conciliación ${m}: evaluadas ≠ denominador`);
    for (const key of ['bySource', 'byDateStatus']) {
      const parts = Object.values(journal[key]?.[m] ?? {});
      for (const f of ['evaluated', 'wouldPublish', 'review', 'blocked']) {
        if (parts.reduce((a, g) => a + g[f], 0) !== t[f]) throw new Error(`Conciliación ${m}/${key}/${f}`);
      }
    }
  }
  return true;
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
    methodology: journal.methodology ?? 'v1', pending: journal.pending, syntheticExcluded: journal.syntheticExcluded,
    origins: journal.origins ?? null, indeterminateExcluded: journal.indeterminateExcluded ?? null,
    denominators: { modes: 'candidatas pendientes reales únicas (pending)', verifier: 'pares observación–candidata seleccionados por el lote (verifier.selected)' },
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
  for (const p of journal.predictions.filter(isReal)) {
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

// Suplemento de una muestra v1: tantas candidatas reales nuevas como entradas
// no reales tenga la muestra original, en el orden determinista de la muestra
// v2 (misma semilla). La muestra original no se modifica.
export function supplement(journalV2, originalSample) {
  if (journalV2?.methodology !== METHODOLOGY || originalSample?.kind !== 'radarrisas-shadow-sample') throw new Error('Entradas inválidas');
  const origin = new Map(journalV2.predictions.map((p) => [p.candidateId, p.origin]));
  const nonReal = originalSample.candidates.filter((c) => origin.get(c.candidateId) !== 'real');
  const taken = new Set(originalSample.candidates.map((c) => c.candidateId));
  const ordered = sample(journalV2, 500).candidates.filter((c) => !taken.has(c.candidateId));
  const added = ordered.slice(0, nonReal.length);
  return { kind: 'radarrisas-shadow-sample', methodology: METHODOLOGY, supplementOf: originalSample.snapshotSha256, evaluatedAt: originalSample.evaluatedAt,
    snapshotSha256: originalSample.snapshotSha256, size: added.length, mandatoryWouldPublish: 0, decidedAt: null,
    excludedFromOriginal: nonReal.map((c) => ({ candidateId: c.candidateId, origin: origin.get(c.candidateId) ?? 'unknown' })), candidates: added };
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

/**
 * Decisiones exportadas por el revisor (`build-sample-review.mjs`):
 * `{ kind: 'radarrisas-shadow-editorial-decisions', sample, supplement }`.
 * Une la muestra y el suplemento sin modificar el archivo de entrada. Falla
 * cerrado si las piezas no son de la misma instantánea, si una candidata
 * aparece dos veces con decisiones distintas o si una decisión no es válida.
 * Las entradas sin decisión (sintéticas o aún sin revisar) no cuentan.
 */
export function editorialRows(exported) {
  if (exported?.kind !== 'radarrisas-shadow-editorial-decisions') throw new Error('Exportación editorial inválida');
  const parts = [exported.sample, exported.supplement].filter((p) => p != null);
  if (!parts.length) throw new Error('Exportación editorial vacía');
  const sha = parts[0].snapshotSha256 ?? null;
  const seen = new Map();
  for (const part of parts) {
    if (part.kind !== 'radarrisas-shadow-sample' || !Array.isArray(part.candidates)) throw new Error('Muestra inválida en la exportación');
    if ((part.snapshotSha256 ?? null) !== sha || (part.supplementOf != null && part.supplementOf !== sha)) throw new Error('Muestra y suplemento de instantáneas distintas');
    for (const row of verdictRows(part).rows) {
      const prev = seen.get(row.candidate.id);
      if (prev !== undefined && prev !== row.candidate.review_status) throw new Error(`Decisiones contradictorias para ${row.candidate.id}`);
      seen.set(row.candidate.id, row.candidate.review_status);
    }
  }
  return { evaluatedAt: exported.exportedAt ?? null, snapshotSha256: sha,
    rows: [...seen].map(([id, review_status]) => ({ candidate: { id, review_status } })) };
}

export function compare(journal, laterInput) {
  if (laterInput?.kind === 'radarrisas-shadow-editorial-decisions') {
    const rows = editorialRows(laterInput);
    if (journal?.snapshotSha256 && rows.snapshotSha256 && journal.snapshotSha256 !== rows.snapshotSha256) throw new Error('Las decisiones no corresponden a la instantánea del diario');
    laterInput = rows;
  }
  const later = laterInput?.kind === 'radarrisas-shadow-sample' ? verdictRows(laterInput) : laterInput;
  if (journal?.kind !== 'radarrisas-shadow-journal' || !Array.isArray(later?.rows)) throw new Error('Entradas inválidas');
  const status = new Map(later.rows.map((r) => [r.candidate.id, r.candidate.review_status]));
  const out = {};
  for (const mode of MODES) {
    const s = { wouldPublish: 0, falsePositives: [], confirmedByEditor: 0, stillPending: 0, missing: 0,
      notPublishedButApproved: [] };
    for (const p of journal.predictions.filter((x) => x.mode === mode && isReal(x))) {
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
    for (const p of journal.predictions.filter((x) => x.mode === mode && isReal(x))) {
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
    console.log(JSON.stringify({ journal: b, methodology: journal.methodology, pending: journal.pending, origins: journal.origins, summary: Object.fromEntries(Object.entries(journal.summary).map(([m, s]) => [m, { wouldPublish: s.wouldPublish, review: s.review, blocked: s.blocked }])) }));
  } else if (cmd === 'daily' && a && b && process.argv[5]) {
    writeFileSync(process.argv[5], `${JSON.stringify(daily(read(a), b === '-' ? null : read(b)), null, 2)}\n`, { mode: 0o600 });
    console.log(JSON.stringify({ daily: process.argv[5] }));
  } else if (cmd === 'sample' && a && b && process.argv[5]) {
    const result = sample(read(a), Number(b));
    writeFileSync(process.argv[5], `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
    console.log(JSON.stringify({ sample: process.argv[5], size: result.size, mandatoryWouldPublish: result.mandatoryWouldPublish }));
  } else if (cmd === 'supplement' && a && b && process.argv[5]) {
    const result = supplement(read(a), read(b));
    writeFileSync(process.argv[5], `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
    console.log(JSON.stringify({ supplement: process.argv[5], added: result.size, excluded: result.excludedFromOriginal.length }));
  } else if (cmd === 'compare' && a && b) {
    console.log(JSON.stringify(compare(read(a), read(b)), null, 2));
  } else {
    console.error('uso: shadow-mode-report.mjs predict <instantanea> <diario> | compare <diario> <instantanea-posterior | muestra con decisiones | exportación del revisor> | daily <diario> <summary|-> <salida> | sample <diario> <n> <salida>');
    process.exit(2);
  }
}
