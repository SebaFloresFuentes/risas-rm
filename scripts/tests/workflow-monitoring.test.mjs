import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, chmodSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// C.3: resumen por ejecución y aviso a Healthchecks. Se ejecutan los scripts
// reales del YAML con un curl simulado; nunca se contacta ningún servicio.
const dir = new URL('../../.github/workflows/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), 'utf8');
const steps = (text) => text.split(/\n {6}- name: /);
const stepNamed = (text, name) => steps(text).find((s) => s.startsWith(name));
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

const PRODUCTION = { 'discover-events.yml': 'HEALTHCHECKS_DISCOVERY_PING_URL', 'verify-commercial.yml': 'HEALTHCHECKS_COMMERCIAL_PING_URL' };
// Los workflows de staging solo existen en la rama de desarrollo; en main se omiten.
const STAGING = Object.fromEntries(Object.entries({ 'staging-discover-events.yml': 'STAGING_HEALTHCHECKS_DISCOVERY_PING_URL', 'staging-verify-commercial.yml': 'STAGING_HEALTHCHECKS_COMMERCIAL_PING_URL' })
  .filter(([name]) => existsSync(new URL(name, dir))));
const PING = 'Notificar a Healthchecks';
const SUMMARY = 'Publicar resumen de la ejecución';
const PING_IF = "always() && (github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && (inputs.write_enabled || (inputs.trigger == 'external_schedule' && github.actor_id == '366163256' && vars.RADARRISAS_EXTERNAL_WRITE_ENABLED == 'true' && vars.RADARRISAS_WRITE_ENABLED == 'true'))))";
const GOOD_URL = 'https://hc-ping.com/0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';

const work = mkdtempSync(join(tmpdir(), 'radarrisas-monitoring-'));
const bin = join(work, 'bin');
mkdirSync(bin);
writeFileSync(join(bin, 'curl'), '#!/bin/bash\nprintf "%s\\n" "$*" >> "$CURL_ARGS"\ncat >> "$CURL_STDIN"\nexit "${CURL_EXIT:-0}"\n');
chmodSync(join(bin, 'curl'), 0o755);

const runPing = (text, name, env) => {
  const id = Math.random().toString(36).slice(2);
  const args = join(work, `args-${id}`), stdin = join(work, `stdin-${id}`);
  const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', stepScript(stepNamed(text, name))], {
    env: { PATH: `${bin}:${process.env.PATH}`, CURL_ARGS: args, CURL_STDIN: stdin, ...env }, encoding: 'utf8',
  });
  return {
    status: r.status, out: `${r.stdout}${r.stderr}`,
    args: existsSync(args) ? readFileSync(args, 'utf8') : '',
    stdin: existsSync(stdin) ? readFileSync(stdin, 'utf8') : '',
  };
};

for (const [name, secret] of Object.entries(PRODUCTION)) {
  test(`${name}: resumen y aviso son los últimos pasos y el secreto solo llega al aviso`, () => {
    const text = read(name);
    const names = steps(text).slice(1).map((s) => s.split('\n')[0]);
    assert.deepEqual(names.slice(-2), [SUMMARY, PING]);
    const ping = stepNamed(text, PING);
    assert.match(ping, new RegExp(`\\n {8}if: ${PING_IF.replace(/[()|.*?[\]\\]/g, '\\$&')}\\n`), 'solo ciclos programados o con escritura');
    assert.ok(ping.includes(`HEALTHCHECKS_PING_URL: \${{ secrets.${secret} }}`));
    assert.equal(text.split(`secrets.${secret}`).length - 1, 1, 'el secreto se referencia una sola vez');
    assert.doesNotMatch(ping, /continue-on-error/, 'el script ya tolera fallos sin ocultar errores de sintaxis');
    const summary = stepNamed(text, SUMMARY);
    assert.match(summary, /\n {8}if: always\(\)\n/);
    assert.doesNotMatch(summary, /secrets\./, 'el resumen no recibe secretos');
    const writeExpr = (s) => s.match(/RADARRISAS_WRITE_ENABLED: (\$\{\{.+\}\})/)[1];
    const apply = steps(text).find((s) => s.includes('npm run automation:apply'));
    assert.equal(writeExpr(summary), writeExpr(apply), 'mismo criterio de escritura que el paso de aplicación');
    assert.doesNotMatch(text, /retention-days: (?!90\b)/, 'artefactos productivos con 90 días de retención');
  });
}

test('el aviso y el resumen son idénticos en los dos workflows productivos salvo secreto y archivos', () => {
  const [a, b] = Object.keys(PRODUCTION).map(read);
  assert.equal(stepNamed(a, PING).replaceAll('DISCOVERY', 'X'), stepNamed(b, PING).replaceAll('COMMERCIAL', 'X'));
  assert.equal(stepScript(stepNamed(a, SUMMARY)), stepScript(stepNamed(b, SUMMARY)));
});

