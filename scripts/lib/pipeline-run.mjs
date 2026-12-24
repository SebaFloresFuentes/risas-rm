import { createHash, randomUUID } from 'node:crypto';

// A receipt is evidence of execution provenance, never authority to publish.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hash = /^[a-f0-9]{64}$/;
const stages = ['discovery', 'normalization', 'ingestion', 'observations', 'association', 'verification', 'evaluation'];
const statuses = new Set(['success', 'partial', 'unavailable', 'incomplete', 'error']);
export const pipelineSources = Object.freeze(['Ticketplus', 'PuntoTicket', 'Comedy Pass', 'Club San Miguel', 'Ticketealo', 'Palermo Teatro Bar']);

export function newRun(now = new Date()) {
  if (!Number.isFinite(now.getTime())) throw new Error('Instante inválido');
  return { version: 1, runId: randomUUID(), startedAt: now.toISOString(), receipts: [] };
}

export function artifactDigest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function assertFeedRun(feed, run) {
  if (!uuid.test(run?.runId ?? '') || feed?.pipelineRunId !== run.runId) throw new Error('La cartelera unificada pertenece a otra ejecución');
}

export function recordReceipt(run, receipt) {
  if (!uuid.test(run?.runId ?? '') || run.version !== 1 || !Array.isArray(run.receipts)) throw new Error('Ejecución inválida');
  if (receipt.runId !== run.runId || !pipelineSources.includes(receipt.source) || !stages.includes(receipt.stage) || !statuses.has(receipt.status) || !hash.test(receipt.digest ?? '')) throw new Error('Recibo inválido o perteneciente a otra ejecución');
  if (run.receipts.some(r => r.source === receipt.source && r.stage === receipt.stage)) throw new Error('Etapa ya registrada');
  const index = stages.indexOf(receipt.stage);
  if (index > 0) {
    const previous = run.receipts.find(r => r.source === receipt.source && r.stage === stages[index - 1]);
    if (!previous || previous.status !== 'success' || previous.digest !== receipt.inputDigest) throw new Error('Dependencia incompleta o artefacto distinto');
  }
  return { ...run, receipts: [...run.receipts, { ...receipt }] };
}

// Only selection; the database must re-check policy, history and concurrency.
export function selectVerificationBatch(records, { after = '', limit = 20, now = new Date() } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isFinite(now.getTime()) || (after && !uuid.test(after))) throw new Error('Límite o cursor inválido');
  const seen = new Set();
  const selected = [];
  for (const r of records) {
    if (!uuid.test(r?.id ?? '') || seen.has(r.id)) throw new Error('Identidad ausente o duplicada');
    seen.add(r.id);
    if (r.reviewStatus !== 'pending' || r.archived || r.hidden || r.published || !r.observationId || !uuid.test(r.observationId) || r.identityAmbiguous || r.historyAmbiguous) continue;
    const start = Date.parse(r.performanceAt ?? '');
    if (!Number.isFinite(start) || start <= now.getTime()) continue;
    const verifiedUntil = Date.parse(r.verificationExpiresAt ?? '');
    if (!r.observationChanged && Number.isFinite(verifiedUntil) && verifiedUntil > now.getTime()) continue;
    if (r.id > after) selected.push(r);
  }
  selected.sort((a, b) => a.id.localeCompare(b.id));
  const items = selected.slice(0, limit);
  return { items, nextCursor: selected.length > limit ? items.at(-1).id : null };
}
