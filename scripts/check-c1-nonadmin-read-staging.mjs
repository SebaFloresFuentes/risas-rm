// C.1 grupo R (LECTURA en staging real): NO ejecutar sin autorización expresa del propietario.
//   node scripts/check-c1-nonadmin-read-staging.mjs
// Requiere un terminal interactivo: la clave publicable y la contraseña se piden de forma oculta, no se leen de variables de entorno ni
// de argumentos, no se escriben a disco y no se imprimen. Usa SOLO la cuenta no administradora de C.1 y SOLO peticiones GET de lectura
// (más el inicio y el cierre de sesión local de esa misma cuenta). No invoca RPC mutadoras.
// NO sustituye a scripts/test-c1-nonadmin-access.mjs ni a test-c1-008-http.mjs: esos llaman RPC mutadoras y no deben ejecutarse en staging.
import { runNonAdminReadChecks, decodeClaims } from './lib/c1-nonadmin-read.mjs';

const PROJECT = 'stckxqupsgcaifpwpshv';
const BASE = `https://${PROJECT}.supabase.co`;
const EMAIL = 'radarrisas-c1-staging@radarrisas.invalid';
const USER_ID = 'b09688cb-1a97-4ba8-98c3-6a91526c009d';

if (process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('No debe haber una clave de servicio en el entorno');
if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Se requiere un terminal interactivo (las credenciales se piden de forma oculta)');

function promptHidden(label) {
  return new Promise((resolve, reject) => {
    process.stdout.write(label);
    const { stdin } = process;
    let value = '';
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
    const done = (fn, arg) => { stdin.setRawMode(false); stdin.pause(); stdin.removeListener('data', onData); process.stdout.write('\n'); fn(arg); };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return done(resolve, value);
        if (ch === '\u0003') return done(reject, new Error('Cancelado'));
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

const key = (await promptHidden('Clave publicable de staging (oculta): ')).trim();
let password = await promptHidden('Contraseña de la cuenta C.1 no administradora (oculta): ');
if (!key || !password) throw new Error('Faltan datos');

const rawRequest = async (method, path, { token, headers = {}, body } = {}) => {
  const r = await fetch(`${BASE}${path}`, {
    method, redirect: 'error', signal: AbortSignal.timeout(15000), body,
    headers: { apikey: key, authorization: `Bearer ${token ?? key}`, ...headers },
  });
  const text = await r.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
  return { status: r.status, headers: { 'content-range': r.headers.get('content-range') ?? '' }, body: parsed };
};

const startedAt = new Date().toISOString();
// Único POST de autenticación: inicio de sesión de la cuenta C.1 (efecto normal: sesión y last_sign_in_at en auth).
const login = await rawRequest('POST', '/auth/v1/token?grant_type=password', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password }) });
password = null;
if (login.status !== 200 || !login.body?.access_token) throw new Error(`Autenticación rechazada (${login.status})`);
const accessToken = login.body.access_token;
let results;
try {
  const claims = decodeClaims(accessToken);
  if (claims.sub !== USER_ID) throw new Error('La sesión no corresponde a la cuenta C.1 esperada');
  results = await runNonAdminReadChecks({ request: rawRequest, accessToken, expectedUserId: USER_ID });
} finally {
  // Cierre de sesión LOCAL: solo revoca esta sesión, no las demás de la cuenta.
  await rawRequest('POST', '/auth/v1/logout?scope=local', { token: accessToken }).catch(() => null);
}
const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? 'OK   ' : 'FALLO'}|${r.id}|capa=${r.layer}|esperado=${r.expected}|observado=${r.observed}${r.note ? `|${r.note}` : ''}`);
console.log(`RESUMEN|proyecto=${PROJECT}|inicio=${startedAt}|fin=${new Date().toISOString()}|comprobaciones=${results.length}|fallos=${failed.length}|escrituras_de_aplicacion=0|rpc_mutadoras_invocadas=0`);
process.exitCode = failed.length ? 1 : 0;
