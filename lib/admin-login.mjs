// Resultado del inicio de sesión administrativo (interfaz).
// Solo decide qué mensaje mostrar y si navegar a /admin. No concede acceso:
// la autorización la siguen imponiendo el servidor (`admin_users` en cada
// página administrativa), RLS y las RPC.

export const LOGIN_MESSAGES = Object.freeze({
  invalid_credentials: "No fue posible iniciar sesión. Revisa tus credenciales.",
  unauthorized: "Esta cuenta no tiene permisos de administración.",
  check_failed: "No se pudo comprobar la autorización. Inténtalo nuevamente.",
});

/**
 * Mensaje para el parámetro `?error=` con el que el servidor redirige al login.
 * Solo se reconocen valores conocidos; cualquier otro no muestra nada.
 * @param {string | null | undefined} param
 */
export function messageForErrorParam(param) {
  return param === "unauthorized" ? LOGIN_MESSAGES.unauthorized : "";
}

/**
 * Clasifica el intento de inicio de sesión.
 * - `loginError`: error de `signInWithPassword` (credenciales incorrectas u
 *   otro fallo de autenticación).
 * - `membership`: resultado de leer la propia fila de `admin_users` (RLS solo
 *   permite ver la propia), o `null` si no se llegó a consultar.
 * Un error al consultar la pertenencia nunca se interpreta como autorización.
 * @param {{ loginError?: unknown, membership?: { data?: unknown, error?: unknown } | null }} attempt
 * @returns {{ kind: "ok" | "invalid_credentials" | "unauthorized" | "check_failed", message: string, signOut: boolean }}
 */
export function resolveLoginOutcome({ loginError = null, membership = null } = {}) {
  if (loginError) return { kind: "invalid_credentials", message: LOGIN_MESSAGES.invalid_credentials, signOut: false };
  if (!membership || membership.error) return { kind: "check_failed", message: LOGIN_MESSAGES.check_failed, signOut: true };
  if (!membership.data) return { kind: "unauthorized", message: LOGIN_MESSAGES.unauthorized, signOut: true };
  return { kind: "ok", message: "", signOut: false };
}
