import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// Modalidad «solo_cerrojo» de [staging] Descubrimiento de eventos: solo autentica al usuario técnico de staging y
// consulta la RPC de estado del cerrojo. Todo lo demás del workflow queda excluido y el comportamiento normal no cambia.
const path = '.github/workflows/staging-discover-events.yml';
const text = readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const SOLO = ['solo-cerrojo-validar', 'solo-cerrojo'];
const OLD = ['coordinate', 'discover', 'verify-associated', 'verify-guard', 'verify-only', 'resultado-global', 'shadow-verify'];
const jobNames = [...text.matchAll(/\n  ([a-z][\w-]*):\n/g)].map((m) => m[1]).filter((n) => [...OLD, ...SOLO].includes(n));
const job = (name) => {
  const start = text.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `existe ${name}`);
  const next = text.slice(start + 3).search(/\n  [a-z][\w-]*:\n/);
  return text.slice(start, next < 0 ? undefined : start + 3 + next);
};
const code = (s) => s.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n'); // sin comentarios
const jobIf = (name) => job(name).match(/\n    if: (.+)\n/)[1];
const evalIf = (expr, ctx) => {
  const body = expr.replace(/always\(\)/g, 'true').replace(/!=/g, '!==').replace(/([^!=])==([^=])/g, '$1===$2');
  assert.ok(!/[^\w\s.'()!=&|-]/.test(body.replace(/'[^']*'/g, "''")), `expresión no soportada: ${body}`);
  return new Function('github', 'inputs', 'needs', `return (${body});`)(ctx.github, ctx.inputs, ctx.needs);
};

// Condiciones de los siete trabajos previos, tal como estaban antes de añadir la modalidad.
const ORIGINAL_IF = {
  coordinate: "github.ref == 'refs/heads/codex/fase2-p0' && github.event_name == 'workflow_dispatch' && inputs.verify_only_run_id == ''",
  discover: "github.ref == 'refs/heads/codex/fase2-p0' && github.event_name == 'workflow_dispatch' && needs.coordinate.outputs.proceed == 'true' && (inputs.trigger != 'external_schedule' || (github.actor_id == '366163256' && github.triggering_actor == github.actor && github.run_attempt == '1' && !inputs.write_enabled && !inputs.c2_synthetic_run))",
  'verify-associated': "github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/codex/fase2-p0' && inputs.c2_synthetic_run",
  'resultado-global': "always() && github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/codex/fase2-p0' && needs.discover.result != 'skipped'",
};
const SUFFIX = ' && !inputs.solo_cerrojo';

test('la entrada solo_cerrojo es booleana, está apagada por defecto y describe su alcance', () => {
  assert.match(text, /\n {6}solo_cerrojo:\n {8}description: "[^"]*"\n {8}required: false\n {8}type: boolean\n {8}default: false\n/);
});

test('modalidad normal sin regresiones: con solo_cerrojo=false cada condición previa es exactamente la original', () => {
  for (const name of OLD) {
    const cond = jobIf(name);
    assert.ok(cond.endsWith(SUFFIX), `${name} excluye solo_cerrojo`);
    if (ORIGINAL_IF[name]) assert.equal(cond.slice(0, -SUFFIX.length), ORIGINAL_IF[name], name);
  }
  // Con la entrada ausente o falsa el sufijo no cambia ningún resultado (probado por exhaustividad).
  for (const solo of [false, undefined, null]) for (const name of OLD) {
    const base = jobIf(name).slice(0, -SUFFIX.length);
    for (const c of contexts({ solo_cerrojo: solo })) assert.equal(evalIf(jobIf(name), c), evalIf(base, c), name);
  }
});

