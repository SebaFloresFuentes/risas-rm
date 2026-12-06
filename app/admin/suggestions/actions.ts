"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { parseSuggestionDecision, resolutionStatus, summarizeResolutions } from "@/lib/candidate-suggestions.mjs";

export type SuggestionResultKind = "success" | "partial" | "unchanged" | "unconfirmed" | "rejected";
export type SuggestionActionState = { ok: boolean; kind?: SuggestionResultKind; message: string; items?: { id: string; status: string }[] };

async function adminClient() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  const admin = await supabase.from("admin_users").select("user_id").eq("user_id", data.claims.sub).maybeSingle();
  return admin.error || !admin.data ? null : supabase;
}

// Cada sugerencia se resuelve en su propia transacción de la RPC, en orden.
// La RPC bloquea la candidata y comprueba que siga pendiente y que el campo no
// haya cambiado desde la sugerencia: un cambio editorial concurrente nunca se
// pisa. Una operación en bloque no es atómica: se informa el resultado de cada
// una y, ante un error, el resto queda sin enviar.
export async function resolveSuggestions(_: SuggestionActionState, form: FormData): Promise<SuggestionActionState> {
  const parsed = parseSuggestionDecision({ ids: form.getAll("ids"), decision: form.get("decision"), note: form.get("note"), confirmBulk: form.get("confirm_bulk") });
  if (!parsed.ok) return { ok: false, kind: "rejected", message: parsed.message };
  const supabase = await adminClient();
  if (!supabase) return { ok: false, kind: "rejected", message: "No tienes permisos administrativos." };
  const items: { id: string; status: string }[] = [];
  for (const id of parsed.ids) {
    const { data, error } = await supabase
      .rpc("radarrisas_admin_resolve_candidate_suggestion_v1", { p_suggestion_id: id, p_decision: parsed.decision, p_note: parsed.note })
      .abortSignal(AbortSignal.timeout(8000));
    const status = resolutionStatus(data, error);
    items.push({ id, status });
    if (status === "error" || status === "permission") break;
  }
  revalidatePath("/admin/suggestions");
  const summary = summarizeResolutions(items, parsed.ids.length);
  return { ok: summary.ok, kind: summary.kind, message: summary.message, items };
}