for (const [name, secret] of Object.entries(STAGING)) {
  test(`${name}: el aviso de staging usa solo su secreto STAGING_`, () => {
    const text = read(name);
    const ping = stepNamed(text, `${PING} (staging)`);
    assert.ok(ping, 'existe el paso de aviso');
    assert.ok(ping.includes(`HEALTHCHECKS_PING_URL: \${{ secrets.${secret} }}`));
    assert.doesNotMatch(text, /secrets\.HEALTHCHECKS_/, 'no usa los secretos de producción');
  });
}

if ('staging-discover-events.yml' in STAGING) {
  test('staging-discover-events.yml: publica el mismo resumen que producción, antes del aviso', () => {
    const text = read('staging-discover-events.yml');
    assert.equal(stepScript(stepNamed(text, SUMMARY)), stepScript(stepNamed(read('discover-events.yml'), SUMMARY)));
    const job = text.slice(0, text.indexOf('\n  verify-associated:'));
    const names = steps(job).slice(1).map((s) => s.split('\n')[0]);
    assert.deepEqual(names.slice(-2), [SUMMARY, `${PING} (staging)`]);
    assert.doesNotMatch(stepNamed(text, SUMMARY), /secrets\./);
  });
}

const allPingSteps = [...Object.keys(PRODUCTION).map((n) => [n, PING]), ...Object.keys(STAGING).map((n) => [n, `${PING} (staging)`])];
for (const [name, step] of allPingSteps) {
  test(`${name}: el aviso envía éxito o fallo sin exponer la URL`, () => {
    const text = read(name);
    const ok = runPing(text, step, { HEALTHCHECKS_PING_URL: GOOD_URL, JOB_STATUS: 'success' });
    assert.equal(ok.status, 0, ok.out);
    assert.equal(ok.stdin, `url = "${GOOD_URL}"\n`);
    for (const status of ['failure', 'cancelled']) {
      const r = runPing(text, step, { HEALTHCHECKS_PING_URL: GOOD_URL, JOB_STATUS: status });
      assert.equal(r.status, 0, r.out);
      assert.equal(r.stdin, `url = "${GOOD_URL}/fail"\n`);
    }
    for (const r of [ok]) {
      assert.ok(!r.args.includes('hc-ping.com'), 'la URL no va en los argumentos de curl');
      assert.match(r.args, /-K -/);
      assert.ok(!r.out.includes(GOOD_URL), 'la URL no aparece en la salida');
    }
  });

  test(`${name}: el aviso no envía nada sin URL válida y nunca hace fallar el job`, () => {
    const text = read(name);
    for (const url of ['', 'http://hc-ping.com/abc', 'https://hc-ping.com.evil.example/abc', 'https://evil.example/https://hc-ping.com/abc', 'https://hc-ping.com/abc"\nurl = "https://evil.example', 'https://hc-ping.com/']) {
      const r = runPing(text, step, { HEALTHCHECKS_PING_URL: url, JOB_STATUS: 'success' });
      assert.equal(r.status, 0, r.out);
      assert.equal(r.args, '', `no llama a curl con ${JSON.stringify(url)}`);
      assert.match(r.out, /::(warning|notice)::/);
    }
    const down = runPing(text, step, { HEALTHCHECKS_PING_URL: GOOD_URL, JOB_STATUS: 'success', CURL_EXIT: '7' });
    assert.equal(down.status, 0, down.out);
    assert.match(down.out, /::warning::No se pudo notificar/);
    assert.ok(!down.out.includes(GOOD_URL));
  });
}

