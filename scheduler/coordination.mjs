// Coordinación entre el programador externo (Cloudflare + GitHub App) y el
// `schedule` de GitHub, que se conserva como respaldo.
//
// La ejecuta el job `coordinate` de cada workflow productivo, ANTES del job con
// secretos: sin entorno, sin secretos y con `GITHUB_TOKEN` `actions: read`.
// Toda la identidad sale de contextos de GitHub (`github.actor_id`,
// `github.triggering_actor`, `github.run_attempt`, `github.ref`, ID de la
// ejecución), nunca de entradas del despacho. Las entradas (`trigger`, `slot`,
// `upcoming_hours`) solo se aceptan si cuadran con esa identidad y entre sí.
//
// Registro persistente: el propio historial de ejecuciones de GitHub Actions.
// Cada ciclo deja un título inequívoco (`run-name`):
//   - cron:      «schedule <expresión cron>»
//   - externo:   «external_schedule <ciclo>@<AAAA-MM-DDTHH:MMZ>»
// No hace falta otro almacén para el MVP: GitHub conserva las ejecuciones
// (también las canceladas), es la fuente de verdad de lo que realmente corrió y
// no añade credenciales ni servicios.

export const BOT_ACTOR_ID = '366163256';
export const OWNER_ACTOR_ID = '49701603';
export const EXTERNAL_TITLE = 'external_schedule';
export const SCHEDULE_TITLE = 'schedule';

// Ciclos conocidos por workflow. `fullCron`: el cron que cubre el ciclo
// completo; `upcomingCron`: el de próximas 36 h (solo comercial).
export const WORKFLOWS = {
  // `coverMinutes`: ventana en la que una ejecución externa correcta (o en
  // curso) cubre el cron de GitHub del mismo ciclo cuando el programador
  // externo es el principal. El descubrimiento externo (11:17Z) precede en 1 h
  // al cron (12:17Z), que GitHub puede retrasar varias horas: 20 h.
  'discover-events.yml': { cycles: { discovery: { upcomingHours: null, coverMinutes: 1200 } }, crons: { '17 12 * * *': 'discovery' } },
  'verify-commercial.yml': {
    cycles: { commercial: { upcomingHours: '0', coverMinutes: 90 }, commercial_upcoming: { upcomingHours: '36', coverMinutes: 50 } },
    crons: { '41 */3 * * *': 'commercial', '13 * * * *': 'commercial_upcoming' },
  },
  // Ensayo dirigido a staging (solo despacho, sin cron).
  'staging-discover-events.yml': { cycles: { discovery: { upcomingHours: null } }, crons: {} },
};

const SLOT_RE = /^([a-z_]{3,32})@(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})Z$/;
// Un despacho externo solo es válido poco después de su franja. Rechaza
// repeticiones, ejecuciones antiguas y relojes manipulados.
export const SLOT_MAX_AGE_MINUTES = 20;
export const SLOT_MAX_SKEW_MINUTES = 2;
// Un ciclo completo comercial se da por perdido si no hubo uno correcto en
// este plazo (cada 3 h + margen); la siguiente ejecución horaria lo recupera.
export const FULL_COMMERCIAL_MAX_GAP_MINUTES = 210;

