// Archivado de funciones finalizadas desde el verificador comercial.
//
// Usa la RPC v2 (202612070003: inicio + 120 min en America/Santiago). Si la
// base todavía no la tiene (PostgREST responde 404 / PGRST202), recurre a la
// v1 heredada (`event_date < hoy`), que es el comportamiento vigente en
// producción. Cualquier otro error NO cae a la v1: se informa tal cual, para
// no ocultar un fallo de autorización o de la base tras un archivado distinto.
export const ARCHIVE_RPC_V2 = 'radarrisas_archive_finished_performances_v2';
export const ARCHIVE_RPC_V1 = 'radarrisas_archive_expired_events_v1';

export function isMissingRpc(error) {
  if (!error) return false;
  return error.status === 404 || /PGRST202|Could not find the function/i.test(String(error.message ?? ''));
}

export async function archiveFinishedPerformances(callRpc) {
  try {
    return { status: 'completed', rpc: ARCHIVE_RPC_V2, result: await callRpc(ARCHIVE_RPC_V2) };
  } catch (error) {
    if (!isMissingRpc(error)) throw error;
  }
  return {
    status: 'completed',
    rpc: ARCHIVE_RPC_V1,
    fallback: 'v2_not_installed',
    result: await callRpc(ARCHIVE_RPC_V1),
  };
}
