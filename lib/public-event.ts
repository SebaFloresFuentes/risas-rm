import { supabase } from "@/lib/supabase";

/**
 * Ficha pública verificada por slug.
 *
 * Primero consulta la tabla (la RLS solo deja ver eventos verificados y no
 * archivados). Si no hay fila ni error, recurre a la RPC de solo lectura
 * `radarrisas_public_event_v1` (migración 202612070004), que también devuelve
 * fichas archivadas con columnas públicas limitadas. Sin esa migración la RPC
 * falla y se conserva el comportamiento anterior (ficha no encontrada).
 */
export type PublicEventSummary = {
  slug: string;
  comedian: string;
  show: string;
  event_date: string;
  event_time: string | null;
  venue: string;
  comuna: string;
  archived_at?: string | null;
};

const SUMMARY_COLUMNS = "slug, comedian, show, event_date, event_time, venue, comuna, archived_at";

export async function loadPublicEventSummary(slug: string): Promise<PublicEventSummary | null> {
  const { data, error } = await supabase
    .from("events")
    .select(SUMMARY_COLUMNS)
    .eq("slug", slug)
    .eq("verified", true)
    .maybeSingle();

  if (error) return null;
  if (data) return data as PublicEventSummary;

  const archived = await supabase.rpc("radarrisas_public_event_v1", { p_slug: slug }).maybeSingle();
  if (archived.error || !archived.data) return null;
  const row = archived.data as PublicEventSummary;
  return {
    slug: row.slug,
    comedian: row.comedian,
    show: row.show,
    event_date: row.event_date,
    event_time: row.event_time,
    venue: row.venue,
    comuna: row.comuna,
    archived_at: row.archived_at ?? null,
  };
}