function* contexts(extra) {
  const bools = [false, true];
  for (const write_enabled of bools) for (const c2_synthetic_run of bools) for (const shadow_mode of bools) for (const source_id_transition of bools)
    for (const trigger of ['manual', 'external_schedule']) for (const verify_only_run_id of ['', 'x'])
      for (const actor_id of ['49701603', '366163256', '1'])
        for (const proceed of ['true', 'false']) for (const dr of ['success', 'failure', 'skipped'])
          for (const ingest_ok of ['true', 'false']) for (const coverage_state of ['partial', 'complete'])
            yield {
              github: { ref: 'refs/heads/codex/fase2-p0', event_name: 'workflow_dispatch', actor_id, actor: 'a', triggering_actor: 'a', run_attempt: '1' },
              inputs: { write_enabled, c2_synthetic_run, shadow_mode, source_id_transition, trigger, verify_only_run_id, ...extra },
              needs: { coordinate: { outputs: { proceed } }, discover: { result: dr, outputs: { ingest_ok, coverage_state } } },
            };
}

test('solo_cerrojo aislada: ningún trabajo previo puede ejecutarse con solo_cerrojo=true, sea cual sea el resto de entradas y resultados', () => {
  let n = 0;
  for (const c of contexts({ solo_cerrojo: true })) for (const name of OLD) { assert.equal(evalIf(jobIf(name), c), false, `${name} ${JSON.stringify(c.inputs)}`); n++; }
  assert.ok(n > 10000);
});

test('solo_cerrojo: los trabajos de la modalidad solo existen con solo_cerrojo, en codex/fase2-p0 y por despacho manual', () => {
  for (const name of SOLO) {
    const cond = jobIf(name);
    assert.equal(cond, "github.ref == 'refs/heads/codex/fase2-p0' && github.event_name == 'workflow_dispatch' && inputs.solo_cerrojo", name);
    assert.doesNotMatch(cond, /always\(\)/);
  }
  for (const c of contexts({ solo_cerrojo: false })) for (const name of SOLO) assert.equal(evalIf(jobIf(name), c), false);
  const main = { github: { ref: 'refs/heads/main', event_name: 'workflow_dispatch' }, inputs: { solo_cerrojo: true }, needs: {} };
  const push = { github: { ref: 'refs/heads/codex/fase2-p0', event_name: 'push' }, inputs: {}, needs: {} };
  for (const name of SOLO) { assert.equal(evalIf(jobIf(name), main), false, `${name} fuera de la rama`); assert.equal(evalIf(jobIf(name), push), false, `${name} en push`); }
});

test('rechazo de combinaciones incompatibles antes de autenticar: la validación no tiene entorno, secretos ni permisos y el trabajo con secretos depende de ella', () => {
  const v = job('solo-cerrojo-validar');
  assert.doesNotMatch(v, /environment:|secrets\.|uses:|npm |curl|node /);
  assert.match(v, /\n {4}permissions: \{\}\n/);
  const s = job('solo-cerrojo');
  assert.match(s, /\n {4}needs: solo-cerrojo-validar\n/);
  assert.ok(text.indexOf('\n  solo-cerrojo-validar:') < text.indexOf('\n  solo-cerrojo:'));
});

