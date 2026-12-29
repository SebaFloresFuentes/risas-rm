"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { buildEventChanges } from "@/lib/event-admin.mjs";

export type EventFormState = { message: string; ok: boolean };

// La autorización, la validación final y el historial viven en la RPC.
export async function updateEvent(_previous: EventFormState, formData: FormData): Promise<EventFormState> {
  let original;
  try {
    original = JSON.parse(String(formData.get("original")));
  } catch {
    return { ok: false, message: "Recarga la página e inténtalo de nuevo." };
  }

  const intent = formData.get("intent");
  let changes: Record<string, unknown>;
  if (intent === "hide" || intent === "restore") {
    changes = { verified: intent === "restore" };
  } else if (intent === "cancel" || intent === "uncancel") {
    changes = { cancelled: intent === "cancel" };
  } else {
    const built = buildEventChanges(formData, original);
    if (built.error || !built.changes) return { ok: false, message: built.error ?? "Datos inválidos." };
    changes = built.changes;
    if (Object.keys(changes).length === 0) return { ok: true, message: "No hay cambios que guardar." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("radarrisas_admin_update_event_v1", {
    p_event_id: original.id,
    p_expected_updated_at: original.updated_at,
    p_changes: changes,
  });
  if (error) {
    const message = error.code === "PT409" ? `${error.message}. Recarga la página para ver los datos actuales y repite tu cambio.`
      : error.code === "P0001" ? error.message : "No se pudo guardar.";
    return { ok: false, message };
  }

  revalidatePath("/admin/eventos");
  revalidatePath("/");
  revalidatePath("/locales");
  revalidatePath("/sitemap.xml");
  revalidatePath(`/eventos/${original.slug}`);
  return { ok: true, message: "Cambios guardados." };
}