export function parseSlot(slot) {
  const match = SLOT_RE.exec(String(slot ?? ''));
  if (!match) return null;
  const ms = Date.parse(`${match[2]}:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 16) !== match[2]) return null;
  return { cycle: match[1], ms };
}

function titleOf(run) { return String(run?.display_title ?? ''); }

/**
 * Un título solo cuenta si GitHub confirma su origen: «schedule …» debe venir
 * de un evento `schedule`, y «external_schedule …» de un despacho del bot (ID
 * numérico de actor y de quien lo disparó) en su primer intento. Así nadie con
 * permiso de despacho puede fabricar títulos que cubran o bloqueen un ciclo.
 */
export function isTrustedRun(run) {
  const title = titleOf(run);
  if (title.startsWith(`${SCHEDULE_TITLE} `)) return run?.event === 'schedule';
  if (title.startsWith(`${EXTERNAL_TITLE} `)) {
    return run?.event === 'workflow_dispatch'
      && String(run?.actor?.id) === BOT_ACTOR_ID
      && String(run?.triggering_actor?.id) === BOT_ACTOR_ID
      && Number(run?.run_attempt ?? 1) === 1;
  }
  return false;
}

/** Ciclo al que pertenece una ejecución según su título (o null si no se reconoce). */
export function cycleOfRun(run, workflow) {
  const spec = WORKFLOWS[workflow];
  if (!isTrustedRun(run)) return null;
  const title = titleOf(run);
  if (title.startsWith(`${SCHEDULE_TITLE} `)) return spec?.crons[title.slice(SCHEDULE_TITLE.length + 1)] ?? null;
  if (title.startsWith(`${EXTERNAL_TITLE} `)) {
    const parsed = parseSlot(title.slice(EXTERNAL_TITLE.length + 1));
    return parsed && spec?.cycles[parsed.cycle] ? parsed.cycle : null;
  }
  return null;
}

/**
 * Decide si la ejecución actual continúa. Devuelve siempre
 * `{ proceed, reason, upcomingHours }`; `upcomingHours` solo aplica a la
 * verificación comercial ('0' completo, '36' próximas 36 h).
 *
 * ctx: { workflow, event, ref, actorId, actor, triggeringActor, runAttempt,
 *        runId, nowMs, inputs: { trigger, slot, upcoming_hours, write_enabled },
 *        schedule, runs (ejecuciones recientes del workflow, o null si la API
 *        falló), externalPrimary (bool) }
 */
export function decideRun(ctx) {
  const spec = WORKFLOWS[ctx.workflow];
  const stop = (reason) => ({ proceed: false, reason, upcomingHours: '0' });
  if (!spec) return stop('unknown_workflow');
  const inputs = ctx.inputs ?? {};
  const trigger = inputs.trigger || 'manual';
  const isBot = String(ctx.actorId) === BOT_ACTOR_ID;
  const sameActor = ctx.triggeringActor === ctx.actor;
  const attempt = Number(ctx.runAttempt);
  const runs = Array.isArray(ctx.runs) ? ctx.runs : null;
  const fullOverdue = () => !runs || !runs.some((run) => run.id !== ctx.runId
    && cycleOfRun(run, ctx.workflow) === 'commercial'
    && run.status === 'completed' && run.conclusion === 'success'
    && Date.parse(run.created_at) >= ctx.nowMs - FULL_COMMERCIAL_MAX_GAP_MINUTES * 60_000);
  const horizonFor = (cycle) => {
    const declared = spec.cycles[cycle]?.upcomingHours ?? null;
    if (declared !== '36') return '0';
    return fullOverdue() ? '0' : '36';
  };

  // Re-ejecuciones: solo las del mismo actor que lanzó la original. Un tercero
  // (incluido el bot) no puede relanzar nada, programado o despachado.
  if (!Number.isInteger(attempt) || attempt < 1) return stop('invalid_run_attempt');
  if (attempt > 1 && !sameActor) return stop('rerun_by_other_actor');

  if (ctx.event === 'schedule') {
    const cycle = spec.crons[ctx.schedule];
    if (!cycle) return { proceed: true, reason: 'unknown_schedule_fail_open', upcomingHours: '0' };
    if (ctx.externalPrimary && runs) {
      const covering = runs.find((run) => run.id !== ctx.runId
        && run.event === 'workflow_dispatch'
        && cycleOfRun(run, ctx.workflow) === cycle
        && titleOf(run).startsWith(`${EXTERNAL_TITLE} `)
        && Date.parse(run.created_at) >= ctx.nowMs - (spec.cycles[cycle]?.coverMinutes ?? 90) * 60_000
        && (run.status !== 'completed' || run.conclusion === 'success'));
      if (covering) return { proceed: false, reason: 'covered_by_external', upcomingHours: '0', coveringRunId: covering.id };
    }
    // Respaldo: ante cualquier duda (API caída, sin evidencia) se ejecuta.
    return { proceed: true, reason: runs ? 'backup_needed' : 'no_evidence_fail_open', upcomingHours: horizonFor(cycle) };
  }

  if (ctx.event !== 'workflow_dispatch') return stop('unsupported_event');
  if (!['manual', EXTERNAL_TITLE].includes(trigger)) return stop('invalid_trigger');

  if (trigger === 'manual') {
    // El bot solo puede despachar ciclos externos; un humano no puede usar
    // entradas reservadas al programador.
    if (isBot) return stop('bot_requires_external_trigger');
    if (inputs.slot) return stop('slot_reserved_for_external');
    const hours = inputs.upcoming_hours || '0';
    if (!['0', '36'].includes(hours) || (hours === '36' && !spec.cycles.commercial_upcoming)) return stop('invalid_upcoming_hours');
    return { proceed: true, reason: 'manual_dispatch', upcomingHours: hours };
  }

  // trigger === external_schedule: solo el bot, primer intento, sin escritura.
  if (!isBot || !sameActor) return stop('external_trigger_not_bot');
  if (attempt !== 1) return stop('external_rerun');
  if (inputs.write_enabled === true || inputs.write_enabled === 'true') return stop('external_write_requested');
  const slot = parseSlot(inputs.slot);
  if (!slot || !spec.cycles[slot.cycle]) return stop('invalid_slot');
  const expectedHours = spec.cycles[slot.cycle].upcomingHours;
  if (expectedHours === null ? (inputs.upcoming_hours ?? '') !== '' && inputs.upcoming_hours !== '0' : inputs.upcoming_hours !== expectedHours) {
    return stop('upcoming_hours_mismatch');
  }
  if (slot.ms < ctx.nowMs - SLOT_MAX_AGE_MINUTES * 60_000) return stop('stale_slot');
  if (slot.ms > ctx.nowMs + SLOT_MAX_SKEW_MINUTES * 60_000) return stop('future_slot');
  if (!runs) return stop('no_evidence_fail_closed');
  // Duplicados de la misma franja: continúa solo la ejecución con el ID más
  // bajo que no haya sido cancelada; las demás se omiten. Determinista aunque
  // lleguen a la vez, porque los ID de ejecución son crecientes.
  const title = `${EXTERNAL_TITLE} ${inputs.slot}`;
  const earlier = runs.find((run) => run.id < ctx.runId && titleOf(run) === title && isTrustedRun(run)
    && !(run.status === 'completed' && run.conclusion === 'cancelled'));
  if (earlier) return { ...stop('duplicate_slot'), duplicateOf: earlier.id };
  return { proceed: true, reason: 'external_dispatch', upcomingHours: horizonFor(slot.cycle) };
}

// Compatibilidad con el prototipo anterior (solo decisión del respaldo).
export function decideScheduledRun({ event, runs, nowMs, windowMinutes, selfRunId }) {
  if (event !== 'schedule') return { proceed: true, reason: 'not_scheduled' };
  if (!Array.isArray(runs) || !Number.isFinite(windowMinutes) || windowMinutes <= 0) return { proceed: true, reason: 'no_evidence' };
  const since = nowMs - windowMinutes * 60_000;
  const covering = runs.find((run) => run.id !== selfRunId
    && run.event === 'workflow_dispatch'
    && String(run.display_title ?? '').includes(EXTERNAL_TITLE)
    && Date.parse(run.created_at) >= since
    && (run.status !== 'completed' || run.conclusion === 'success'));
  return covering
    ? { proceed: false, reason: 'covered_by_external', runId: covering.id }
    : { proceed: true, reason: 'backup_needed' };
}
