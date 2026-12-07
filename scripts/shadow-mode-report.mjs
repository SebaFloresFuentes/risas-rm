// Modo sombra de la publicación automática: diagnóstico SIN capacidad de
// publicación. Trabaja solo con archivos locales (instantáneas de solo lectura
// obtenidas por el propietario); no conecta con ninguna base ni servicio.
//
//   node scripts/shadow-mode-report.mjs predict <instantanea.json> <diario.json>
//   node scripts/shadow-mode-report.mjs compare <diario.json> <instantanea-posterior.json>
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
    project: snapshot.project ?? null, snapshotSha256: createHash('sha256').update(JSON.stringify(snapshot.rows)).digest('hex'),
    pending: new Set(predictions.filter((p) => !p.synthetic).map((p) => p.candidateId)).size,
    syntheticExcluded: new Set(predictions.filter((p) => p.synthetic).map((p) => p.candidateId)).size, predictions,
    // Las fichas sintéticas de staging se registran pero no cuentan en las métricas.
    summary: Object.fromEntries(MODES.map((m) => [m, summarize(predictions.filter((p) => p.mode === m && !p.synthetic))])) };
}

function summarize(list) {
  const s = { evaluated: list.length, wouldPublish: 0, review: 0, blocked: 0, reasons: {} };
  for (const p of list) {
    if (p.wouldPublish) s.wouldPublish++; else s[p.classification]++;
    for (const r of p.reasons) s.reasons[r] = (s.reasons[r] ?? 0) + 1;
  }
  return s;
}

export function compare(journal, later) {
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
    out[mode] = { ...s, falsePositiveCount: s.falsePositives.length, falseNegativeCount: s.notPublishedButApproved.length };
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
  } else if (cmd === 'compare' && a && b) {
    console.log(JSON.stringify(compare(read(a), read(b)), null, 2));
  } else {
    console.error('uso: shadow-mode-report.mjs predict <instantanea> <diario> | compare <diario> <instantanea-posterior>');
    process.exit(2);
  }
}
