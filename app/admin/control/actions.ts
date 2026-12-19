"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { classifyControlError } from "@/lib/admin-control-errors.mjs";

const SOURCES = ["Ticketplus", "PuntoTicket", "Comedy Pass", "Club San Miguel", "Ticketealo", "Palermo Teatro Bar"] as const;
type ActionState = { message: string; ok: boolean; result?: unknown; conflict?: boolean };

async function adminClient() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  const admin = await supabase.from("admin_users").select("user_id").eq("user_id", data.claims.sub).maybeSingle();
  return admin.error || !admin.data ? null : supabase;
}

// v1.0: la configuración solo se puede cambiar si el servidor informa expresamente que el cerrojo fue
// abierto por una migración autorizada. Cualquier duda (error, RPC ausente) se trata como cerrado.
async function engineUnlocked(supabase: NonNullable<Awaited<ReturnType<typeof adminClient>>>) {
  const { data, error } = await supabase.rpc("radarrisas_engine_lock_status_v1").abortSignal(AbortSignal.timeout(8000));
  return !error && data?.released === true;
}

export async function updateConfig(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await adminClient();
  if (!supabase) return { ok: false, message: "No tienes permisos administrativos." };
  if (!(await engineUnlocked(supabase))) return { ok: false, message: "La activación automática está bloqueada en v1.0. No se realizó ningún cambio." };
  const revision = Number(form.get("revision"));
  const mode = form.get("mode");
  const policy = form.get("policy");
  const enabled = form.get("enabled") === "on";
  const requested = form.getAll("sources");
  if (!Number.isSafeInteger(revision) || revision < 1 || typeof mode !== "string" || !["MANUAL", "HYBRID", "EXTENDED"].includes(mode) || policy !== "a2-v1" || requested.some((s) => typeof s !== "string" || !SOURCES.includes(s as typeof SOURCES[number])) || (enabled && form.get("confirm_enable") !== "on") || form.get("confirm_change") !== "on") return { ok: false, message: "Revisa los valores y confirma el cambio. Solo se admite la política a2-v1; la activación requiere confirmación adicional." };
  const current = await supabase.from("automatic_publishing_config").select("revision").eq("singleton", true).abortSignal(AbortSignal.timeout(8000)).maybeSingle();
  if (current.error || !current.data) return { ok: false, message: "No se pudo comprobar la revisión. El estado actual es desconocido; recarga antes de guardar." };
  if (current.data.revision !== revision) return { ok: false, conflict: true, message: "Otra persona cambió la configuración. Actualiza el estado y revisa tus cambios antes de guardar." };
  const sources = Object.fromEntries(requested.map((source) => [source, true]));
  const { error } = await supabase.rpc("radarrisas_admin_update_config_v1", { p_expected_revision: revision, p_mode: mode, p_enabled: enabled, p_policy_version: policy, p_sources: sources }).abortSignal(AbortSignal.timeout(8000));
  if (error) {
    const latest = await supabase.from("automatic_publishing_config").select("revision").eq("singleton", true).abortSignal(AbortSignal.timeout(8000)).maybeSingle();
    return classifyControlError(error, Boolean(latest.data && latest.data.revision !== revision));
  }
  revalidatePath("/admin/control");
  return { ok: true, message: "Cambio confirmado. Se está actualizando el estado efectivo." };
}

export async function emergencyStop(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await adminClient();
  if (!supabase) return { ok: false, message: "No tienes permisos administrativos." };
  if (form.get("confirm_stop") !== "on") return { ok: false, message: "Confirma la desactivación de emergencia." };
  const { error } = await supabase.rpc("radarrisas_admin_emergency_stop_v1").abortSignal(AbortSignal.timeout(8000));
  if (error) return { ok: false, message: "No se confirmó la desactivación. El estado es desconocido: verifica la conexión y vuelve a consultar." };
  revalidatePath("/admin/control");
  return { ok: true, message: "Desactivación confirmada por el servidor. Consultando estado efectivo." };
}

export async function diagnose(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await adminClient();
  if (!supabase) return { ok: false, message: "No tienes permisos administrativos." };
  const id = form.get("candidate_id"), mode = form.get("mode");
  if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || typeof mode !== "string" || !["MANUAL", "HYBRID", "EXTENDED"].includes(mode)) return { ok: false, message: "Selecciona un candidato y un modo válidos." };
  const { data, error } = await supabase.rpc("radarrisas_admin_diagnose_v1", { p_candidate_id: id, p_mode: mode }).abortSignal(AbortSignal.timeout(8000));
  if (error) return { ok: false, message: "No se pudo realizar la simulación. Puede faltar el adaptador administrativo o la conexión." };
  return { ok: true, message: "Simulación informativa; no autoriza ni ejecuta publicaciones.", result: data };
}
