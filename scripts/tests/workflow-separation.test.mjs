import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

// Guards against a promotion that silently disables production automation or
// points a workflow at the wrong Supabase project.
const dir = new URL('../../.github/workflows/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), 'utf8');
const PRODUCTION_REF = 'jfvvawackvodlvhrcndl';
const STAGING_REF = 'stckxqupsgcaifpwpshv';
const PRODUCTION = {
  'discover-events.yml': ['17 12 * * *'],
  'verify-commercial.yml': ['41 */3 * * *', '13 * * * *'],
};
const STAGING_ONLY = ['staging-discover-events.yml', 'staging-verify-commercial.yml', 'verify-source-staging.yml', 'c2-isolated-local.yml'];
const crons = (text) => [...text.matchAll(/^\s*-\s*cron:\s*"([^"]+)"/gm)].map((m) => m[1]);
// Sección del job productivo (el que usa el entorno production); `coordinate` va antes y no lleva secretos.
const prodJob = (text) => text.slice(text.search(/\n {2}(discover|verify):\n/) + 1);
const jobIfs = (text) => [...text.matchAll(/^ {4}if:\s*(.+)$/gm)].map((m) => m[1].trim());
// Despacho manual con escritura: solo el propietario (ID numérico de GitHub).
const OWNER_ACTOR_ID = '49701603';
const OWNER_WRITE = `github.actor_id == '${OWNER_ACTOR_ID}' && github.triggering_actor == github.actor`;
// Dos jobs por workflow desde el programador externo (main, PR #7): `coordinate` (sin entorno ni secretos) y el job productivo, que depende de él.
const COORDINATE_JOB_IF = "github.ref == 'refs/heads/main'";
const PRODUCTION_JOB_IF = `"!cancelled() && github.ref == 'refs/heads/main' && (needs.coordinate.outputs.proceed == 'true' || (github.event_name == 'schedule' && needs.coordinate.result != 'success')) && (github.run_attempt == '1' || github.triggering_actor == github.actor) && (github.event_name != 'workflow_dispatch' || !inputs.write_enabled || (github.actor_id == '49701603' && github.triggering_actor == github.actor && inputs.trigger != 'external_schedule')) && (github.event_name != 'workflow_dispatch' || inputs.trigger != 'external_schedule' || (github.actor_id == '366163256' && github.triggering_actor == github.actor && github.run_attempt == '1' && !inputs.write_enabled))"`;  // tal como está en main, con las comillas YAML

const PRODUCTION_WRITE_EXPR = `\${{ (github.event_name == 'workflow_dispatch' && inputs.write_enabled && github.actor_id == '49701603' && github.triggering_actor == github.actor && inputs.trigger != 'external_schedule' && 'true') || (github.event_name == 'schedule' && (github.run_attempt == '1' || github.triggering_actor == github.actor) && vars.RADARRISAS_WRITE_ENABLED) || (github.event_name == 'workflow_dispatch' && inputs.trigger == 'external_schedule' && !inputs.write_enabled && github.actor_id == '366163256' && github.triggering_actor == github.actor && github.run_attempt == '1' && needs.coordinate.outputs.proceed == 'true' && vars.RADARRISAS_EXTERNAL_WRITE_ENABLED == 'true' && vars.RADARRISAS_WRITE_ENABLED) || 'false' }}`;
// Evaluador mínimo de las expresiones usadas (==, !=, !, &&, ||, literales y
// contextos github/inputs/vars), con la semántica de GitHub para cadenas.
function evalExpr(expr, ctx) {
  const body = expr.replace(/^\$\{\{\s*|\s*\}\}$/g, '').replace(/!=/g, '!==').replace(/([^!=])==([^=])/g, '$1===$2');
  if (/[^\w\s.'()!=&|]/.test(body.replace(/'[^']*'/g, "''"))) throw new Error(`expresión no soportada: ${body}`);
  // `needs.coordinate` (job previo sin secretos) por defecto favorable: lo que se prueba aquí es la identidad y la rama, no la coordinación.
  const needs = ctx.needs ?? { coordinate: { result: 'success', outputs: { proceed: 'true' } } };
  return new Function('github', 'inputs', 'vars', 'needs', 'cancelled', `return (${body});`)({ run_attempt: '1', ...ctx.github }, ctx.inputs ?? {}, ctx.vars ?? {}, needs, () => false);
}
const productionSecretRefs = /secrets\.(NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_ANON_KEY|SUPABASE_PUBLISHABLE_KEY|SUPABASE_AUTOMATION_EMAIL|SUPABASE_AUTOMATION_PASSWORD|SUPABASE_SERVICE_ROLE_KEY|TICKETMASTER_API_KEY)\b/;

test('todos los workflows están clasificados como producción o staging', () => {
  const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
  assert.deepEqual(files, [...Object.keys(PRODUCTION), ...STAGING_ONLY].sort());
});

for (const [name, expectedCrons] of Object.entries(PRODUCTION)) {
  test(`${name}: conserva la automatización productiva`, () => {
    const text = read(name);
    assert.deepEqual(crons(text), expectedCrons, 'frecuencias productivas');
    assert.match(text, /^\s*schedule:/m);
    assert.match(text, /^\s*workflow_dispatch:/m);
    assert.deepEqual(jobIfs(text), [COORDINATE_JOB_IF, PRODUCTION_JOB_IF], 'coordinate y el job productivo se limitan a main; la escritura manual, al propietario');
    assert.match(text, /vars\.RADARRISAS_WRITE_ENABLED/, 'interruptor de escrituras productivo');
    assert.doesNotMatch(text, new RegExp(STAGING_REF), 'no apunta a staging');
    assert.doesNotMatch(text, /environment:\s*staging/);
    assert.doesNotMatch(text, /secrets\.STAGING_/);
    assert.doesNotMatch(text, /codex\/fase2-p0/);
    assert.doesNotMatch(text, /SERVICE_ROLE/);
  });

  test(`${name}: valida el proyecto de producción antes de cualquier paso`, () => {
    const text = read(name);
    const steps = prodJob(text).split(/\n {6}- name: /).slice(1);
    assert.match(steps[0], /^Validar proyecto Supabase de producción/);
    assert.ok(steps[0].includes(`"https://${PRODUCTION_REF}.supabase.co"`));
    assert.match(steps[0], /exit 1/);
  });
}

// Secretos productivos: obligatorios para operar y opcionales por fuente.
const REQUIRED_SECRETS = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_AUTOMATION_EMAIL', 'SUPABASE_AUTOMATION_PASSWORD'];
const OPTIONAL_SECRETS = { 'discover-events.yml': ['TICKETMASTER_API_KEY'], 'verify-commercial.yml': [] };
// Monitorización (C.3): solo la usa el paso de aviso final; nunca la validación ni la aplicación.
const MONITORING_SECRETS = { 'discover-events.yml': ['HEALTHCHECKS_DISCOVERY_PING_URL'], 'verify-commercial.yml': ['HEALTHCHECKS_COMMERCIAL_PING_URL'] };
const secretNames = (text) => [...new Set([...text.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]))].sort();
const validationStep = (text) => prodJob(text).split(/\n {6}- name: /)[1];
const validationScript = (text) => {
  const step = validationStep(text);
  const lines = step.slice(step.indexOf('        run: |\n') + '        run: |\n'.length).split('\n');
  const body = [];
  for (const line of lines) {
    if (line.trim() === '') { body.push(''); continue; }
    if (!line.startsWith('          ')) break;
    body.push(line.slice(10));
  }
  return body.join('\n');
};
const FAKE = Object.fromEntries([...REQUIRED_SECRETS, 'TICKETMASTER_API_KEY'].map((n) => [n, `valor-ficticio-${n.toLowerCase()}`]));
FAKE.NEXT_PUBLIC_SUPABASE_URL = `https://${PRODUCTION_REF}.supabase.co`;
// Mismo intérprete que GitHub Actions usa para `run` (bash --noprofile --norc -eo pipefail).
const runValidation = (text, env) => {
  const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', validationScript(text)], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
const assertNoValues = (out) => {
  for (const [n, v] of Object.entries(FAKE)) if (n !== 'NEXT_PUBLIC_SUPABASE_URL') assert.ok(!out.includes(v), `no muestra el valor de ${n}`);
};

for (const name of Object.keys(PRODUCTION)) {
  test(`${name}: cada job productivo usa el entorno production`, () => {
    const text = read(name);
    const jobs = text.slice(text.indexOf('\njobs:\n'));
    const jobNames = [...jobs.matchAll(/^ {2}([a-z][\w-]*):\s*$/gm)].map((m) => m[1]);
    const envs = [...text.matchAll(/^ {4}environment:\s*(\S+)\s*$/gm)].map((m) => m[1]);
    assert.ok(jobNames.length > 0);
    // `coordinate` no usa entorno ni secretos (lo exige external-scheduler-workflows.test.mjs); el resto de jobs, sí production.
    assert.deepEqual(jobNames[0], 'coordinate');
    assert.deepEqual(envs, jobNames.slice(1).map(() => 'production'));
    assert.doesNotMatch(text.slice(text.indexOf('\n  coordinate:\n'), text.search(/\n {2}(discover|verify):\n/)), /environment:|secrets\./, 'coordinate sin entorno ni secretos');
  });

  test(`${name}: solo usa secretos productivos clasificados`, () => {
    const text = read(name);
    assert.deepEqual(secretNames(prodJob(text)), [...REQUIRED_SECRETS, ...OPTIONAL_SECRETS[name], ...MONITORING_SECRETS[name]].sort());
    const step = validationStep(text);
    for (const n of [...REQUIRED_SECRETS, ...OPTIONAL_SECRETS[name]]) {
      assert.ok(step.includes(`${n}: \${{ secrets.${n} }}`), `la validación recibe ${n}`);
    }
    assert.doesNotMatch(validationScript(text), /\$\{\{/, 'el script de validación no interpola expresiones');
    assert.doesNotMatch(validationScript(text), /set -x|printenv|env\b|echo "\$\{?!?(NEXT_PUBLIC|SUPABASE|TICKETMASTER)/, 'no imprime valores');
  });

  test(`${name}: la validación acepta solo producción con credenciales obligatorias`, () => {
    const text = read(name);
    const ok = runValidation(text, FAKE);
    assert.equal(ok.status, 0, ok.out);
    assertNoValues(ok.out);
    for (const url of ['', 'https://otro-proyecto.supabase.co', `https://${STAGING_REF}.supabase.co`, `https://${PRODUCTION_REF}.supabase.co.evil.example`, `http://${PRODUCTION_REF}.supabase.co`]) {
      const r = runValidation(text, { ...FAKE, NEXT_PUBLIC_SUPABASE_URL: url });
      assert.equal(r.status, 1, `URL rechazada: "${url}"`);
      assert.match(r.out, /::error::Destino Supabase ausente o distinto/);
      assertNoValues(r.out);
    }
    const withoutUrl = Object.fromEntries(Object.entries(FAKE).filter(([k]) => k !== 'NEXT_PUBLIC_SUPABASE_URL'));
    assert.equal(runValidation(text, withoutUrl).status, 1, 'URL no definida');
    for (const n of REQUIRED_SECRETS.slice(1)) {
      for (const env of [{ ...FAKE, [n]: '' }, Object.fromEntries(Object.entries(FAKE).filter(([k]) => k !== n))]) {
        const r = runValidation(text, env);
        assert.equal(r.status, 1, `falta ${n}`);
        assert.match(r.out, new RegExp(`::error::Faltan credenciales obligatorias:.*\\b${n}\\b`));
        assertNoValues(r.out);
      }
    }
  });
}

// Paso de autenticación del usuario técnico (solo ensayo): se ejecuta el script
// real del YAML con un fetch simulado; nunca contacta Supabase.
const AUTH_STEP = 'Comprobar autenticación del usuario técnico (solo ensayo)';
const stepNamed = (text, name) => prodJob(text).split(/\n {6}- name: /).find((s) => s.startsWith(name));
const stepScript = (step) => {
  const lines = step.slice(step.indexOf('        run: |\n') + '        run: |\n'.length).split('\n');
  const body = [];
  for (const line of lines) {
    if (line.trim() === '') { body.push(''); continue; }
    if (!line.startsWith('          ')) break;
    body.push(line.slice(10));
  }
  return body.join('\n');
};
const TECH_ID = '11111111-2222-3333-4444-555555555555';
const AUTH_ENV = {
  RADARRISAS_WRITE_ENABLED: 'false',
  NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_REF}.supabase.co`,
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_valor-ficticio',
  SUPABASE_AUTOMATION_EMAIL: 'tecnico-ficticio@example.test',
  SUPABASE_AUTOMATION_PASSWORD: 'contrasena-ficticia',
  RADARRISAS_AUTOMATION_USER_ID: TECH_ID,
};
const stubDir = mkdtempSync(join(tmpdir(), 'radarrisas-auth-stub-'));
const stubFile = join(stubDir, 'fetch-stub.mjs');
writeFileSync(stubFile, `
import { appendFileSync } from 'node:fs';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const base = 'https://${PRODUCTION_REF}.supabase.co';
const e = process.env;
globalThis.fetch = async (url, init = {}) => {
  appendFileSync(e.FAKE_LOG, (init.method ?? 'GET') + ' ' + url.replace(base, '') + '\\n');
  if (!url.startsWith(base)) return new Response('', { status: 599 });
  if (url.includes('/auth/v1/token?grant_type=password')) {
    const body = JSON.parse(init.body);
    if (init.headers.apikey !== 'sb_publishable_valor-ficticio' || body.password !== 'contrasena-ficticia') {
      return new Response(JSON.stringify({ error_code: 'invalid_credentials' }), { status: 400 });
    }
    const claims = { iss: e.FAKE_ISS ?? base + '/auth/v1', role: e.FAKE_ROLE ?? 'radarrisas_automation', sub: e.FAKE_SUB ?? '${TECH_ID}', session_id: 's1' };
    return new Response(JSON.stringify({ access_token: 'h.' + b64(claims) + '.token-ficticio', refresh_token: 'refresh-ficticio' }), { status: 200 });
  }
  if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: e.FAKE_SUB ?? '${TECH_ID}' }), { status: 200 });
  if (url.includes('/auth/v1/logout?scope=local')) return new Response(null, { status: Number(e.FAKE_LOGOUT ?? 204) });
  return new Response('', { status: 599 });
};
`);
const runAuth = (text, overrides = {}) => {
  const log = join(stubDir, `calls-${Math.random().toString(36).slice(2)}.log`);
  writeFileSync(log, '');
  const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', stepScript(stepNamed(text, AUTH_STEP))], {
    env: { PATH: process.env.PATH, NODE_OPTIONS: `--import=${pathToFileURL(stubFile).href}`, FAKE_LOG: log, ...AUTH_ENV, ...overrides },
    encoding: 'utf8',
  });
  const out = `${r.stdout}${r.stderr}`;
  for (const secret of ['contrasena-ficticia', 'token-ficticio', 'refresh-ficticio', 'tecnico-ficticio', 'sb_publishable_valor-ficticio']) {
    assert.ok(!out.includes(secret), 'no muestra credenciales ni tokens');
  }
  return { status: r.status, out, calls: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) };
};
const LOGIN = 'POST /auth/v1/token?grant_type=password';
const FULL = [LOGIN, 'GET /auth/v1/user', 'POST /auth/v1/logout?scope=local'];

test('el paso de autenticación es idéntico en ambos workflows y va antes de descargar código', () => {
  const [a, b] = Object.keys(PRODUCTION).map((n) => read(n));
  assert.equal(stepNamed(a, AUTH_STEP), stepNamed(b, AUTH_STEP));
  for (const text of [a, b]) {
    const names = prodJob(text).split(/\n {6}- name: /).slice(1).map((s) => s.split('\n')[0]);
    assert.deepEqual(names.slice(0, 3), ['Validar proyecto Supabase de producción', AUTH_STEP, 'Descargar repositorio']);
    const step = stepNamed(text, AUTH_STEP);
    const writeExpr = (s) => s.match(/RADARRISAS_WRITE_ENABLED: (\$\{\{.+\}\})/)[1];
    const applyStep = prodJob(text).split(/\n {6}- name: /).find((s) => s.includes('npm run automation:apply'));
    assert.equal(writeExpr(step), writeExpr(applyStep), 'mismo criterio de escritura que el paso de aplicación');
    assert.doesNotMatch(step, /secrets\.NEXT_PUBLIC_SUPABASE_ANON_KEY|SERVICE_ROLE|STAGING_|rest\/v1|\/rpc\//);
    assert.doesNotMatch(stepScript(step), /console\.(log|error)\([^)]*(password|email|apiKey|access_token|refresh_token|session\b)/);
  }
});

for (const name of Object.keys(PRODUCTION)) {
  test(`${name}: autenticación correcta en ensayo, sin datos de la aplicación y cerrando solo su sesión`, () => {
    const r = runAuth(read(name));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /Usuario técnico autenticado en producción/);
    assert.deepEqual(r.calls, FULL);
  });

  test(`${name}: la autenticación falla de forma explícita ante cada anomalía`, () => {
    const text = read(name);
    const cases = [
      [{ SUPABASE_AUTOMATION_PASSWORD: 'otra' }, /rechazó el inicio de sesión \(HTTP 400, invalid_credentials\)/, [LOGIN]],
      [{ FAKE_ROLE: 'authenticated' }, /Rol inesperado: authenticated/, FULL],
      [{ FAKE_ISS: `https://${STAGING_REF}.supabase.co/auth/v1` }, /emisor del token no es el proyecto de producción/, FULL],
      [{ FAKE_SUB: '99999999-2222-3333-4444-555555555555' }, /no es la identidad técnica esperada/, FULL],
      [{ FAKE_LOGOUT: '500' }, /No se pudo cerrar la sesión de prueba \(HTTP 500\)/, FULL],
      [{ RADARRISAS_AUTOMATION_USER_ID: '' }, /Falta la variable RADARRISAS_AUTOMATION_USER_ID/, []],
      [{ SUPABASE_AUTOMATION_PASSWORD: '' }, /Faltan credenciales de autenticación/, []],
      [{ NEXT_PUBLIC_SUPABASE_URL: `https://${STAGING_REF}.supabase.co` }, /Destino Supabase distinto/, []],
    ];
    for (const [overrides, message, calls] of cases) {
      const r = runAuth(text, overrides);
      assert.equal(r.status, 1, `${JSON.stringify(overrides)}: ${r.out}`);
      assert.match(r.out, /::error::/);
      assert.match(r.out, message);
      assert.deepEqual(r.calls, calls, `${JSON.stringify(overrides)}: llamadas`);
    }
  });

  test(`${name}: con escritura no duplica la autenticación`, () => {
    for (const value of ['true', ' TRUE ']) {
      const r = runAuth(read(name), { RADARRISAS_WRITE_ENABLED: value, SUPABASE_AUTOMATION_PASSWORD: '' });
      assert.equal(r.status, 0, r.out);
      assert.match(r.out, /Modo escritura: la autenticación la realiza el paso de aplicación/);
      assert.deepEqual(r.calls, []);
    }
  });
}

