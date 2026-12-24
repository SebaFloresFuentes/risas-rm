"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { Event } from "@/types/event";
import { activeListingFromDate } from "@/lib/performance-schedule.mjs";
import { loadHighlights } from "@/lib/featured-events.mjs";

type SupabaseEvent = {
  id: string;
  slug: string;
  comedian: string;
  show: string;
  event_date: string;
  event_time: string;
  venue: string;
  comuna: string;
  price_from: number | null;
  ticket_provider: string | null;
  ticket_url: string | null;
  image_url: string | null;
  featured: boolean;
  sold_out: boolean;
  cancelled_at?: string | null;
  availability_status?: Event["availabilityStatus"] | null;
  availability_verified_at?: string | null;
  verified: boolean;
};

function mapEvent(item: SupabaseEvent): Event {
  return {
    id: item.id,
    slug: item.slug,
    comedian: item.comedian,
    show: item.show,
    date: item.event_date,
    time: item.event_time.slice(0, 5),
    venue: item.venue,
    comuna: item.comuna,
    priceFrom: item.price_from,
    ticketProvider: item.ticket_provider,
    ticketUrl: item.ticket_url,
    imageUrl: item.image_url,
    featured: item.featured,
    cancelled: Boolean(item.cancelled_at),
    soldOut:
      item.sold_out || item.availability_status === "sold_out",
    availabilityStatus:
      item.availability_status ?? (item.sold_out ? "sold_out" : "unknown"),
    availabilityVerifiedAt: item.availability_verified_at ?? null,
    verified: item.verified,
  };
}

function formatShortDate(date: string) {
  return new Intl.DateTimeFormat("es-CL", {
    day: "numeric",
    month: "short",
  })
    .format(new Date(`${date}T12:00:00`))
    .replace(".", "")
    .toUpperCase();
}

function formatPrice(price: number | null) {
  if (price === null) return "Precio por confirmar";

  return `Desde ${new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0,
  }).format(price)}`;
}

export default function FeaturedEvents() {
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchRows(featuredOnly: boolean): Promise<Event[]> {
      let query = supabase
        .from("events")
        .select("*")
        .eq("verified", true)
        .gte("event_date", activeListingFromDate());

      if (featuredOnly) query = query.eq("featured", true);

      const { data, error } = await query
        .order("event_date", { ascending: true })
        .order("event_time", { ascending: true })
        // Margen para las funciones del día anterior que ya terminaron.
        .limit(50);

      if (error) throw error;
      return ((data ?? []) as SupabaseEvent[]).map(mapEvent);
    }

    async function loadFeaturedEvents() {
      try {
        setEvents(await loadHighlights(fetchRows));
      } catch (error) {
        console.error("Error cargando destacados:", error);
        setEvents([]);
      }
      setLoading(false);
    }

    loadFeaturedEvents();
  }, []);

  if (loading) {
    return (
      <div className="space-y-3">
        {[1, 2].map((item) => (
          <div
            key={item}
            className="h-[128px] animate-pulse rounded-2xl border border-line bg-tint"
          />
        ))}
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <div className="rounded-2xl border border-line bg-tint p-6">
        <p className="font-bold text-soft">
          Estamos preparando nuevos destacados.
        </p>

        <p className="mt-2 text-sm text-muted">
          Revisa la cartelera para ver todas las próximas funciones.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {events.map((event) => (
        <a
          key={event.id}
          href={`/eventos/${event.slug}`}
          className="group block rounded-2xl border border-line bg-tint p-5 transition hover:border-brand/40 hover:bg-brand/[0.06]"
        >
          <div className="flex items-start justify-between gap-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wider text-brand-soft">
                <span>{formatShortDate(event.date)}</span>
                <span className="text-muted">·</span>
                <span>{event.time}</span>
              </div>

              <h3 className="mt-2 truncate text-xl font-black text-foreground">
                {event.comedian}
              </h3>

              <p className="mt-1 truncate text-sm font-semibold text-soft">
                {event.show}
              </p>

              <p className="mt-2 text-sm text-muted">
                {event.venue} · {event.comuna}
              </p>
            </div>

            <span className="mt-1 text-xl text-muted transition group-hover:translate-x-1 group-hover:text-brand-soft">
              →
            </span>
          </div>

          <div className="mt-4 border-t border-line pt-4 text-sm font-bold text-soft">
            {formatPrice(event.priceFrom)}
          </div>
        </a>
      ))}
    </div>
  );
}
