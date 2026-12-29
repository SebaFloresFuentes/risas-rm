
"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { parseCandidateForm, persistCandidate } from "@/lib/candidate-save.mjs";

export type SaveCandidateState = { ok: boolean; message: string };

export async function resolveWeakIdentity(formData: FormData) {
  const id = formData.get('id');
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error('Identificador inválido.');
  const supabase = await createClient();
  const { error } = await supabase.rpc('radarrisas_resolve_weak_identity_v1', { p_review_id: id });
  if (error) throw new Error('No se pudo marcar la revisión.');
  revalidatePath('/admin');
}

export async function createWeakIdentityCandidate(formData: FormData) {
  const id = formData.get('id');
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error('Identificador inválido.');
  const supabase = await createClient();
  const { error } = await supabase.rpc('radarrisas_create_candidate_from_identity_review_v1', { p_review_id: id });
  if (error) throw new Error('No se pudo crear la candidata pendiente.');
  revalidatePath('/admin');
}

export async function reviewCandidate(formData: FormData) {
  const id = formData.get("id");
  const status = formData.get("status");

  if (
    typeof id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  ) {
    throw new Error("Identificador inválido.");
  }

  if (status !== "rejected" && status !== "duplicate") {
    throw new Error("Estado no permitido.");
  }

  const supabase = await createClient();

  const { data: auth, error: authError } =
    await supabase.auth.getClaims();

  if (authError || !auth?.claims?.sub) {
    throw new Error("Debes iniciar sesión.");
  }

  const { data: admin, error: adminError } = await supabase
    .from("admin_users")
    .select("user_id")
    .eq("user_id", auth.claims.sub)
    .maybeSingle();

  if (adminError || !admin) {
    throw new Error("No tienes permisos administrativos.");
  }

  const { data, error } = await supabase
    .from("event_candidates")
    .update({ review_status: status })
    .eq("id", id)
    .eq("review_status", "pending")
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error("No se pudo actualizar el candidato.");
  }

  if (!data) {
    throw new Error("El candidato ya fue revisado o no existe.");
  }

  revalidatePath("/admin");
}

export async function saveCandidate(
  _previousState: SaveCandidateState,
  formData: FormData
): Promise<SaveCandidateState> {
  const parsed = parseCandidateForm(formData);
  if (!parsed.values) return { ok: false, message: parsed.error };

  const result = await persistCandidate(await createClient(), parsed);
  if (result.ok) revalidatePath("/admin");
  return result;
}


  export type PublishState = {
    success: boolean;
    message: string;
  };

  export async function publishCandidate(
    _previousState: PublishState,
    formData: FormData
  ): Promise<PublishState> {

  if (formData.get("confirmed") !== "yes") {
    return {
      success: false,
      message: "Debes confirmar la revisión antes de publicar.",
    };
  }

    const id = formData.get("id");

    if (
      typeof id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    ) {
      return {
        success: false,
        message: "Identificador de evento inválido.",
      };
    }

    const supabase = await createClient();

    const { data: auth, error: authError } =
      await supabase.auth.getClaims();

    if (authError || !auth?.claims?.sub) {
      return {
        success: false,
        message: "Debes iniciar sesión nuevamente.",
      };
    }

    const { data: admin, error: adminError } = await supabase
      .from("admin_users")
      .select("user_id")
      .eq("user_id", auth.claims.sub)
      .maybeSingle();

    if (adminError || !admin) {
      return {
        success: false,
        message: "No tienes permisos administrativos.",
      };
    }

    const { error } = await supabase.rpc(
      "publish_event_candidate_reviewed_v1",
      { p_candidate_id: id, p_duplicate_reviewed: formData.get("duplicate_reviewed") === "yes" }
    );

    if (error) {
      console.error("Publicación rechazada:", {
        code: error.code,
        message: error.message,
      });

      const message =
        error.code === "P0001"
          ? error.message
          : "No se pudo publicar. Revisa los datos y vuelve a intentarlo.";

      return {
        success: false,
        message,
      };
    }

    revalidatePath("/admin");
    revalidatePath("/");
    revalidatePath("/locales");
    revalidatePath("/sitemap.xml");

    return {
      success: true,
      message: "Evento publicado correctamente.",
    };
  }


export type CreateCandidateState = {
  success: boolean;
  message: string;
};

