// Clasificación de resultados de la ingesta (R3b). Solo aplica en el modo
// sombra de staging con D5; sin esa configuración exacta, toda retención sigue
// siendo un error (comportamiento anterior). Nunca deduce un motivo: solo
// acepta el que la RPC devuelve de forma explícita.
export const STAGING_PROJECT = 'stckxqupsgcaifpwpshv';
export const TOLERANCE_FLAG = 'RADARRISAS_IDENTITY_RETENTION_TOLERANCE';
export const MAX_RETENTIONS_ENV = 'RADARRISAS_MAX_IDENTITY_RETENTIONS';
export const HARD_MAX_RETENTIONS = 10; // techo provisional; el entorno solo puede bajarlo
export const DEFAULT_MAX_RETENTIONS = 10;

// Motivos que devuelve radarrisas_ingest_source_candidate_v2 (migración 202612070002).
export const ALLOWED_RETENTION_REASONS = Object.freeze([
  'ambiguous_legacy_candidates',
  'different_source_identity',
  'provider_mismatch',
  'partial_legacy_match',
  'candidate_already_linked',
  'revoked_link',
]);
// Estados que antes eran error y lo siguen siendo (solo identity_review_required puede tolerarse).
export const HARD_STOP_STATUSES = Object.freeze(['conflict', 'conflict_review', 'history_review_required', 'identity_review_required']);
export const TOLERABLE_STATUS = 'identity_review_required';

export const EXIT = Object.freeze({ OK: 0, FAILED: 1, SECURITY_VIOLATION: 2, UNKNOWN_RETENTION: 3 });
export const OUTCOME = Object.freeze({
  OK: 'ok', WARNINGS: 'ok_with_warnings', FAILED: 'failed',
  VIOLATION: 'halted_security_violation', UNKNOWN: 'halted_unknown_retention', LIMIT: 'halted_retention_limit',
});

// La tolerancia no tiene interruptor propio en el workflow: existe solo en el
// modo sombra (RADARRISAS_SHADOW_MODE, fijado solo por el paso de ingesta en modo
// sombra) cuando D5 está activa (RADARRISAS_SOURCE_ID_TRANSITION, único punto de activación,
// que el workflow fija solo para el despacho del propietario en modo sombra)
// y además se cumplen las condiciones locales de abajo. RADARRISAS_IDENTITY_RETENTION_TOLERANCE=false
// es un interruptor de apagado; =true sin las condiciones es una mala configuración.
export function resolveTolerance(env, { writeEnabled, c2Synthetic }) {
  const flag = env[TOLERANCE_FLAG]?.trim().toLowerCase();
  if (flag !== undefined && flag !== '' && flag !== 'true' && flag !== 'false') throw new Error(`${TOLERANCE_FLAG} debe ser true o false`);
  if (flag === 'false') return { enabled: false, max: 0 };
  const conditions = [
    [writeEnabled === true, 'escritura habilitada'],
    [!c2Synthetic, 'sin C.2 sintética'],
    [env.RADARRISAS_SHADOW_MODE === 'true', 'modo sombra (RADARRISAS_SHADOW_MODE=true)'],
    [env.RADARRISAS_SOURCE_ID_TRANSITION === 'true', 'D5 activa (RADARRISAS_SOURCE_ID_TRANSITION=true)'],
    [env.RADARRISAS_CANDIDATES_ONLY === 'true', 'solo candidatas (RADARRISAS_CANDIDATES_ONLY=true)'],
    [env.RADARRISAS_EXPECTED_SUPABASE_PROJECT === STAGING_PROJECT, 'proyecto de staging'],
  ];
  const missing = conditions.filter(([ok]) => !ok).map(([, name]) => name);
  if (missing.length) {
    // Sin D5 (producción, ensayos, C.2) no hay tolerancia: comportamiento anterior.
    if (flag === 'true') throw new Error(`La tolerancia de retenciones solo existe en el modo sombra de staging con D5; falta: ${missing.join(', ')}`);
    return { enabled: false, max: 0 };
  }
  const raw = env[MAX_RETENTIONS_ENV];
  let max = DEFAULT_MAX_RETENTIONS;
  if (raw !== undefined && raw !== '') {
    if (!/^\d+$/.test(raw.trim())) throw new Error(`${MAX_RETENTIONS_ENV} debe ser un entero`);
    max = Number(raw.trim());
    if (max > HARD_MAX_RETENTIONS) throw new Error(`${MAX_RETENTIONS_ENV} no puede superar ${HARD_MAX_RETENTIONS}`);
  }
  return { enabled: true, max };
}

// Violación de seguridad: HTTP 401/403, código PG 42501 (permiso/guarda) o 55000
// (bloqueo de emergencia), o un mensaje de autorización/destino. 22023 (parámetro
// inválido), 23505 (índice único) y el resto son errores técnicos: las guardas de
// seguridad del repositorio levantan 42501, nunca 22023.
export function isSecurityViolation(error) {
  const status = Number(error?.status);
  if (status === 401 || status === 403) return true;
  if (error?.code === '42501' || error?.code === '55000') return true;
  return /no autorizad|rol inesperado|no coincide con el proyecto|destino distinto|Supabase Auth fall/i.test(String(error?.message ?? ''));
}

// Devuelve { class: 'processed' | 'retained' | 'error' | 'unknown_retention', ... }.
export function classifyRpcResult(result, tolerance) {
  const status = result?.status;
  if (!HARD_STOP_STATUSES.includes(status)) return { class: 'processed' };
  if (status === TOLERABLE_STATUS && tolerance?.enabled) {
    const reason = result?.reason;
    if (typeof reason === 'string' && ALLOWED_RETENTION_REASONS.includes(reason)) return { class: 'retained', status, reason };
    return { class: 'unknown_retention', status, reason: typeof reason === 'string' ? reason.slice(0, 80) : null };
  }
  return { class: 'error', status, reason: typeof result?.reason === 'string' ? result.reason.slice(0, 80) : undefined };
}

export function decideOutcome({ errors, retained, halted }) {
  if (halted?.class === 'security_violation') return { outcome: OUTCOME.VIOLATION, exitCode: EXIT.SECURITY_VIOLATION };
  if (halted?.class === 'unknown_retention') return { outcome: OUTCOME.UNKNOWN, exitCode: EXIT.UNKNOWN_RETENTION };
  if (halted?.class === 'retention_limit') return { outcome: OUTCOME.LIMIT, exitCode: EXIT.FAILED };
  if (errors.length > 0) return { outcome: OUTCOME.FAILED, exitCode: EXIT.FAILED };
  if (retained.length > 0) return { outcome: OUTCOME.WARNINGS, exitCode: EXIT.OK };
  return { outcome: OUTCOME.OK, exitCode: EXIT.OK };
}
