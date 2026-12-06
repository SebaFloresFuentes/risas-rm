import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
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
const jobIfs = (text) => [...text.matchAll(/^ {4}if:\s*(.+)$/gm)].map((m) => m[1].trim());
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
    assert.deepEqual(jobIfs(text), ["github.ref == 'refs/heads/main'"], 'cada job productivo se limita a main');
    assert.match(text, /vars\.RADARRISAS_WRITE_ENABLED/, 'interruptor de escrituras productivo');
    assert.doesNotMatch(text, new RegExp(STAGING_REF), 'no apunta a staging');
    assert.doesNotMatch(text, /environment:\s*staging/);
    assert.doesNotMatch(text, /secrets\.STAGING_/);
    assert.doesNotMatch(text, /codex\/fase2-p0/);
    assert.doesNotMatch(text, /SERVICE_ROLE/);
  });

  test(`${name}: valida el proyecto de producción antes de cualquier paso`, () => {
    const text = read(name);
    const steps = text.split(/\n {6}- name: /).slice(1);
    assert.match(steps[0], /^Validar proyecto Supabase de producción/);
    assert.ok(steps[0].includes(`"https://${PRODUCTION_REF}.supabase.co"`));
    assert.match(steps[0], /exit 1/);
  });
}

// Secretos productivos: obligatorios para operar y opcionales por fuente.
const REQUIRED_SECRETS = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_AUTOMATION_EMAIL', 'SUPABASE_AUTOMATION_PASSWORD'];
const OPTIONAL_SECRETS = { 'discover-events.yml': ['TICKETMASTER_API_KEY'], 'verify-commercial.yml': [] };
const secretNames = (text) => [...new Set([...text.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]))].sort();
const validationStep = (text) => text.split(/\n {6}- name: /)[1];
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
    assert.deepEqual(envs, jobNames.map(() => 'production'));
  });

  test(`${name}: solo usa secretos productivos clasificados`, () => {
    const text = read(name);
    assert.deepEqual(secretNames(text), [...REQUIRED_SECRETS, ...OPTIONAL_SECRETS[name]].sort());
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
  assert.doesNotMatch(on, /pull_request|schedule|workflow_run|repository_dispatch|paths-ignore|branches-ignore|tags/);
  const jobs = text.slice(text.indexOf('\njobs:\n'));
  const jobNames = [...jobs.matchAll(/^ {2}([a-z][\w-]*):\s*$/gm)].map((m) => m[1]);
  const ifs = jobIfs(text);
  assert.ok(jobNames.length >= 2 && ifs.length === jobNames.length, 'cada job declara su condición');
  assert.ok(ifs.every((cond) => cond.includes("github.event_name == 'workflow_dispatch'")), 'cada job exige workflow_dispatch');
});
