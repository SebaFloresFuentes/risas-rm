// Comprobación reutilizable y de SOLO LECTURA del cerrojo del motor (v1.0).
// No corrige nada ni reintenta: una consulta, falla cerrada ante cualquier duda.
export const EXIT_OK = 0, EXIT_DEVIATION = 2, EXIT_INDETERMINATE = 3;

/** Evalúa la respuesta de radarrisas_engine_lock_status_v1. Solo `ok === true` con todas las condiciones pasa. */
export function evaluateLockStatus(status) {
  const reasons = [];
  if (!status || typeof status !== 'object') return { state: 'indeterminate', ok: false, reasons: ['respuesta_ausente_o_invalida'] };
  if (typeof status.ok !== 'boolean') reasons.push('campo_ok_ausente');
  if (status.config_rows !== 1) reasons.push('filas_de_configuracion_distintas_de_una');
  if (status.mode !== 'MANUAL') reasons.push('modo_distinto_de_MANUAL');
  if (status.enabled !== false) reasons.push('motor_no_apagado');
  if (!status.authorized_sources || typeof status.authorized_sources !== 'object' || Object.keys(status.authorized_sources).length !== 0) reasons.push('fuentes_autorizadas_no_vacias');
  if (status.locked !== true || status.released !== false) reasons.push('cerrojo_no_cerrado');
  if (status.triggers !== 6) reasons.push('disparadores_del_cerrojo_incompletos');
  if (status.ok !== true) reasons.push(...(Array.isArray(status.reasons) ? status.reasons.map(String) : ['servidor_informa_no_ok']));
  if (typeof status.config_rows !== 'number' || status.config_rows < 1) return { state: 'indeterminate', ok: false, reasons: [...new Set(reasons)] };
  return reasons.length === 0 ? { state: 'ok', ok: true, reasons: [] } : { state: 'deviation', ok: false, reasons: [...new Set(reasons)] };
}

function configuration(env) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
  const apiKey = env.SUPABASE_PUBLISHABLE_KEY;
  const email = env.SUPABASE_AUTOMATION_EMAIL;
  const password = env.SUPABASE_AUTOMATION_PASSWORD;
  if (!url || !apiKey || !email || !password) throw new Error('faltan_credenciales_de_solo_lectura');
  const expected = env.RADARRISAS_EXPECTED_SUPABASE_PROJECT;
  if (expected && url !== `https://${expected}.supabase.co`) throw new Error('destino_supabase_no_autorizado');
  return { url, apiKey, email, password };
}

/** Una sola autenticación y una sola llamada RPC (sin reintentos), con tiempo máximo. */
export async function fetchLockStatus(env = process.env, fetchImpl = fetch, timeoutMs = 15000) {
  const { url, apiKey, email, password } = configuration(env);
  const signal = () => AbortSignal.timeout(timeoutMs);
  const auth = await fetchImpl(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: apiKey, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }), signal: signal() });
  const token = (await auth.json().catch(() => null))?.access_token;
  if (!auth.ok || !token) throw new Error(`autenticacion_fallida_http_${auth.status}`);
  const response = await fetchImpl(`${url}/rest/v1/rpc/radarrisas_engine_lock_status_v1`, { method: 'POST', headers: { apikey: apiKey, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{}', signal: signal() });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`rpc_cerrojo_http_${response.status}`);
  return payload;
}

/** Devuelve {code, result}. Nunca lanza: todo error es «indeterminado» y se trata como fallo. */
export async function runLockCheck(env = process.env, fetchImpl = fetch) {
  let result;
  try { result = evaluateLockStatus(await fetchLockStatus(env, fetchImpl)); }
  catch (error) { result = { state: 'indeterminate', ok: false, reasons: [String(error?.message ?? error).slice(0, 120)] }; }
  const code = result.state === 'ok' ? EXIT_OK : result.state === 'deviation' ? EXIT_DEVIATION : EXIT_INDETERMINATE;
  return { code, result };
}
