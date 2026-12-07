// Programador externo de RadarRisas (PROTOTIPO; no desplegado).
//
// Un Cloudflare Worker con Cron Triggers despacha los workflows productivos de
// GitHub Actions mediante una GitHub App propia, instalada solo en risas-rm con
// el permiso mínimo «Actions: read and write». GitHub Actions sigue siendo el
// motor de ejecución: el Worker no lee secretos de Supabase, no decide el modo
// de escritura (lo decide el workflow con vars.RADARRISAS_WRITE_ENABLED) y
// nunca reintenta un workflow fallido.
//
// Variables del Worker (secretos de Cloudflare, nunca en el repositorio):
//   GITHUB_APP_ID, GITHUB_APP_INSTALLATION_ID, GITHUB_APP_PRIVATE_KEY (PKCS#8 PEM),
//   HEALTHCHECKS_DISPATCHER_URL (opcional; ping propio del programador).

export const REPO = 'SebaFloresFuentes/risas-rm';
export const REF = 'main';

// Cron (UTC) → ciclo. Cloudflare admite 5 Cron Triggers en el plan gratuito;
// se usan 3. El `schedule` de GitHub se conserva como respaldo.
export const CYCLES = {
  '17 11 * * *': { name: 'discovery', workflow: 'discover-events.yml', inputs: { trigger: 'external_schedule' }, minGapMinutes: 360 },
  // La completa (cada 3 h, :41) solo se omite si ya hubo una ejecución en los
  // últimos 20 min: la de próximas 36 h de las :13 (28 min antes) no la bloquea.
  '41 */3 * * *': { name: 'commercial', workflow: 'verify-commercial.yml', inputs: { trigger: 'external_schedule', upcoming_hours: '0' }, minGapMinutes: 20 },
  // La de próximas 36 h no corre en las horas de la completa (esta la cubre).
  '13 * * * *': { name: 'commercial_upcoming', workflow: 'verify-commercial.yml', inputs: { trigger: 'external_schedule', upcoming_hours: '36' }, minGapMinutes: 25, skipUtcHourMultipleOf: 3 },
};

const API = 'https://api.github.com';
const UA = 'radarrisas-scheduler';

function b64url(bytes) {
  const s = typeof bytes === 'string' ? bytes : String.fromCharCode(...new Uint8Array(bytes));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToDer(pem) {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  if (!body || /RSA PRIVATE KEY/.test(pem)) throw new Error('La clave debe estar en PKCS#8 (BEGIN PRIVATE KEY)');
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0)).buffer;
}

/** JWT RS256 de la App, válido 9 min (GitHub admite hasta 10) y fechado 60 s atrás por desfase de reloj. */
export async function appJwt(appId, privateKeyPem, nowMs = Date.now()) {
  const iat = Math.floor(nowMs / 1000) - 60;
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ iat, exp: iat + 540, iss: String(appId) }));
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(privateKeyPem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${b64url(signature)}`;
}

async function gh(fetchImpl, path, { method = 'GET', token, body } = {}) {
  const response = await fetchImpl(`${API}${path}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'user-agent': UA,
      'x-github-api-version': '2022-11-28',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const error = response.ok ? null : Object.assign(new Error(`GitHub ${method} ${path.split('?')[0]}: HTTP ${response.status}`), { status: response.status });
  if (error) throw error;
  return text ? JSON.parse(text) : null;
}

/** Token de instalación (1 h), restringido al repositorio y a actions. */
export async function installationToken(env, fetchImpl, nowMs) {
  const jwt = await appJwt(env.GITHUB_APP_ID, env.GITHUB_APP_PRIVATE_KEY, nowMs);
  const result = await gh(fetchImpl, `/app/installations/${encodeURIComponent(env.GITHUB_APP_INSTALLATION_ID)}/access_tokens`, {
    method: 'POST', token: jwt, body: { repositories: [REPO.split('/')[1]], permissions: { actions: 'write' } },
  });
  if (!result?.token) throw new Error('GitHub no devolvió un token de instalación');
  return result.token;
}

/**
 * Evita duplicados: si el mismo workflow tiene una ejecución creada dentro del
 * intervalo mínimo (programada por GitHub, despachada por el Worker o manual),
 * no se despacha otra. La concurrencia del workflow serializa lo demás.
 */
