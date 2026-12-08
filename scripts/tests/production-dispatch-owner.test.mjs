// Despachos productivos: escritura manual solo del propietario; programador
// externo (bot de la GitHub App) con escritura solo si el repositorio lo
// habilita (RADARRISAS_EXTERNAL_WRITE_ENABLED y RADARRISAS_WRITE_ENABLED);
// re-ejecuciones solo del actor original. Evalúa las expresiones REALES de los workflows con la semántica de
// GitHub para los casos de la sección B (seguridad de la GitHub App).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dir = new URL('../../.github/workflows/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), 'utf8');
const PRODUCTION = {
  'discover-events.yml': { crons: ['17 12 * * *'], group: 'risas-rm-discovery', commercial: false },
  'verify-commercial.yml': { crons: ['41 */3 * * *', '13 * * * *'], group: 'risas-rm-commercial-verification', commercial: true },
};
const crons = (text) => [...text.matchAll(/^\s*-\s*cron:\s*"([^"]+)"/gm)].map((m) => m[1]);
const jobIfs = (text) => [...text.matchAll(/^ {4}if:\s*(.+)$/gm)].map((m) => m[1].trim().replace(/^"|"$/g, ''));
const OWNER_ID = '49701603';
const BOT_ID = '366163256';

// Evaluador mínimo de las expresiones usadas (==, !=, !, &&, ||, literales,
// format(), cancelled() y contextos github/inputs/vars/needs).
function evalExpr(expr, ctx) {
  const body = expr.replace(/^\$\{\{\s*|\s*\}\}$/g, '').replace(/!=/g, '!==').replace(/([^!=])==([^=])/g, '$1===$2');
  if (/[^\w\s.'(),!=&|]/.test(body.replace(/'[^']*'/g, "''"))) throw new Error(`expresión no soportada: ${body}`);
  const format = (f, ...a) => f.replace(/\{(\d+)\}/g, (_, i) => String(a[i]));
  const cancelled = () => Boolean(ctx.cancelled);
  return new Function('github', 'inputs', 'vars', 'needs', 'format', 'cancelled', `return (${body});`)(ctx.github, ctx.inputs ?? {}, ctx.vars ?? {}, ctx.needs ?? {}, format, cancelled);
}

const main = 'refs/heads/main';
const owner = { actor_id: OWNER_ID, actor: 'SebaFloresFuentes', triggering_actor: 'SebaFloresFuentes', run_attempt: '1', run_id: 10 };
const other = { actor_id: '1234', actor: 'colaborador', triggering_actor: 'colaborador', run_attempt: '1', run_id: 11 };
const bot = { actor_id: BOT_ID, actor: 'radarrisas-scheduler[bot]', triggering_actor: 'radarrisas-scheduler[bot]', run_attempt: '1', run_id: 12 };
const cronActor = { actor_id: OWNER_ID, actor: 'SebaFloresFuentes', triggering_actor: 'SebaFloresFuentes', run_attempt: '1', run_id: 13 };
const proceed = { coordinate: { result: 'success', outputs: { proceed: 'true', upcoming_hours: '0' } } };
const blocked = { coordinate: { result: 'success', outputs: { proceed: 'false', upcoming_hours: '0' } } };
const coordFailed = { coordinate: { result: 'failure', outputs: {} } };

