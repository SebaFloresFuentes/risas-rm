// Coordinación entre el programador externo (Cloudflare) y el respaldo de
// GitHub `schedule` (PROTOTIPO; aún no conectado a los workflows).
//
// Un primer job ligero del workflow, sin secretos y con `GITHUB_TOKEN`
// `actions: read`, llamaría a `decideScheduledRun` con las ejecuciones recientes
// del mismo workflow. Si el ciclo ya lo cubrió una ejecución externa correcta o
// en curso, el job principal se omite: no lee secretos, no escribe y no envía
// ping (Healthchecks ya recibió el de la ejecución externa).
//
// Reglas:
// - Despachos (manuales o externos): siempre continúan; su control está en las
//   expresiones de escritura del workflow.
// - Cron de respaldo: se omite solo si hay una ejecución externa
//   (`external_schedule` en el título) dentro de la ventana que terminó con
//   éxito o sigue en curso. Si la externa falló, fue cancelada o no existe, el
//   respaldo se ejecuta (recuperación ante caída de Cloudflare).
// - Ante cualquier duda (respuesta inválida), continúa: la ingesta es
//   idempotente y un ciclo de más es más seguro que uno de menos.

export const EXTERNAL_TITLE = 'external_schedule';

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
