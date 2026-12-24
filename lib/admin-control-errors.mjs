/** @param {{code?: string, message?: string, details?: string | null}} error
 * @param {boolean} revisionChanged
 * @returns {{ok: false, message: string, conflict?: boolean}} */
export function classifyControlError(error, revisionChanged) {
  if (error.code === "PT409") return { ok: false, conflict: true, message: "Otra persona cambió la configuración. Actualiza el estado y revisa tus cambios antes de guardar." };
  if (error.code === "PT423") return { ok: false, message: "El servidor rechazó el cambio: el motor está bloqueado en v1.0 (MANUAL, apagado, sin fuentes). No se confirmó ningún cambio." };
  if (error.code === "40001") return { ok: false, message: "La base de datos informó un fallo de serialización. Recarga el estado antes de decidir si vuelves a intentar." };
  if (error.code === "42501") return { ok: false, message: "El servidor rechazó los permisos administrativos. No se confirmó ningún cambio." };
  if (error.code === "22023") return { ok: false, message: "El servidor rechazó la configuración por contener valores inválidos." };
  if (/abort|timeout|timed out/i.test(`${error.message ?? ""} ${error.details ?? ""}`)) return { ok: false, message: "La solicitud agotó el tiempo de espera. Su resultado es desconocido: recarga el estado efectivo antes de reintentar." };
  if (revisionChanged) return { ok: false, conflict: true, message: "La configuración cambió o pudo cambiar. Actualiza el estado y revisa tus cambios antes de guardar." };
  return { ok: false, message: "No se confirmó el cambio. El estado actual es desconocido: comprueba la conexión y recarga antes de reintentar." };
}
