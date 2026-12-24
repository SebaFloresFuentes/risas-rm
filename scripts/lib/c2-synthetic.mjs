// Exact identity of the single C.2 staging fixture. Every check compares the
// complete values, never a prefix. The database allowlist remains the final
// authorization; these checks only make the pipeline fail closed earlier.
export const C2_STAGING_PROJECT = 'stckxqupsgcaifpwpshv';
export const C2_FIXTURE = Object.freeze({
  source: 'Club San Miguel',
  sourceNamespace: 'club san miguel',
  sourceRecordId: 'qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241',
  sourceUrl: 'https://radarrisas-c2-synthetic.vercel.app/valid.json',
  ticketUrl: 'https://radarrisas-c2-synthetic.vercel.app/ticket.html',
});
export const C2_EDITORIAL_MARKER = 'SYNTHETIC STAGING FIXTURE — NEVER TRANSFER TO PRODUCTION';

export function c2SyntheticMode(env = process.env) {
  if (env.RADARRISAS_C2_SYNTHETIC_ONLY !== 'true') return false;
  if (env.RADARRISAS_EXPECTED_SUPABASE_PROJECT !== C2_STAGING_PROJECT) throw new Error('El modo sintético C.2 exige el proyecto de staging explícito');
  if (env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_URL !== `https://${C2_STAGING_PROJECT}.supabase.co`) throw new Error('El modo sintético C.2 apunta a otro proyecto');
  return true;
}

// Discovery/feed event (camelCase, as produced by the extractors).
export function isExactC2Event(event) {
  return event?.source === C2_FIXTURE.source && event.sourceId === C2_FIXTURE.sourceRecordId
    && event.sourceUrl === C2_FIXTURE.sourceUrl && event.listingUrl === C2_FIXTURE.sourceUrl && event.url === C2_FIXTURE.ticketUrl;
}

// Normalized candidate (snake_case, as sent to the ingestion RPC).
export function isExactC2Candidate(candidate) {
  return candidate?.source_namespace === C2_FIXTURE.sourceNamespace && candidate.source_id === C2_FIXTURE.sourceRecordId
    && candidate.source_url === C2_FIXTURE.sourceUrl && candidate.ticket_url === C2_FIXTURE.ticketUrl;
}

// Structured observation (as recorded by radarrisas_record_event_evidence_v1).
export function isExactC2Observation(observation) {
  return observation?.source === C2_FIXTURE.source && observation.source_record_id === C2_FIXTURE.sourceRecordId
    && observation.source_url === C2_FIXTURE.sourceUrl && observation.ticket_url === C2_FIXTURE.ticketUrl;
}

// Persisted observation as returned to the verifier by
// radarrisas_get_verification_observation_v1, which does not expose the ticket
// URL. The verifier then requires the exact fixture ticket URL from the source
// itself, and the database fixture predicate checks the candidate's ticket URL.
export function isExactC2PersistedObservation(observation) {
  return observation?.source === C2_FIXTURE.source && observation.source_record_id === C2_FIXTURE.sourceRecordId
    && observation.source_url === C2_FIXTURE.sourceUrl;
}

export function assertOnlyC2(items, predicate, stage) {
  if (!Array.isArray(items)) throw new Error(`Modo sintético C.2: ${stage} inválido`);
  const foreign = items.filter((item) => !predicate(item)).length;
  if (foreign) throw new Error(`Modo sintético C.2: ${stage} contiene ${foreign} elemento(s) fuera de la fixture exacta`);
}
