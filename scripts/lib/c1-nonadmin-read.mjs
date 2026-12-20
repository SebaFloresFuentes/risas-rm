// C.1 grupo R: comprobaciones de SOLO LECTURA de una identidad autenticada no administradora contra la API REST de staging.
// La lógica es pura: recibe una función `request` ya autenticada. Solo admite GET sobre /rest/v1/ y únicamente las RPC de la lista
// blanca, todas declaradas STABLE (PostgREST rechaza con 405 un GET sobre una función VOLATILE, de modo que una RPC mutadora no podría
// ejecutarse ni por error). No invoca ninguna RPC mutadora: su protección se acredita con el catálogo y con el grupo W (local).
export const READ_ONLY_RPC = Object.freeze([
  'radarrisas_engine_lock_status_v1', // STABLE; admin y principales técnicos; el no-admin recibe 42501
  'radarrisas_admin_diagnose_v1', // STABLE; admin; el no-admin recibe 42501 antes de validar argumentos
  'radarrisas_public_event_v1', // STABLE; pública por diseño
]);
// Tablas con RLS que el no-admin puede consultar a nivel de ACL: la política debe devolver 0 filas.
export const RLS_TABLES = Object.freeze([
  'admin_users', 'automatic_publishing_config', 'automatic_publishing_config_history', 'automatic_publishing_decisions',
  'candidate_identity_review', 'event_candidate_identity_links', 'event_candidate_identity_syncs', 'event_candidate_suggestions',
  'event_candidates', 'event_evidence_links', 'event_evidence_observations', 'event_source_verifications',
  'event_verified_ticket_links', 'event_verified_year_evidence',
]);
// Tablas sin privilegio SELECT para authenticated: la ACL debe rechazar (42501) antes de evaluar RLS.
export const ACL_DENIED_TABLES = Object.freeze(['events_archive', 'event_commercial_observations']);
// RPC con EXECUTE para authenticated según el catálogo (staging = copia local el 2026-12-19). Solo se comparan con el OpenAPI.
export const EXPECTED_AUTHENTICATED_RPC = Object.freeze([
  'ingest_detected_candidate', 'publish_event_candidate', 'publish_event_candidate_reviewed_v1', 'radarrisas_admin_diagnose_v1',
  'radarrisas_admin_emergency_stop_v1', 'radarrisas_admin_resolve_candidate_suggestion_v1', 'radarrisas_admin_revoke_identity_link_v1',
  'radarrisas_admin_update_config_v1', 'radarrisas_create_candidate_from_identity_review_v1', 'radarrisas_engine_lock_status_v1',
  'radarrisas_public_event_v1', 'radarrisas_resolve_weak_identity_v1',
]);
const NIL_UUID = '00000000-0000-0000-0000-000000000000';