export async function recentRun(fetchImpl, token, cycle, nowMs) {
  const since = new Date(nowMs - cycle.minGapMinutes * 60_000).toISOString();
  const runs = await gh(fetchImpl, `/repos/${REPO}/actions/workflows/${cycle.workflow}/runs?branch=${REF}&created=%3E%3D${encodeURIComponent(since)}&per_page=5`, { token });
  return (runs?.workflow_runs ?? []).find((run) => run.status !== 'completed' || run.conclusion !== 'cancelled') ?? null;
}

/**
 * Franja del disparo: `<ciclo>@<minuto UTC>`. Viaja como entrada `slot` y el
 * workflow la muestra en su `run-name` («external_schedule <slot>»), así que
 * una ejecución se puede reconocer por su título aunque la respuesta del
 * despacho se haya perdido.
 */
export function slotKey(cycle, nowMs) {
  return `${cycle.name}@${new Date(nowMs).toISOString().slice(0, 16)}Z`;
}

export async function findRunBySlot(fetchImpl, token, cycle, slot, nowMs) {
  const since = new Date(nowMs - 30 * 60_000).toISOString();
  const runs = await gh(fetchImpl, `/repos/${REPO}/actions/workflows/${cycle.workflow}/runs?branch=${REF}&event=workflow_dispatch&created=%3E%3D${encodeURIComponent(since)}&per_page=20`, { token });
  return (runs?.workflow_runs ?? []).find((run) => String(run.display_title ?? '').includes(slot)) ?? null;
}

/**
 * Reintenta solo el despacho, ante 429/5xx o error de red; nunca ante 4xx de
 * autorización. Un 5xx o un corte de red pueden ocurrir DESPUÉS de que GitHub
 * creara la ejecución: antes de cada reintento se busca la franja y, si ya
 * existe, no se despacha otra (reintento sin duplicados).
 */
export async function dispatchWithRetry(fetchImpl, token, cycle, { retries = 2, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), slot, nowMs = Date.now() } = {}) {
  const inputs = slot ? { ...cycle.inputs, slot } : cycle.inputs;
  for (let attempt = 0; ; attempt += 1) {
    if (attempt > 0 && slot) {
      const existing = await findRunBySlot(fetchImpl, token, cycle, slot, nowMs);
      if (existing) return { workflow_run_id: existing.id, recovered: true };
    }
    try {
      return await gh(fetchImpl, `/repos/${REPO}/actions/workflows/${cycle.workflow}/dispatches`, {
        method: 'POST', token, body: { ref: REF, inputs, return_run_details: true },
      });
    } catch (error) {
      const retriable = !error.status || error.status === 429 || error.status >= 500;
      if (!retriable || attempt >= retries) throw error;
      await sleep(1000 * 2 ** attempt);
    }
  }
}

async function ping(fetchImpl, url, suffix, body) {
  if (!url) return;
  try { await fetchImpl(`${url}${suffix}`, { method: 'POST', body: String(body ?? '').slice(0, 1000) }); } catch { /* la vigilancia nunca bloquea el despacho */ }
}

export async function runCycle(cron, env, { fetchImpl = fetch, nowMs = Date.now(), sleep } = {}) {
  const cycle = CYCLES[cron];
  if (!cycle) throw new Error(`Cron no reconocido: ${cron}`);
  if (cycle.skipUtcHourMultipleOf && new Date(nowMs).getUTCHours() % cycle.skipUtcHourMultipleOf === 0) {
    return { cycle: cycle.name, status: 'skipped_covered_by_full_cycle' };
  }
  await ping(fetchImpl, env.HEALTHCHECKS_DISPATCHER_URL, '/start');
  try {
    const token = await installationToken(env, fetchImpl, nowMs);
    const recent = await recentRun(fetchImpl, token, cycle, nowMs);
    const outcome = recent
      ? { cycle: cycle.name, status: 'skipped_recent_run', runId: recent.id, event: recent.event }
      : { cycle: cycle.name, status: 'dispatched', slot: slotKey(cycle, nowMs), run: await dispatchWithRetry(fetchImpl, token, cycle, { sleep, slot: slotKey(cycle, nowMs), nowMs }) };
    await ping(fetchImpl, env.HEALTHCHECKS_DISPATCHER_URL, '', JSON.stringify(outcome));
    return outcome;
  } catch (error) {
    await ping(fetchImpl, env.HEALTHCHECKS_DISPATCHER_URL, '/fail', `${cycle.name}: ${error.message}`);
    throw error;
  }
}

const worker = {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runCycle(controller.cron, env));
  },
  // Sin rutas HTTP: el Worker no acepta disparos externos.
  async fetch() {
    return new Response('Not found', { status: 404 });
  },
};

export default worker;
