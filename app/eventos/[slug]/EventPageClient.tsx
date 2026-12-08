"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import EventCard from "@/components/EventCard";
import TicketLink from "@/components/analytics/TicketLink";
import ShowView from "@/components/analytics/ShowView";
import type { Event } from "@/types/event";
import { activeListingFromDate, activePerformances, isPerformanceFinished } from "@/lib/performance-schedule.mjs";

type PageProps = {
  params: Promise<{
    slug: string;
  }>;
};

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
  availability_status?: Event["availabilityStatus"] | null;
  availability_verified_at?: string | null;
  verified: boolean;
  archived_at?: string | null;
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
    soldOut:
      item.sold_out || item.availability_status === "sold_out",
    availabilityStatus:
      item.availability_status ?? (item.sold_out ? "sold_out" : "unknown"),
    availabilityVerifiedAt: item.availability_verified_at ?? null,
    verified: item.verified,
  };
}

function formatPrice(price: number | null) {
  if (price === null) return "Por confirmar";

  return new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0,
  }).format(price);
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat("es-CL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${date}T12:00:00`));
}

export default function EventPage({ params }: PageProps) {
  const { slug } = use(params);

  const [event, setEvent] = useState<Event | null>(null);
  const [relatedEvents, setRelatedEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [archived, setArchived] = useState(false);

  useEffect(() => {
    async function loadEvent() {
      setLoading(true);
      setNotFound(false);

      const { data, error } = await supabase
        .from("events")
        .select("*")
        .eq("slug", slug)
        .eq("verified", true)
        .maybeSingle();

      let row = (data as SupabaseEvent | null) ?? null;
      if (!error && !row) {
        // Ficha archivada (función finalizada): la cartelera no la muestra,
        // pero su URL se conserva mediante la RPC pública de columnas
        // limitadas. Si la RPC aún no existe, se mantiene el 404 actual.
        const { data: archived, error: archivedError } = await supabase
          .rpc("radarrisas_public_event_v1", { p_slug: slug })
          .maybeSingle();
        if (archivedError) console.error(archivedError);
        row = (archived as SupabaseEvent | null) ?? null;
      }

      if (error || !row) {
        console.error(error);
        setNotFound(true);
        setLoading(false);
        return;
      }

      const currentEvent = mapEvent(row);
      setArchived(Boolean(row.archived_at));
      setEvent(currentEvent);

      const { data: relatedData, error: relatedError } = await supabase
        .from("events")
        .select("*")
        .eq("comedian", currentEvent.comedian)
        .eq("verified", true)
        .neq("id", currentEvent.id)
        .gte("event_date", activeListingFromDate())
        .order("event_date", { ascending: true })
        .order("event_time", { ascending: true })
        .limit(8);

      if (relatedError) {
        console.error(relatedError);
        setRelatedEvents([]);
      } else {
        setRelatedEvents(
          activePerformances(((relatedData ?? []) as SupabaseEvent[]).map(mapEvent)).slice(0, 3)
        );
      }

      setLoading(false);
    }

    loadEvent();
  }, [slug]);

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#0d0d15] text-zinc-500">
        Cargando show...
      </main>
    );
  }

  if (notFound || !event) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#0d0d15] px-6 text-center text-white">
        <div className="text-6xl">🎭</div>

        <h1 className="mt-6 text-3xl font-black">
          No encontramos este show
        </h1>

        <Link
          href="/#cartelera"
          className="mt-8 rounded-xl bg-purple-400 px-6 py-3 font-black text-purple-950"
        >
          Volver a la cartelera
        </Link>
      </main>
    );
  }

  // Ficha histórica: accesible por su URL, pero identificada como finalizada
  // (120 min después del inicio, America/Santiago) y sin enlace de compra.
  // Una ficha archivada por la base cuenta como finalizada aunque el reloj
  // del visitante difiera: nunca vuelve a ofrecer la compra.
  const finished = archived || isPerformanceFinished(event);

  return (
    <main className="min-h-screen bg-[#0d0d15] text-white">
      <ShowView
        id={event.id}
        comedian={event.comedian}
        show={event.show}
        venue={event.venue}
      />
      <nav aria-label="Volver" className="border-b border-white/10">
        <div className="mx-auto flex max-w-7xl items-center px-6 py-5">
          <Link
            href="/#cartelera"
            className="text-sm font-semibold text-zinc-400 transition hover:text-white"
          >
            ← Volver a cartelera
          </Link>
        </div>
      </nav>

      {/* Información principal */}
      <section className="mx-auto grid max-w-7xl gap-12 px-6 py-16 lg:grid-cols-[1.1fr_0.9fr] lg:py-24">
        <div>
          <Link
            href={`/?venue=${encodeURIComponent(event.venue)}#cartelera`}
            className="text-sm font-black uppercase tracking-[0.25em] text-purple-400 transition hover:text-purple-300"
          >
            {event.venue} · {event.comuna}
          </Link>

          {finished && (
            <p role="status" className="mt-5 inline-block rounded-full border border-zinc-400/40 bg-white/5 px-4 py-1 text-sm font-bold text-zinc-200">
              Función finalizada
            </p>
          )}

          <h1 className="mt-5 text-5xl font-black tracking-tight md:text-7xl">
            {event.comedian}
          </h1>

          <h2 className="mt-4 text-2xl font-bold text-zinc-400 md:text-3xl">
            {event.show}
          </h2>

          <div className="mt-10 space-y-5 border-t border-white/10 pt-8 text-lg">
            <p>
              📅{" "}
              <span className="capitalize">
                {formatDate(event.date)}
              </span>
            </p>

            <p>🕗 {event.time} hrs</p>

            <p>
              📍 {event.venue} · {event.comuna}
            </p>

            {event.ticketProvider && (
              <p>
                🎟️ Entradas vía{" "}
                <strong>{event.ticketProvider}</strong>
              </p>
            )}
          </div>
        </div>

        {/* Compra */}
        <aside className="h-fit rounded-3xl border border-white/10 bg-[#181720] p-8 lg:sticky lg:top-8">
          <p className="text-sm text-zinc-500">
            Entradas desde
          </p>

          <p className="mt-2 text-4xl font-black">
            {formatPrice(event.priceFrom)}
          </p>

          {!finished && event.availabilityStatus === "limited" && (
            <p className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm font-bold text-amber-200">
              Últimas entradas informadas por la ticketera.
            </p>
          )}

          {event.ticketUrl && !event.soldOut && !finished ? (
            <TicketLink
              href={event.ticketUrl}
              eventId={event.id}
              provider={event.ticketProvider}
              placement="event_page"
              className="mt-8 flex w-full items-center justify-center rounded-xl bg-purple-400 px-6 py-4 font-black text-purple-950 transition hover:bg-purple-300"
            >
              Comprar entradas →
            </TicketLink>
          ) : (
            <button
              disabled
              className="mt-8 w-full cursor-not-allowed rounded-xl bg-white/5 px-6 py-4 font-bold text-zinc-600"
            >
              {finished
                ? "Función finalizada"
                : event.soldOut
                  ? "Entradas agotadas"
                  : "Entradas por confirmar"}
            </button>
          )}

          <p className="mt-5 text-center text-xs leading-5 text-zinc-600">
            La compra se realiza directamente en la ticketera oficial.
          </p>
        </aside>
      </section>

      {/* Shows relacionados */}
      {relatedEvents.length > 0 && (
        <section className="border-t border-white/10">
          <div className="mx-auto max-w-7xl px-6 py-16 lg:py-20">
            <div className="mb-10">
              <p className="text-xs font-black uppercase tracking-[0.25em] text-purple-400">
                Más de {event.comedian}
              </p>

              <div className="mt-3 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                <h2 className="text-3xl font-black tracking-tight md:text-4xl">
                  También te puede interesar
                </h2>

                <Link
                  href={`/?search=${encodeURIComponent(
                    event.comedian
                  )}#cartelera`}
                  className="text-sm font-bold text-purple-400 transition hover:text-purple-300"
                >
                  Ver cartelera →
                </Link>
              </div>
            </div>

            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {relatedEvents.map((relatedEvent) => (
                <EventCard
                  key={relatedEvent.id}
                  event={relatedEvent}
                />
              ))}
            </div>
          </div>
        </section>
      )}

      <footer className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-6 py-8 text-sm text-zinc-600 md:flex-row md:items-center md:justify-between">
          <p>© 2026 RadarRisas</p>
          <p>Comedia y stand-up en la Región Metropolitana.</p>
        </div>
      </footer>
    </main>
  );
}