function runValidator(env) {
  const v = job('solo-cerrojo-validar');
  const script = v.slice(v.indexOf('run: |\n') + 7).split('\n').map((l) => l.replace(/^ {10}/, '')).join('\n');
  const defaults = { IN_WRITE_ENABLED: 'false', IN_C2_SYNTHETIC_RUN: 'false', IN_SHADOW_MODE: 'false', IN_SOURCE_ID_TRANSITION: 'false', IN_TRIGGER: 'manual', IN_SLOT: '', IN_VERIFY_ONLY_RUN_ID: '', IN_VERIFY_ONLY_CONFIRMATION: '' };
  const declared = [...v.matchAll(/ {6}(IN_[A-Z0-9_]+): \$\{\{ inputs\.([a-z0-9_]+) \}\}/g)].map((m) => m[1]);
  assert.deepEqual(declared.sort(), Object.keys(defaults).sort(), 'el validador recibe todas las demás entradas');
  return spawnSync('bash', ['-c', script], { env: { PATH: process.env.PATH, ...defaults, ...env }, encoding: 'utf8' });
}
test('el validador acepta solo_cerrojo sin otras entradas y rechaza cada una de las demás, con código distinto de cero', () => {
  assert.equal(runValidator({}).status, 0);
  for (const [k, val, name] of [['IN_WRITE_ENABLED', 'true', 'write_enabled'], ['IN_C2_SYNTHETIC_RUN', 'true', 'c2_synthetic_run'], ['IN_SHADOW_MODE', 'true', 'shadow_mode'], ['IN_SOURCE_ID_TRANSITION', 'true', 'source_id_transition'],
    ['IN_TRIGGER', 'external_schedule', 'trigger'], ['IN_SLOT', 'discovery@2026-12-20T10:00Z', 'slot'], ['IN_VERIFY_ONLY_RUN_ID', '49937563816', 'verify_only_run_id'], ['IN_VERIFY_ONLY_CONFIRMATION', 'VERIFICAR-SIN-INGESTA-1', 'verify_only_confirmation']]) {
    const r = runValidator({ [k]: val });
    assert.notEqual(r.status, 0, name); assert.match(r.stdout + r.stderr, new RegExp(name), name);
  }
  assert.notEqual(runValidator({ IN_WRITE_ENABLED: 'true', IN_SHADOW_MODE: 'true' }).status, 0);
  assert.notEqual(runValidator({ IN_WRITE_ENABLED: '' }).status, 0, 'valor vacío o inesperado también se rechaza (falla cerrada)');
  assert.doesNotMatch(job('solo-cerrojo-validar'), /run: \|[\s\S]*\$\{\{/, 'sin expresiones dentro del script (sin inyección)');
});

test('ausencia de pasos con efectos externos no autorizados en la modalidad', () => {
  const s = job('solo-cerrojo');
  const steps = [...s.matchAll(/\n {6}- name: ([^\n]+)/g)].map((m) => m[1]);
  assert.equal(steps.length, 4, steps.join(' | '));
  assert.deepEqual([...s.matchAll(/(?:run|uses): ([^\n|]+)/g)].map((m) => m[1].trim()), ['actions/checkout@v6', 'actions/setup-node@v6', 'node scripts/check-engine-locked.mjs']);
  for (const body of [code(job('solo-cerrojo-validar')), code(s)]) {
    assert.doesNotMatch(body, /npm |curl|hc-ping|HEALTHCHECKS|ingest|apply-|publish(?!able)|archive|renew|RADARRISAS_WRITE_ENABLED|upload-artifact|continue-on-error|\|\| true|if: always|discover-|verify-|c2-|rpc\//i);
  }
  assert.doesNotMatch(s, /\n {6}run: .*(rpc|psql|supabase )/);
});

test('seguridad: solo entorno y secretos de staging, permisos mínimos, destino fijo y sin imprimir credenciales', () => {
  const s = job('solo-cerrojo');
  assert.match(s, /\n {4}environment: staging\n/);
  assert.doesNotMatch(s, /staging-verifier|environment: production|jfvvawackvodlvhrcndl|SERVICE_ROLE|VERIFIER|SUPABASE_SERVICE/i);
  const secrets = [...s.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]);
  assert.ok(secrets.length > 0 && secrets.every((n) => /^STAGING_SUPABASE_(URL|PUBLISHABLE_KEY|AUTOMATION_EMAIL|AUTOMATION_PASSWORD)$/.test(n)), secrets.join());
  assert.match(s, /RADARRISAS_EXPECTED_SUPABASE_PROJECT: stckxqupsgcaifpwpshv/);
  assert.match(s, /'https:\/\/stckxqupsgcaifpwpshv\.supabase\.co'/);
  assert.match(s, /\n {4}permissions:\n {6}contents: read\n {4}steps:/);
  assert.doesNotMatch(s, /actions: |contents: write|id-token|pull-requests|checks:/);
  assert.doesNotMatch(s, /echo[^\n]*\$\{?(STAGING_|SUPABASE_)|set -x|ACTIONS_STEP_DEBUG/);
  assert.match(s, /persist-credentials: false/);
  // El trabajo no instala dependencias: el script solo usa fetch y node:fs, de modo que no ejecuta código de terceros.
  const src = readFileSync(new URL('../../lib/engine-lock-check.mjs', import.meta.url), 'utf8') + readFileSync(new URL('../check-engine-locked.mjs', import.meta.url), 'utf8');
  assert.deepEqual([...src.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]).sort(), ['../lib/engine-lock-check.mjs', 'node:fs']);
});

test('fallo seguro del script: credenciales ausentes, destino no autorizado o servidor inalcanzable terminan con código 3 sin imprimir secretos', () => {
  const secret = 'S3cr3t-Prueba-No-Real';
  const base = { PATH: process.env.PATH, NEXT_PUBLIC_SUPABASE_URL: 'https://stckxqupsgcaifpwpshv.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pk-prueba', SUPABASE_AUTOMATION_EMAIL: 'tecnico@example.test', SUPABASE_AUTOMATION_PASSWORD: secret, RADARRISAS_EXPECTED_SUPABASE_PROJECT: 'stckxqupsgcaifpwpshv' };
  const run = (env) => spawnSync(process.execPath, ['scripts/check-engine-locked.mjs'], { cwd: new URL('../..', import.meta.url).pathname, env, encoding: 'utf8', timeout: 30000 });
  const missing = run({ ...base, SUPABASE_AUTOMATION_PASSWORD: '' });
  const prod = run({ ...base, NEXT_PUBLIC_SUPABASE_URL: 'https://jfvvawackvodlvhrcndl.supabase.co' });
  for (const r of [missing, prod]) { assert.equal(r.status, 3); assert.match(r.stdout, /INDETERMINATE/); assert.doesNotMatch(r.stdout + r.stderr, new RegExp(`${secret}|pk-prueba|tecnico@example`)); }
  assert.match(missing.stdout, /faltan_credenciales_de_solo_lectura/);
  assert.match(prod.stdout, /destino_supabase_no_autorizado/);
});

test('Healthchecks: sin pings en la modalidad; el ping normal sigue solo en discover (omitido con solo_cerrojo)', () => {
  assert.doesNotMatch(code(job('solo-cerrojo') + job('solo-cerrojo-validar')), /hc-ping|HEALTHCHECKS/i);
  const holders = OLD.filter((n) => /HEALTHCHECKS_DISCOVERY_PING_URL/.test(job(n)));
  assert.deepEqual(holders, ['discover']);
  assert.ok(jobIf('discover').endsWith(SUFFIX));
  // Ningún trabajo previo puede ejecutarse sin ser descendiente de `discover` o excluido por la entrada.
  assert.match(job('shadow-verify'), /needs: discover/); assert.match(job('resultado-global'), /needs: \[discover, shadow-verify\]/);
});

test('ejecución de registro por push sin cambios: mismos disparadores y todos los trabajos exigen workflow_dispatch', () => {
  assert.match(text, /\non:\n(?: {2}#[^\n]*\n)+ {2}push:\n {4}branches:\n {6}- codex\/fase2-p0\n {4}paths:\n {6}- \.github\/workflows\/staging-discover-events\.yml\n {2}workflow_dispatch:\n/);
  assert.equal((text.match(/\n {2}push:/g) ?? []).length, 1);
  assert.equal(jobNames.length, OLD.length + SOLO.length, jobNames.join());
  for (const name of [...OLD, ...SOLO]) assert.match(jobIf(name), /github\.event_name == 'workflow_dispatch'/, name);
  for (const name of [...OLD, ...SOLO]) {
    const c = { github: { ref: 'refs/heads/codex/fase2-p0', event_name: 'push', actor_id: '1', actor: 'a', triggering_actor: 'a', run_attempt: '1' }, inputs: {}, needs: { coordinate: { outputs: { proceed: 'true' } }, discover: { result: 'success', outputs: { ingest_ok: 'true', coverage_state: 'partial' } } } };
    assert.equal(evalIf(jobIf(name), c), false, `${name} no ejecuta pasos con push`);
  }
  assert.doesNotMatch(text, /\n {2}(pull_request|pull_request_target|schedule|workflow_run|issue_comment|repository_dispatch)/);
});

test('el workflow sigue siendo exclusivo de staging: sin entorno production ni secretos de producción', () => {
  assert.doesNotMatch(text, /environment: production|jfvvawackvodlvhrcndl|secrets\.(SUPABASE_AUTOMATION|NEXT_PUBLIC_SUPABASE|SUPABASE_PUBLISHABLE|HEALTHCHECKS_(COMMERCIAL|DISCOVERY)_PING_URL)/);
});