for (const name of Object.keys(PRODUCTION)) {
  test(`${name}: el resumen publica solo conteos y modos`, () => {
    const text = read(name);
    const cwd = mkdtempSync(join(work, 'summary-'));
    mkdirSync(join(cwd, 'data'));
    const files = stepNamed(text, SUMMARY).match(/RADARRISAS_SUMMARY_FILES: (.+)\n/)[1].split(/\s+/);
    // Primer archivo con resumen y datos sensibles de ejemplo; el resto, ausentes.
    writeFileSync(join(cwd, files[0]), JSON.stringify({ summary: { total: 40, errors: 0, writesEnabled: false, note: 'Comediante Secreto' }, events: [{ comedian: 'Comediante Secreto' }] }));
    writeFileSync(join(cwd, files[1]), JSON.stringify({ total: 3, failures: [{ url: 'https://ejemplo.test/privado' }], events: [] }));
    const summaryFile = join(cwd, 'summary.md');
    const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', stepScript(stepNamed(text, SUMMARY))], {
      cwd, encoding: 'utf8',
      env: { PATH: process.env.PATH, GITHUB_STEP_SUMMARY: summaryFile, GITHUB_WORKFLOW: 'RadarRisas', GITHUB_EVENT_NAME: 'schedule', RADARRISAS_WRITE_ENABLED: ' TRUE ', RADARRISAS_SUMMARY_FILES: files.join(' '), JOB_STATUS: 'success' },
    });
    assert.equal(r.status, 0, r.stderr);
    const md = readFileSync(summaryFile, 'utf8');
    assert.match(md, /Evento: schedule · Modo: escritura · Estado del job: success/);
    assert.ok(md.includes(`${files[0]}: total=40, errors=0, writesEnabled=false`));
    assert.ok(md.includes(`${files[1]}: total=3, failures=1`));
    for (const missing of files.slice(2)) assert.ok(md.includes(`${missing}: no generado`));
    const absent = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', stepScript(stepNamed(text, SUMMARY))], {
      cwd: work, encoding: 'utf8',
      env: { PATH: process.env.PATH, GITHUB_STEP_SUMMARY: join(cwd, 'absent.md'), GITHUB_WORKFLOW: 'RadarRisas', GITHUB_EVENT_NAME: 'workflow_dispatch', RADARRISAS_WRITE_ENABLED: 'false', RADARRISAS_SUMMARY_FILES: files.join(' '), JOB_STATUS: 'failure' },
    });
    assert.equal(absent.status, 0, 'sin archivos (fallo antes de descargar código) el resumen no falla');
    const absentMd = readFileSync(join(cwd, 'absent.md'), 'utf8');
    assert.match(absentMd, /Modo: ensayo · Estado del job: failure/);
    for (const f of files) assert.ok(absentMd.includes(`${f}: no generado`));
    assert.ok(!md.includes('Comediante Secreto') && !md.includes('ejemplo.test'), 'sin datos de eventos ni URL');
  });
}

// El aviso productivo solo se envía en ciclos reales: programados, con escritura del
// propietario o externos con escritura efectiva. Se evalúa la condición real del YAML.
for (const name of Object.keys(PRODUCTION)) {
  test(`${name}: la condición del aviso distingue ciclos reales de ensayos (matriz de identidad y variables)`, () => {
    const cond = stepNamed(read(name), PING).match(/\n {8}if: (.+)\n/)[1];
    const evaluate = (ctx) => new Function('github', 'inputs', 'vars', 'always', `return Boolean(${cond});`)(
      { event_name: 'workflow_dispatch', actor_id: '0', ...ctx.github }, { write_enabled: false, trigger: '', ...ctx.inputs }, { ...ctx.vars }, () => true,
    );
    const BOT = { actor_id: '366163256' }, OWNER = { actor_id: '49701603' };
    const external = { trigger: 'external_schedule' };
    const both = { RADARRISAS_EXTERNAL_WRITE_ENABLED: 'true', RADARRISAS_WRITE_ENABLED: 'true' };
    const cases = [
      ['cron de GitHub', { github: { event_name: 'schedule' } }, true],
      ['escritura manual del propietario', { github: OWNER, inputs: { write_enabled: true } }, true],
      ['ensayo manual', { github: OWNER }, false],
      ['ensayo manual con trigger externo', { github: OWNER, inputs: external }, false],
      ['bot sin variables (ensayo, como la prueba del 13-12)', { github: BOT, inputs: external }, false],
      ['bot con solo la variable externa', { github: BOT, inputs: external, vars: { RADARRISAS_EXTERNAL_WRITE_ENABLED: 'true' } }, false],
      ['bot con solo el interruptor general', { github: BOT, inputs: external, vars: { RADARRISAS_WRITE_ENABLED: 'true' } }, false],
      ['bot con la variable externa en false', { github: BOT, inputs: external, vars: { ...both, RADARRISAS_EXTERNAL_WRITE_ENABLED: 'false' } }, false],
      ['bot con el interruptor general en false', { github: BOT, inputs: external, vars: { ...both, RADARRISAS_WRITE_ENABLED: 'false' } }, false],
      ['bot con ambas variables (ciclo externo con escritura)', { github: BOT, inputs: external, vars: both }, true],
      ['bot con ambas variables pero sin trigger externo', { github: BOT, vars: both }, false],
      ['otro actor con trigger externo y ambas variables', { github: { actor_id: '1' }, inputs: external, vars: both }, false],
      ['propietario con trigger externo y ambas variables', { github: OWNER, inputs: external, vars: both }, false],
    ];
    for (const [label, ctx, expected] of cases) assert.equal(evaluate(ctx), expected, label);
  });
}