test('discover-events.yml: Ticketmaster es una fuente opcional', () => {
  const text = read('discover-events.yml');
  const r = runValidation(text, { ...FAKE, TICKETMASTER_API_KEY: '' });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /::warning::Fuente opcional sin credencial: TICKETMASTER_API_KEY/);
  assertNoValues(r.out);
  assert.doesNotMatch(runValidation(text, FAKE).out, /::warning::/);
});

for (const name of STAGING_ONLY) {
  test(`${name}: es manual, aislado y sin secretos productivos`, () => {
    const text = read(name);
    assert.deepEqual(crons(text), [], 'staging no tiene cron');
    assert.doesNotMatch(text, /^\s*schedule:/m);
    assert.doesNotMatch(text, new RegExp(PRODUCTION_REF));
    assert.doesNotMatch(text, productionSecretRefs);
    assert.doesNotMatch(text, /vars\.RADARRISAS_WRITE_ENABLED/);
    assert.doesNotMatch(text, /environment:\s*production/, 'staging no usa el entorno production');
    const ifs = jobIfs(text);
    assert.ok(ifs.length > 0 && ifs.every((cond) => cond.includes("github.ref == 'refs/heads/codex/fase2-p0'")), 'cada job se limita a la rama de desarrollo');
    assert.doesNotMatch(text, /refs\/heads\/main/);
  });
}

