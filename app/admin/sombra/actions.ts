"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Solo registra lo que se habría publicado. No publica ni cambia candidatos.
export async function evaluateShadow() {
  const supabase = await createClient();
  const { error } = await supabase.rpc("radarrisas_shadow_evaluate_v1");
  if (error) throw new Error("No se pudo evaluar.");
  revalidatePath("/admin/sombra");
}
