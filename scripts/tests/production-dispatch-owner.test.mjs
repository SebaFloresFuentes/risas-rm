// Despachos manuales productivos con escritura: solo el propietario.
// Prueba independiente para la promoción del endurecimiento a main; la rama de
// fase 2 la cubre en workflow-separation.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dir = new URL('../../.github/workflows/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), 'utf8');
const PRODUCTION = {
  'discover-events.yml': ['17 12 * * *'],
  'verify-commercial.yml': ['41 */3 * * *', '13 * * * *'],
};
const crons = (text) => [...text.matchAll(/^\s*-\s*cron:\s*"([^"]+)"/gm)].map((m) => m[1]);
const jobIfs = (text) => [...text.matchAll(/^ {4}if:\s*(.+)$/gm)].map((m) => m[1].trim());
const OWNER_ACTOR_ID = '49701603';
const OWNER_WRITE = `github.actor_id == '${OWNER_ACTOR_ID}' && github.triggering_actor == github.actor`;
const PRODUCTION_JOB_IF = `github.ref == 'refs/heads/main' && (github.event_name != 'workflow_dispatch' || !inputs.write_enabled || (${OWNER_WRITE}))`;
const PRODUCTION_WRITE_EXPR = `\${{ (github.event_name == 'workflow_dispatch' && inputs.write_enabled && ${OWNER_WRITE} && 'true') || (github.event_name == 'schedule' && vars.RADARRISAS_WRITE_ENABLED) || 'false' }}`;
// Evaluador mínimo de las expresiones usadas (==, !=, !, &&, ||, literales y
// contextos github/inputs/vars), con la semántica de GitHub para cadenas.
function evalExpr(expr, ctx) {
  const body = expr.replace(/^\$\{\{\s*|\s*\}\}$/g, '').replace(/!=/g, '!==').replace(/([^!=])==([^=])/g, '$1===$2');
  if (/[^\w\s.'()!=&|]/.test(body.replace(/'[^']*'/g, "''"))) throw new Error(`expresión no soportada: ${body}`);
  return new Function('github', 'inputs', 'vars', `return (${body});`)(ctx.github, ctx.inputs ?? {}, ctx.vars ?? {});
}

for (const [name, expectedCrons] of Object.entries(PRODUCTION)) {
  test(`${name}: el endurecimiento no cambia los cron, el entorno ni el interruptor`, () => {
    const text = read(name);
    assert.deepEqual(crons(text), expectedCrons);
    assert.deepEqual(jobIfs(text), [PRODUCTION_JOB_IF]);
    assert.match(text, /environment: production/);
    assert.match(text, /vars\.RADARRISAS_WRITE_ENABLED/);
    assert.match(text, /cancel-in-progress: false/);
  });
}

for (const name of Object.keys(PRODUCTION)) {
  test(`${name}: solo el propietario puede despachar con escritura; cron y ensayos intactos`, () => {
    const text = read(name);
    const [jobIf] = jobIfs(text);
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