test('todo workflow que usa credenciales de escritura declara su proyecto esperado', () => {
  for (const name of [...Object.keys(PRODUCTION), ...STAGING_ONLY]) {
    const text = read(name);
    if (!/AUTOMATION_PASSWORD|VERIFIER_PASSWORD/.test(text)) continue;
    const ref = name in PRODUCTION ? PRODUCTION_REF : STAGING_REF;
    assert.ok(text.includes(`https://${ref}.supabase.co`) || text.includes(`RADARRISAS_EXPECTED_SUPABASE_PROJECT: ${ref}`), `${name} debe fijar ${ref}`);
  }
});

test('los nombres y grupos de concurrencia de staging no colisionan con producción', () => {
  const group = (t) => t.match(/concurrency:\s*\n\s*group:\s*(\S+)/)?.[1];
  const prodGroups = Object.keys(PRODUCTION).map((n) => group(read(n)));
  for (const name of ['staging-discover-events.yml', 'staging-verify-commercial.yml']) {
    const text = read(name);
    assert.match(text, /^name: "\[staging\] /m);
    assert.ok(!prodGroups.includes(group(text)));
  }
});

test('staging-discover-events.yml: el push solo registra el workflow y no ejecuta ningún job', () => {
  const text = read('staging-discover-events.yml');
  const on = text.slice(text.indexOf('\non:\n'), text.indexOf('\npermissions:'));
  assert.match(on, /\n {2}push:\n {4}branches:\n {6}- codex\/fase2-p0\n {4}paths:\n {6}- \.github\/workflows\/staging-discover-events\.yml\n {2}workflow_dispatch:/, 'push limitado a la rama y a la ruta del propio workflow');
  // Solo push (registro) y workflow_dispatch como disparadores; los valores de
  // las entradas (p. ej. la opción external_schedule) no son disparadores.
  const triggers = [...on.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]);
  assert.deepEqual(triggers, ['push', 'workflow_dispatch']);
  assert.doesNotMatch(on, /^\s*-?\s*cron:|paths-ignore|branches-ignore|tags/m);
  const jobs = text.slice(text.indexOf('\njobs:\n'));
  const jobNames = [...jobs.matchAll(/^ {2}([a-z][\w-]*):\s*$/gm)].map((m) => m[1]);
  const ifs = jobIfs(text);
  assert.ok(jobNames.length >= 2 && ifs.length === jobNames.length, 'cada job declara su condición');
  assert.ok(ifs.every((cond) => cond.includes("github.event_name == 'workflow_dispatch'")), 'cada job exige workflow_dispatch');
});

