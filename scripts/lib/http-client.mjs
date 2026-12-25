const DEFAULT_TIMEOUT_MS = 20000;
const DEFAULT_RETRIES = 2;
const DEFAULT_BACKOFF_MS = 500;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Desafíos anti-bots (Cloudflare, «Client Challenge»): son una restricción de
// acceso del proveedor. Se informan como `access_restricted`, nunca se
// reintentan ni se intentan eludir (sin cambiar de agente, cookies ni
// navegador sin interfaz).
const CHALLENGE_MARKERS = [
  /window\._cf_chl_opt/,
  /<title>\s*Just a moment\.\.\.\s*<\/title>/i,
  /<title>\s*Client Challenge\s*<\/title>/i,
  /\/_fs-ch-[A-Za-z0-9_-]+\//,
];

export function accessChallenge({ status = 200, headers = null, body = '' } = {}) {
  const mitigated = typeof headers?.get === 'function' ? headers.get('cf-mitigated') : headers?.['cf-mitigated'];
  if (String(mitigated ?? '').toLowerCase() === 'challenge') return 'provider_challenge';
  const text = String(body ?? '').slice(0, 20000);
  if (CHALLENGE_MARKERS.some(re => re.test(text))) return 'provider_challenge';
  if (status === 401 || status === 403) return 'provider_denied';
  return null;
}

function restrictedError(url, reason, status) {
  const error = new Error(`Acceso restringido por el proveedor (${reason}, HTTP ${status}): no se elude`);
  error.status = status;
  error.code = 'access_restricted';
  error.reason = reason;
  error.url = url;
  return error;
}

function retryable(error, status) {
  if (error?.code === 'access_restricted') return false;
  if (error?.name === "AbortError" || error?.name === "TimeoutError") {
    return true;
  }

  return status === 408 || status === 429 || status >= 500;
}

export async function fetchPage(url, options = {}) {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_RETRIES,
    backoffMs = DEFAULT_BACKOFF_MS,
    headers = {},
  } = options;

  let lastError;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const attemptedAt = new Date().toISOString();
    let response;

    try {
      response = await fetch(url, {
        headers: {
          "User-Agent": "RadarRisas-Discovery/1.0",
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "es-CL,es;q=0.9",
          ...headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const body = [401, 403, 429, 503].includes(response.status) ? await response.text().catch(() => '') : '';
        const restricted = accessChallenge({ status: response.status, headers: response.headers, body });
        if (restricted) throw restrictedError(url, restricted, response.status);
        const error = new Error(`HTTP ${response.status}`);
        error.status = response.status;
        // Si la fuente indica cuánto esperar, se respeta (hasta 10 s).
        const retryAfter = Number(response.headers?.get?.('retry-after'));
        if (retryAfter > 0) error.retryAfterMs = Math.min(retryAfter * 1000, 10000);
        throw error;
      }

      const html = await response.text();
      const challenge = accessChallenge({ status: response.status, headers: response.headers, body: html });
      if (challenge) throw restrictedError(url, challenge, response.status);

      return {
        html,
        finalUrl: response.url,
        status: response.status,
        attemptedAt,
        verifiedAt: new Date().toISOString(),
        attempts: attempt + 1,
      };
    } catch (error) {
      lastError = error;

      if (
        attempt >= retries ||
        !retryable(error, response?.status ?? error?.status)
      ) {
        break;
      }

      await sleep(Math.max(backoffMs * 2 ** attempt, error?.retryAfterMs ?? 0));
    }
  }

  throw lastError;
}

export async function fetchJson(url, options = {}) {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_RETRIES,
    backoffMs = DEFAULT_BACKOFF_MS,
    headers = {},
  } = options;

  let lastError;

  for (let attempt = 0; attempt <= retries; attempt++) {
    let response;

    try {
      response = await fetch(url, {
        headers: {
          "User-Agent": "RadarRisas-Discovery/1.0",
          Accept: "application/json",
          ...headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.status = response.status;
        throw error;
      }

      return {
        json: await response.json(),
        finalUrl: response.url,
        status: response.status,
        attemptedAt: new Date().toISOString(),
        verifiedAt: new Date().toISOString(),
        attempts: attempt + 1,
      };
    } catch (error) {
      lastError = error;

      if (
        attempt >= retries ||
        !retryable(error, response?.status ?? error?.status)
      ) {
        break;
      }

      await sleep(backoffMs * 2 ** attempt);
    }
  }

  throw lastError;
}
