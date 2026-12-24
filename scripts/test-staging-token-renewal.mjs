import assert from 'node:assert/strict';
import { callAutomationRpc } from './lib/supabase-automation.mjs';

if (process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT !== 'stckxqupsgcaifpwpshv' || process.env.RADARRISAS_WRITE_ENABLED !== 'true') throw new Error('Prueba permitida exclusivamente en staging');
const request = globalThis.fetch;
const clock = Date.now;
let authRequests = 0;
globalThis.fetch = async (url, options) => {
  if (String(url).includes('/auth/v1/token?grant_type=password')) authRequests++;
  return request(url, options);
};
try {
  const payload = { p_candidate: { source_url: 'https://example.com/staging-auth-renewal', event_date: '2029-12-11', event_time: '20:00' } };
  await callAutomationRpc('radarrisas_classify_candidate_history_v2', payload);
  // No se espera una hora real: se adelanta solamente el reloj del cliente.
  Date.now = () => clock() + 3700000;
  await callAutomationRpc('radarrisas_classify_candidate_history_v2', payload);
  assert.equal(authRequests, 2, 'No se solicitó un segundo JWT técnico');
  console.log('Dos autenticaciones reales y dos RPC de solo lectura correctas; vencimiento simulado en el cliente.');
} finally { globalThis.fetch = request; Date.now = clock; }