for (const name of Object.keys(PRODUCTION)) {
  test(`${name}: solo el propietario puede despachar con escritura; cron y ensayos intactos`, () => {
    const text = read(name);
    const jobIf = jobIfs(text)[1].replace(/^"|"$/g, ''); // el job productivo es el segundo (tras coordinate)
    const writeExprs = [...text.matchAll(/RADARRISAS_WRITE_ENABLED: (\$\{\{.+\}\})/g)].map((m) => m[1]);
    assert.equal(writeExprs.length, 3);
    for (const e of writeExprs) assert.equal(e, PRODUCTION_WRITE_EXPR);
    const main = 'refs/heads/main';
    const owner = { actor_id: OWNER_ACTOR_ID, actor: 'propietario', triggering_actor: 'propietario' };
    const other = { actor_id: '1234', actor: 'colaborador', triggering_actor: 'colaborador' };
    const app = { actor_id: '987654', actor: 'radarrisas-scheduler[bot]', triggering_actor: 'radarrisas-scheduler[bot]' };
    const rerunByOther = { ...owner, triggering_actor: 'colaborador' };
    const cases = [
      // [descripción, github, inputs, vars, job se ejecuta, modo de escritura]
      ['cron con interruptor activo', { event_name: 'schedule', ref: main, ...app }, {}, { RADARRISAS_WRITE_ENABLED: 'true' }, true, 'true'],
      ['cron con interruptor apagado', { event_name: 'schedule', ref: main, ...app }, {}, { RADARRISAS_WRITE_ENABLED: 'false' }, true, 'false'],
      ['ensayo manual del propietario', { event_name: 'workflow_dispatch', ref: main, ...owner }, { write_enabled: false }, {}, true, 'false'],
      ['ensayo manual de otro actor', { event_name: 'workflow_dispatch', ref: main, ...other }, { write_enabled: false }, {}, true, 'false'],
      ['ensayo despachado por una GitHub App', { event_name: 'workflow_dispatch', ref: main, ...app }, { write_enabled: false }, { RADARRISAS_WRITE_ENABLED: 'true' }, true, 'false'],
      ['escritura manual del propietario', { event_name: 'workflow_dispatch', ref: main, ...owner }, { write_enabled: true }, { RADARRISAS_WRITE_ENABLED: 'false' }, true, 'true'],
      ['escritura manual de otro actor', { event_name: 'workflow_dispatch', ref: main, ...other }, { write_enabled: true }, {}, false, 'false'],
      ['escritura forzada por una GitHub App', { event_name: 'workflow_dispatch', ref: main, ...app }, { write_enabled: true }, { RADARRISAS_WRITE_ENABLED: 'true' }, false, 'false'],
      ['re-ejecución por otro actor', { event_name: 'workflow_dispatch', ref: main, ...rerunByOther }, { write_enabled: true }, {}, false, 'false'],
      ['escritura del propietario fuera de main', { event_name: 'workflow_dispatch', ref: 'refs/heads/otra', ...owner }, { write_enabled: true }, {}, false, 'true'],
    ];
    for (const [label, github, inputs, vars, runs, mode] of cases) {
      const ctx = { github, inputs, vars };
      assert.equal(Boolean(evalExpr(jobIf, ctx)), runs, `${label}: ejecución del job`);
      assert.equal(String(evalExpr(writeExprs[0], ctx)), mode, `${label}: modo`);
    }
  });
}
