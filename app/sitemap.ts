import type { MetadataRoute } from "next";
import { supabase } from "@/lib/supabase";
import { activePerformances } from "@/lib/performance-schedule.mjs";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = "https://www.radarrisas.cl";

  const staticPages: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: `${baseUrl}/locales`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/nosotros`,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${baseUrl}/contacto`,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${baseUrl}/privacidad`,
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];

  const { data: events, error } = await supabase
    .from("events")
    .select("slug, updated_at, event_date, event_time")
    .eq("verified", true)
    .order("event_date", { ascending: true });

  if (error) {
    console.error("Error generando sitemap de eventos:", error);
    return staticPages;
  }

  // Solo funciones activas: una finalizada (120 min tras su inicio, en
  // America/Santiago) conserva su URL con `noindex`, así que no se anuncia a
  // los buscadores aunque la base todavía no la haya archivado.
  const eventPages: MetadataRoute.Sitemap = (activePerformances(events ?? []) as NonNullable<typeof events>).map((event) => ({
    url: `${baseUrl}/eventos/${event.slug}`,
    lastModified: event.updated_at,
    changeFrequency: "daily",
    priority: 0.8,
  }));

  return [...staticPages, ...eventPages];
}