export async function createCandidate(
  _previousState: CreateCandidateState,
  formData: FormData
): Promise<CreateCandidateState> {
  function field(name: string): string {
    const value = formData.get(name);
    return typeof value === "string" ? value.trim() : "";
  }

  const comedian = field("comedian");
  const show = field("show");
  const date = field("event_date");
  const time = field("event_time");
  const venue = field("venue");
  const comuna = field("comuna");
  const priceInput = field("price_from");

  if (!comedian || !show || !date || !time || !venue || !comuna) {
    return {
      success: false,
      message: "Completa los campos obligatorios.",
    };
  }

  if (
    comedian.length > 200 ||
    show.length > 200 ||
    venue.length > 200 ||
    comuna.length > 120
  ) {
    return {
      success: false,
      message: "Alguno de los textos supera el largo permitido.",
    };
  }

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
  ) {
    return {
      success: false,
      message: "La fecha o la hora no tienen un formato válido.",
    };
  }

  const parsedDate = new Date(`${date}T12:00:00Z`);

  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== date
  ) {
    return {
      success: false,
      message: "La fecha indicada no existe.",
    };
  }

  const price =
    priceInput === "" ? null : Number(priceInput);

  if (
    price !== null &&
    (!Number.isSafeInteger(price) || price < 0)
  ) {
    return {
      success: false,
      message: "El precio debe ser un número entero positivo o cero.",
    };
  }

  function urlField(name: string): string | null {
    const value = field(name);
    if (!value) return null;

    try {
      const url = new URL(value);
      return url.protocol === "https:" ? url.toString() : null;
    } catch {
      return null;
    }
  }

  const ticketInput = field("ticket_url");
  const sourceInput = field("source_url");

  const ticketUrl = urlField("ticket_url");
  const sourceUrl = urlField("source_url");

  if ((ticketInput && !ticketUrl) || (sourceInput && !sourceUrl)) {
    return {
      success: false,
      message: "Los enlaces deben ser URLs HTTPS válidas.",
    };
  }

  const supabase = await createClient();

  const { data: auth, error: authError } =
    await supabase.auth.getClaims();

  if (authError || !auth?.claims?.sub) {
    return {
      success: false,
      message: "Debes iniciar sesión.",
    };
  }

  const { data: admin, error: adminError } = await supabase
    .from("admin_users")
    .select("user_id")
    .eq("user_id", auth.claims.sub)
    .maybeSingle();

  if (adminError || !admin) {
    return {
      success: false,
      message: "No tienes permisos administrativos.",
    };
  }

  const { data: existing, error: searchError } = await supabase
    .from("event_candidates")
    .select("id")
    .eq("comedian", comedian)
    .eq("show", show)
    .eq("event_date", date)
    .eq("event_time", time)
    .eq("venue", venue)
    .in("review_status", ["pending", "approved"])
    .limit(1);

  if (searchError) {
    return {
      success: false,
      message: "No se pudo comprobar si existe otro candidato.",
    };
  }

  if (existing && existing.length > 0) {
    return {
      success: false,
      message: "Ya existe un candidato con esos mismos datos.",
    };
  }

  const { error } = await supabase
    .from("event_candidates")
    .insert({
      comedian,
      show,
      event_date: date,
      event_time: time,
      venue,
      venue_address: field("venue_address") || null,
      comuna,
      price_from: price,
      ticket_provider: field("ticket_provider") || null,
      ticket_url: ticketUrl,
      source_url: sourceUrl,
      editorial_notes: field("editorial_notes") || null,
    });

  if (error) {
    console.error("Error creando candidato:", error.code);
    return {
      success: false,
      message: "No fue posible guardar el espectáculo.",
    };
  }

  revalidatePath("/admin");

  return {
    success: true,
    message: "Espectáculo guardado como pendiente de revisión.",
  };
}

export type BulkPublishState = { message: string; failures: string[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// La autorización la decide la base: la RPC exige un administrador.
export async function publishCandidates(_previous: BulkPublishState, formData: FormData): Promise<BulkPublishState> {
  const ids = formData.getAll("id").filter((value): value is string => typeof value === "string" && UUID.test(value));
  const reviewed = formData.getAll("reviewed").filter((value): value is string => typeof value === "string" && UUID.test(value));
  if (formData.get("confirmed") !== "yes") return { message: "Confirma que revisaste las fuentes.", failures: [] };
  if (ids.length < 1 || ids.length > 25) return { message: "Selecciona entre 1 y 25 candidatos.", failures: [] };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("radarrisas_admin_publish_candidates_v1", { p_ids: ids, p_reviewed_ids: reviewed });
  if (error) return { message: "No se pudo publicar el lote. Verifica que la migración v1.0.1 esté aplicada.", failures: [] };

  const results = data as { id: string; ok: boolean; message?: string }[];
  const failed = results.filter((item) => !item.ok);
  const { data: names } = failed.length
    ? await supabase.from("event_candidates").select("id, comedian, event_date, event_time").in("id", failed.map((item) => item.id))
    : { data: [] };
  const label = new Map((names ?? []).map((row) => [row.id, `${row.comedian ?? "Sin nombre"} ${row.event_date ?? ""}`.trim()]));
  // Para decidir hace falta saber con qué función publicada podría coincidir.
  const similar = new Map<string, string>();
  for (const row of names ?? []) {
    if (!row.comedian || !row.event_date || !row.event_time) continue;
    const { data: sameDay } = await supabase.from("events").select("venue, event_time").eq("comedian", row.comedian).eq("event_date", row.event_date).order("event_time").limit(5);
    const exact = sameDay?.find((event) => event.event_time === row.event_time);
    if (exact) similar.set(row.id, ` — ya publicada ese día y hora en ${exact.venue}`);
    else if (sameDay?.length) similar.set(row.id, ` — publicada otra función ese día a las ${sameDay.map((event) => event.event_time.slice(0, 5)).join(", ")}`);
  }

  revalidatePath("/admin");
  revalidatePath("/");
  revalidatePath("/locales");
  revalidatePath("/sitemap.xml");
  return {
    message: `${results.length - failed.length} ${results.length - failed.length === 1 ? "publicada" : "publicadas"}, ${failed.length} sin publicar.`,
    failures: failed.map((item) => `${label.get(item.id) ?? item.id}: ${item.message}${similar.get(item.id) ?? ""}`),
  };
}