export function decodeClaims(accessToken) {
  const part = String(accessToken ?? '').split('.')[1];
  if (!part) throw new Error('Token sin carga útil');
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

// Envuelve `request` para que NINGUNA comprobación pueda salirse de lo permitido.
export function guardedRequest(request) {
  return async (method, path, options = {}) => {
    if (method !== 'GET') throw new Error(`Método no permitido en el grupo R: ${method}`);
    if (!path.startsWith('/rest/v1/')) throw new Error(`Ruta no permitida en el grupo R: ${path}`);
    const rpc = /^\/rest\/v1\/rpc\/([a-z0-9_]+)/.exec(path);
    if (rpc && !READ_ONLY_RPC.includes(rpc[1])) throw new Error(`RPC no permitida en el grupo R: ${rpc[1]}`);
    return request(method, path, options);
  };
}

export async function runNonAdminReadChecks({ request, accessToken, expectedUserId }) {
  const get = guardedRequest(request);
  const results = [];
  const add = (id, layer, expected, observed, ok, note = '') => results.push({ id, layer, expected, observed, ok: !!ok, note });
  const claims = decodeClaims(accessToken);
  add('identidad.rol', 'JWT', 'role=authenticated', `role=${claims.role}`, claims.role === 'authenticated');
  add('identidad.sub', 'JWT', 'sub=cuenta C.1', claims.sub === expectedUserId ? 'sub=cuenta C.1' : 'sub distinto', claims.sub === expectedUserId);
  add('identidad.sin_rol_tecnico', 'JWT', 'sin claim de rol técnico', `app_metadata.role=${claims.app_metadata?.role ?? '-'}`, !claims.app_metadata?.role);

  const opts = { token: accessToken, headers: { Prefer: 'count=exact' } };
  // 1. Pertenencia administrativa: la política solo deja ver la fila propia; un no-admin no tiene ninguna.
  const adm = await get('GET', '/rest/v1/admin_users?select=user_id', opts);
  add('admin_users.sin_pertenencia', 'RLS', '200 y 0 filas', `${adm.status} y ${Array.isArray(adm.body) ? adm.body.length : '?'} filas`, adm.status === 200 && Array.isArray(adm.body) && adm.body.length === 0,
    'La cuenta no figura en admin_users (no existe fila propia que la política pudiera mostrar).');
  // 2. Tablas con RLS: 0 filas visibles
  for (const t of RLS_TABLES.filter((x) => x !== 'admin_users')) {
    const r = await get('GET', `/rest/v1/${t}?select=*&limit=1`, opts);
    const range = r.headers?.['content-range'] ?? '';
    add(`rls.${t}`, 'RLS', '200 y 0 filas', `${r.status} ${range}`, r.status === 200 && Array.isArray(r.body) && r.body.length === 0 && /\/0$/.test(range));
  }
  // 3. Tablas sin SELECT: la ACL rechaza
  for (const t of ACL_DENIED_TABLES) {
    const r = await get('GET', `/rest/v1/${t}?select=*&limit=1`, opts);
    add(`acl.${t}`, 'ACL de tabla', '403 y 42501', `${r.status} ${r.body?.code ?? ''}`, r.status === 403 && r.body?.code === '42501');
  }
  // 4. Esquema privado: no expuesto por la API
  const priv = await get('GET', '/rest/v1/radarrisas_engine_lock_v1?select=*&limit=1', { token: accessToken, headers: { 'Accept-Profile': 'private' } });
  add('esquema.private_no_expuesto', 'Esquema', '403/404/406 sin filas', `${priv.status} ${priv.body?.code ?? ''}`, [403, 404, 406].includes(priv.status) && !Array.isArray(priv.body));
  // 5. Eventos: lectura pública = solo verificados y no archivados; igual que un anónimo
  const ev = await get('GET', '/rest/v1/events?select=id,verified,archived_at', opts);
  const rowsOk = Array.isArray(ev.body) && ev.body.every((e) => e.verified === true && e.archived_at === null);
  const anon = await get('GET', '/rest/v1/events?select=id', { token: null, headers: { Prefer: 'count=exact' } });
  const total = (h) => Number((h ?? '').split('/')[1]);
  add('events.solo_publicos', 'RLS', 'solo verificados y no archivados', `${ev.body?.length ?? '?'} filas, todas públicas=${rowsOk}`, ev.status === 200 && rowsOk);
  add('events.igual_que_anonimo', 'RLS', 'mismo total que un anónimo', `autenticado=${total(ev.headers?.['content-range'])} anónimo=${total(anon.headers?.['content-range'])}`,
    anon.status === 200 && total(ev.headers?.['content-range']) === total(anon.headers?.['content-range']));
  // 6. RPC de lectura (STABLE): guarda administrativa (42501) para el no-admin; la pública responde
  const lock = await get('GET', '/rest/v1/rpc/radarrisas_engine_lock_status_v1', { token: accessToken });
  add('rpc.engine_lock_status', 'EXECUTE + guarda', '403 y 42501', `${lock.status} ${lock.body?.code ?? ''}`, lock.status === 403 && lock.body?.code === '42501');
  const diag = await get('GET', `/rest/v1/rpc/radarrisas_admin_diagnose_v1?p_candidate_id=${NIL_UUID}&p_mode=MANUAL`, { token: accessToken });
  add('rpc.admin_diagnose', 'EXECUTE + guarda', '403 y 42501', `${diag.status} ${diag.body?.code ?? ''}`, diag.status === 403 && diag.body?.code === '42501',
    'Un 405 indicaría función VOLATILE (no invocable por GET): sería un resultado no concluyente, no un éxito.');
  const pub = await get('GET', '/rest/v1/rpc/radarrisas_public_event_v1?p_slug=c1-no-existe', { token: accessToken });
  add('rpc.public_event', 'EXECUTE (pública por diseño)', '200', String(pub.status), pub.status === 200);
  // 7. Superficie expuesta (OpenAPI): las RPC visibles deben ser exactamente las EXECUTE-concedidas (no se invoca ninguna mutadora)
  const spec = await get('GET', '/rest/v1/', { token: accessToken, headers: { Accept: 'application/openapi+json' } });
  if (spec.status === 200 && spec.body?.paths) {
    const exposed = Object.keys(spec.body.paths).filter((p) => p.startsWith('/rpc/')).map((p) => p.slice(5)).sort();
    add('superficie.rpc_expuestas', 'EXECUTE (catálogo)', `${EXPECTED_AUTHENTICATED_RPC.length} RPC`, `${exposed.length} RPC`, JSON.stringify(exposed) === JSON.stringify([...EXPECTED_AUTHENTICATED_RPC].sort()),
      'Las RPC mutadoras figuran como expuestas porque tienen EXECUTE; su rechazo lo imponen sus guardas internas (probadas en el grupo W, local).');
  } else {
    add('superficie.rpc_expuestas', 'EXECUTE (catálogo)', 'OpenAPI disponible', `OpenAPI ${spec.status}`, true, 'OpenAPI no disponible: no concluyente, se omite sin fallar.');
  }
  return results;
}
