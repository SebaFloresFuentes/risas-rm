import { createServerClient } from '@supabase/ssr';

const project = 'stckxqupsgcaifpwpshv';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const password = process.env.RADARRISAS_C1_NONADMIN_PASSWORD;
const email = 'radarrisas-c1-staging@radarrisas.invalid';
// Servidor local de la app apuntando a staging (por defecto el de C.1).
const origin = process.env.RADARRISAS_C1_APP_ORIGIN ?? 'http://127.0.0.1:3187';
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) throw new Error('Origen local inválido');
if (url !== `https://${project}.supabase.co` || !key || !password || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT !== project || process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Destino o credenciales inválidos');
const cookies = new Map();
const client = createServerClient(url, key, { cookies: { getAll: () => [...cookies].map(([name, value]) => ({ name, value })), setAll: values => values.forEach(({ name, value }) => cookies.set(name, value)) } });
const { data, error } = await client.auth.signInWithPassword({ email, password });
if (error || !data.session || data.user.id !== 'b09688cb-1a97-4ba8-98c3-6a91526c009d') throw new Error('No se pudo autenticar la cuenta de prueba esperada');
const claims = JSON.parse(Buffer.from(data.session.access_token.split('.')[1], 'base64url'));
if (claims.role !== 'authenticated') throw new Error('Rol inesperado');
const { data: admin, error: adminError } = await client.from('admin_users').select('user_id').eq('user_id', data.user.id).maybeSingle();
if (admin || (adminError && adminError.code !== '42501')) throw new Error('No se pudo confirmar ausencia de permisos administrativos');
const calls = [
  ['update', 'radarrisas_admin_update_config_v1', { p_expected_revision: 1, p_mode: 'MANUAL', p_enabled: false, p_policy_version: 'a2-v1', p_sources: {} }],
  ['stop', 'radarrisas_admin_emergency_stop_v1', {}],
  ['diagnose', 'radarrisas_admin_diagnose_v1', { p_candidate_id: 'dedf23e3-a0cf-415b-b840-553ad3b93ec1', p_mode: 'HYBRID' }],
];
const denied = {};
for (const [label, rpc, body] of calls) {
  const response = await fetch(`${url}/rest/v1/rpc/${rpc}`, { method: 'POST', headers: { apikey: key, authorization: `Bearer ${data.session.access_token}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  if (response.status !== 403) throw new Error(`Protección inesperada de ${label}: ${response.status}`);
  denied[label] = response.status;
}
const routes = {};
for (const path of ['/admin', '/admin/control', '/admin/import', '/admin/suggestions']) {
  const response = await fetch(`${origin}${path}`, { redirect: 'manual', headers: { cookie: [...cookies].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('; ') }, signal: AbortSignal.timeout(15000) });
  const location = response.headers.get('location') ?? '';
  const body = await response.text();
  const destination = path === '/admin/import' ? '/admin' : '/admin/login';
  const redirected = ([303, 307, 308].includes(response.status) && location.includes(destination)) || (response.status === 200 && body.includes('NEXT_REDIRECT') && body.includes(destination));
  if (!redirected) throw new Error(`Ruta ${path} sin redirección verificable: ${response.status}`);
  routes[path] = { status: response.status, loginRedirect: true };
}
const { error: signOutError } = await client.auth.signOut({ scope: 'global' });
if (signOutError) throw new Error('No se pudieron revocar las sesiones de la cuenta de prueba');
console.log(JSON.stringify({ project, role: claims.role, nonAdmin: true, denied, routes, testSessionsSignedOut: true }));