for (const [name, spec] of Object.entries(PRODUCTION)) {
  const text = read(name);
  const [coordIf, jobIf] = jobIfs(text);
  const writeExprs = [...text.matchAll(/RADARRISAS_WRITE_ENABLED: (\$\{\{.+\}\})/g)].map((m) => m[1]);
  const groupExpr = /^ {2}group: (\$\{\{.+\}\})$/m.exec(text)[1];
  const runName = /^run-name: (\$\{\{.+\}\})$/m.exec(text)[1];

  test(`${name}: cron, entorno, interruptor y concurrencia sin cancelación intactos`, () => {
    assert.deepEqual(crons(text), spec.crons);
    assert.equal(jobIfs(text).length, 2);
    assert.equal(coordIf, "github.ref == 'refs/heads/main'");
    assert.match(text, /environment: production/);
    assert.match(text, /vars\.RADARRISAS_WRITE_ENABLED/);
    assert.match(text, /cancel-in-progress: false/);
    assert.equal(writeExprs.length, 3);
    assert.equal(new Set(writeExprs).size, 1, 'las tres expresiones de escritura son idénticas');
    // El job coordinate no usa entorno ni secretos y solo lee acciones.
    const coord = text.slice(text.indexOf('  coordinate:'), text.indexOf('run: node scheduler/coordinate-run.mjs'));
    assert.doesNotMatch(coord, /secrets\.|environment:/);
    assert.match(coord, /actions: read/);
    // El programador es principal solo con la variable del repositorio; nunca fijo.
    assert.match(coord, /RADARRISAS_EXTERNAL_PRIMARY: \$\{\{ vars\.RADARRISAS_EXTERNAL_WRITE_ENABLED == 'true' && 'true' \|\| 'false' \}\}/);
    assert.doesNotMatch(text, /RADARRISAS_EXTERNAL_PRIMARY: "?true/);
    const primary = /RADARRISAS_EXTERNAL_PRIMARY: (\$\{\{.+\}\})/.exec(coord)[1];
    for (const [v, want] of [['true', 'true'], ['false', 'false'], [undefined, 'false'], ['TRUE', 'false'], ['1', 'false']]) {
      assert.equal(String(evalExpr(primary, { vars: { RADARRISAS_EXTERNAL_WRITE_ENABLED: v } })), want, `primario con ${v}`);
    }
  });

  test(`${name}: identidad, re-ejecuciones, ramas e interruptor (sección B)`, () => {
    const W = writeExprs[0];
    const slot = 'discovery@2026-12-07T11:17Z';
    const cases = [
      // [descripción, github, inputs, vars, needs, job se ejecuta, modo, cancelada]
      ['cron con interruptor activo', { event_name: 'schedule', ref: main, ...cronActor }, {}, { RADARRISAS_WRITE_ENABLED: 'true' }, proceed, true, 'true'],
      ['cron con interruptor apagado', { event_name: 'schedule', ref: main, ...cronActor }, {}, { RADARRISAS_WRITE_ENABLED: 'false' }, proceed, true, 'false'],
      ['cron con coordinate caído (respaldo, falla abierto)', { event_name: 'schedule', ref: main, ...cronActor }, {}, { RADARRISAS_WRITE_ENABLED: 'true' }, coordFailed, true, 'true'],
      ['re-ejecución del cron por el bot', { event_name: 'schedule', ref: main, ...cronActor, run_attempt: '2', triggering_actor: bot.actor }, {}, { RADARRISAS_WRITE_ENABLED: 'true' }, proceed, false, 'false'],
      ['re-ejecución del cron por otro actor', { event_name: 'schedule', ref: main, ...cronActor, run_attempt: '2', triggering_actor: 'colaborador' }, {}, { RADARRISAS_WRITE_ENABLED: 'true' }, proceed, false, 'false'],
      ['re-ejecución del cron por su actor original', { event_name: 'schedule', ref: main, ...cronActor, run_attempt: '2' }, {}, { RADARRISAS_WRITE_ENABLED: 'true' }, proceed, true, 'true'],
      ['ensayo manual del propietario', { event_name: 'workflow_dispatch', ref: main, ...owner }, { write_enabled: false, trigger: 'manual' }, {}, proceed, true, 'false'],
      ['ensayo manual de otro actor', { event_name: 'workflow_dispatch', ref: main, ...other }, { write_enabled: false, trigger: 'manual' }, {}, proceed, true, 'false'],
      ['escritura manual del propietario', { event_name: 'workflow_dispatch', ref: main, ...owner }, { write_enabled: true, trigger: 'manual' }, { RADARRISAS_WRITE_ENABLED: 'false' }, proceed, true, 'true'],
      ['escritura manual de otro actor', { event_name: 'workflow_dispatch', ref: main, ...other }, { write_enabled: true, trigger: 'manual' }, {}, proceed, false, 'false'],
      ['re-ejecución de un despacho del propietario por otro actor', { event_name: 'workflow_dispatch', ref: main, ...owner, run_attempt: '2', triggering_actor: 'colaborador' }, { write_enabled: true, trigger: 'manual' }, {}, proceed, false, 'false'],
      ['re-ejecución de un despacho del propietario por el bot', { event_name: 'workflow_dispatch', ref: main, ...owner, run_attempt: '2', triggering_actor: bot.actor }, { write_enabled: false, trigger: 'manual' }, {}, proceed, false, 'false'],
      ['propietario con trigger externo y escritura', { event_name: 'workflow_dispatch', ref: main, ...owner }, { write_enabled: true, trigger: 'external_schedule', slot }, { RADARRISAS_WRITE_ENABLED: 'true' }, proceed, false, 'false'],
      ['otro actor suplanta al programador (trigger externo)', { event_name: 'workflow_dispatch', ref: main, ...other }, { write_enabled: false, trigger: 'external_schedule', slot }, {}, proceed, false, 'false'],
      ['bot: ensayo externo válido (programador sin escritura)', { event_name: 'workflow_dispatch', ref: main, ...bot }, { write_enabled: false, trigger: 'external_schedule', slot }, { RADARRISAS_WRITE_ENABLED: 'true' }, proceed, true, 'false'],
      ['bot: programador con escritura habilitada', { event_name: 'workflow_dispatch', ref: main, ...bot }, { write_enabled: false, trigger: 'external_schedule', slot }, { RADARRISAS_WRITE_ENABLED: 'true', RADARRISAS_EXTERNAL_WRITE_ENABLED: 'true' }, proceed, true, 'true'],
      ['bot: programador habilitado con interruptor general apagado', { event_name: 'workflow_dispatch', ref: main, ...bot }, { write_enabled: false, trigger: 'external_schedule', slot }, { RADARRISAS_WRITE_ENABLED: 'false', RADARRISAS_EXTERNAL_WRITE_ENABLED: 'true' }, proceed, true, 'false'],
      ['bot: variable del programador con otro valor', { event_name: 'workflow_dispatch', ref: main, ...bot }, { write_enabled: false, trigger: 'external_schedule', slot }, { RADARRISAS_WRITE_ENABLED: 'true', RADARRISAS_EXTERNAL_WRITE_ENABLED: 'yes' }, proceed, true, 'false'],
      ['bot: franja rechazada con escritura habilitada', { event_name: 'workflow_dispatch', ref: main, ...bot }, { write_enabled: false, trigger: 'external_schedule', slot }, { RADARRISAS_WRITE_ENABLED: 'true', RADARRISAS_EXTERNAL_WRITE_ENABLED: 'true' }, blocked, false, 'false'],
      ['bot: re-ejecución con escritura habilitada', { event_name: 'workflow_dispatch', ref: main, ...bot, run_attempt: '2' }, { write_enabled: false, trigger: 'external_schedule', slot }, { RADARRISAS_WRITE_ENABLED: 'true', RADARRISAS_EXTERNAL_WRITE_ENABLED: 'true' }, proceed, false, 'false'],
      ['propietario relanza un despacho del bot con escritura habilitada', { event_name: 'workflow_dispatch', ref: main, ...bot, run_attempt: '2', triggering_actor: owner.actor }, { write_enabled: false, trigger: 'external_schedule', slot }, { RADARRISAS_WRITE_ENABLED: 'true', RADARRISAS_EXTERNAL_WRITE_ENABLED: 'true' }, proceed, false, 'false'],
      ['otro actor con trigger externo y escritura habilitada', { event_name: 'workflow_dispatch', ref: main, ...other }, { write_enabled: false, trigger: 'external_schedule', slot }, { RADARRISAS_WRITE_ENABLED: 'true', RADARRISAS_EXTERNAL_WRITE_ENABLED: 'true' }, proceed, false, 'false'],
      ['propietario con trigger externo sin write_enabled y escritura habilitada', { event_name: 'workflow_dispatch', ref: main, ...owner }, { write_enabled: false, trigger: 'external_schedule', slot }, { RADARRISAS_WRITE_ENABLED: 'true', RADARRISAS_EXTERNAL_WRITE_ENABLED: 'true' }, proceed, false, 'false'],
      ['bot: escritura con interruptor activo', { event_name: 'workflow_dispatch', ref: main, ...bot }, { write_enabled: true, trigger: 'external_schedule' }, { RADARRISAS_WRITE_ENABLED: 'true' }, proceed, false, 'false'],
      ['bot: pide write_enabled con el programador habilitado', { event_name: 'workflow_dispatch', ref: main, ...bot }, { write_enabled: true, trigger: 'external_schedule', slot }, { RADARRISAS_WRITE_ENABLED: 'true', RADARRISAS_EXTERNAL_WRITE_ENABLED: 'true' }, proceed, false, 'false'],
      ['bot: escritura con interruptor apagado', { event_name: 'workflow_dispatch', ref: main, ...bot }, { write_enabled: true, trigger: 'external_schedule' }, { RADARRISAS_WRITE_ENABLED: 'false' }, proceed, false, 'false'],
      ['bot: trigger manual', { event_name: 'workflow_dispatch', ref: main, ...bot }, { write_enabled: false, trigger: 'manual' }, {}, blocked, false, 'false'],
      ['bot: re-ejecución de su propio despacho', { event_name: 'workflow_dispatch', ref: main, ...bot, run_attempt: '2' }, { write_enabled: false, trigger: 'external_schedule', slot }, {}, proceed, false, 'false'],
      ['bot: franja rechazada por coordinate (antigua o duplicada)', { event_name: 'workflow_dispatch', ref: main, ...bot }, { write_enabled: false, trigger: 'external_schedule', slot: 'discovery@2026-01-01T00:00Z' }, {}, blocked, false, 'false'],
      ['bot: despacho desde otra rama', { event_name: 'workflow_dispatch', ref: 'refs/heads/otra', ...bot }, { write_enabled: false, trigger: 'external_schedule' }, {}, proceed, false, 'false'],
      ['propietario: escritura desde otra rama', { event_name: 'workflow_dispatch', ref: 'refs/heads/otra', ...owner }, { write_enabled: true, trigger: 'manual' }, {}, proceed, false, 'true'],
      ['ejecución cancelada', { event_name: 'schedule', ref: main, ...cronActor }, {}, { RADARRISAS_WRITE_ENABLED: 'true' }, proceed, false, 'true', true],
    ];
    for (const [label, github, inputs, vars, needs, runs, mode, cancelled] of cases) {
      const ctx = { github, inputs, vars, needs, cancelled };
      assert.equal(Boolean(evalExpr(jobIf, ctx)), runs, `${label}: ejecución del job`);
      assert.equal(String(evalExpr(W, ctx)), mode, `${label}: modo de escritura`);
      if (github.actor_id === BOT_ID || github.triggering_actor === bot.actor) {
        const allowed = vars.RADARRISAS_EXTERNAL_WRITE_ENABLED === 'true' && vars.RADARRISAS_WRITE_ENABLED === 'true';
        if (!allowed) assert.equal(runs && String(evalExpr(W, ctx)) === 'true', false, `${label}: el bot no escribe sin las dos variables`);
      }
    }
  });

  test(`${name}: un ensayo nunca comparte grupo con un ciclo que escribe`, () => {
    const g = (github, inputs = {}, vars = {}) => evalExpr(groupExpr, { github, inputs, vars });
    // Con el programador habilitado, sus despachos se serializan con el cron.
    assert.equal(g({ event_name: 'workflow_dispatch', ...bot }, { write_enabled: false, trigger: 'external_schedule' }, { RADARRISAS_EXTERNAL_WRITE_ENABLED: 'true' }), spec.group);
    assert.equal(g({ event_name: 'workflow_dispatch', ...other }, { write_enabled: false, trigger: 'external_schedule' }, { RADARRISAS_EXTERNAL_WRITE_ENABLED: 'true' }), `${spec.group}-readonly-${other.run_id}`);
    assert.equal(g({ event_name: 'schedule', ...cronActor }), spec.group);
    assert.equal(g({ event_name: 'workflow_dispatch', ...owner }, { write_enabled: true }), spec.group);
    for (const [label, github, inputs] of [
      ['bot', { event_name: 'workflow_dispatch', ...bot }, { write_enabled: false, trigger: 'external_schedule' }],
      ['bot con write_enabled', { event_name: 'workflow_dispatch', ...bot }, { write_enabled: true }],
      ['otro actor con write_enabled', { event_name: 'workflow_dispatch', ...other }, { write_enabled: true }],
      ['ensayo del propietario', { event_name: 'workflow_dispatch', ...owner }, { write_enabled: false }],
    ]) assert.equal(g(github, inputs), `${spec.group}-readonly-${github.run_id}`, label);
  });

  test(`${name}: título inequívoco por ciclo y horizonte validado`, () => {
    const t = (github, inputs = {}) => evalExpr(runName, { github: { workflow: 'W', ...github }, inputs });
    assert.equal(t({ event_name: 'schedule', event: { schedule: spec.crons[0] } }), `schedule ${spec.crons[0]}`);
    assert.equal(t({ event_name: 'workflow_dispatch' }, { trigger: 'external_schedule', slot: 'discovery@2026-12-07T11:17Z' }), 'external_schedule discovery@2026-12-07T11:17Z');
    assert.equal(t({ event_name: 'workflow_dispatch' }, { trigger: 'manual' }), 'W');
    if (spec.commercial) {
      assert.match(text, /RADARRISAS_UPCOMING_HOURS: \$\{\{ needs\.coordinate\.outputs\.upcoming_hours == '36' && '36' \|\| '0' \}\}/);
      assert.match(text, /options: \["0", "36"\]/);
    } else {
      assert.doesNotMatch(text, /inputs\.upcoming_hours|RADARRISAS_UPCOMING_HOURS/);
    }
  });
}
