import type { Event } from "@/types/event";
import EventArtwork from "@/components/EventArtwork";
import ComedianCaricature from "@/components/ComedianCaricature";
import { getCaricatureForEvent } from "@/lib/caricatures";
import TicketLink from "@/components/analytics/TicketLink";

type EventCardProps = {
  event: Event;
};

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
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date(`${date}T12:00:00`));
}

export default function EventCard({ event }: EventCardProps) {
  const unavailable = event.soldOut || event.cancelled;
  // Prioridad de portada: caricatura del comediante (por id estable) →
  // imagen del evento → portada generada de respaldo.
  const caricature = getCaricatureForEvent(event);

  return (
    <article
      className={`group relative overflow-hidden rounded-3xl border bg-card
        transition duration-300 hover:-translate-y-1
        ${
          event.featured
            ? "border-brand/40 shadow-[0_0_40px_rgba(255,7,59,0.14)]"
            : "border-line hover:border-brand/30"
        }
      `}
    >
      {/* Imagen / portada */}
      <div className="relative flex h-56 items-center justify-center overflow-hidden bg-gradient-to-br from-[#2a0a12] via-[#1a1012] to-black">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(255,7,59,.28),transparent_45%)]" />

        {/* Agotado: la portada pierde color para distinguirla de un vistazo. */}
        <div className={unavailable ? "absolute inset-0 flex items-center justify-center grayscale opacity-50" : "contents"}>
        {caricature ? (
          <ComedianCaricature caricature={caricature} />
        ) : event.imageUrl ? (
          // Las imágenes editoriales provienen de dominios externos variables.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={event.imageUrl}
            alt={`${event.comedian} - ${event.show}`}
            className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105"
          />
        ) : (
          <EventArtwork
            comedian={event.comedian}
            show={event.show}
            date={event.date}
          />
        )}
        </div>

        {(caricature || event.imageUrl) && (
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-black/20" />
        )}

        {event.featured &&
          !unavailable &&
          event.availabilityStatus !== "limited" && (
          <span className="absolute right-4 top-4 rounded-full bg-brand-strong px-3 py-2 text-[10px] font-black tracking-wide text-white">
            DESTACADO
          </span>
        )}

        {!event.cancelled && event.availabilityStatus === "limited" && (
          <span className="absolute right-4 top-4 rounded-full bg-amber-400 px-3 py-2 text-[10px] font-black tracking-wide text-amber-950">
            ÚLTIMAS ENTRADAS
          </span>
        )}

        {unavailable && (
          <span className="absolute right-4 top-4 rounded-full bg-brand-strong px-4 py-2 text-sm font-black tracking-wide text-white">
            {event.cancelled ? "CANCELADO" : "AGOTADO"}
          </span>
        )}
      </div>

      {/* Información */}
      <div className="p-6">
        <a href={`/eventos/${event.slug}`} className="inline-block">
          <h3 className="text-2xl font-black tracking-tight text-foreground transition hover:text-brand-soft">
            {event.comedian}
          </h3>
        </a>

        <p className="mt-1 line-clamp-2 text-sm font-semibold text-soft">
          {event.show}
        </p>

        <div className="mt-5 space-y-3 text-sm text-muted">
          <p className="flex items-start gap-3">
            <span>📅</span>
            <span>
              {formatDate(event.date)} · {event.time} hrs
            </span>
          </p>

          <p className="flex items-start gap-3">
            <span>📍</span>
            <span>
              {event.venue}
              <span className="text-muted"> · </span>
              {event.comuna}
            </span>
          </p>

          {event.ticketProvider && (
            <p className="flex items-start gap-3">
              <span>🎟️</span>
              <span>
                Entradas vía{" "}
                <strong className="font-semibold text-soft">
                  {event.ticketProvider}
                </strong>
              </span>
            </p>
          )}
        </div>

        {/* Precio + CTA */}
        <div className="mt-6 flex items-center justify-between gap-6 border-t border-line pt-6">
          <div>
            <p className="text-xs text-muted">Entradas desde</p>

            <p className={`mt-1 whitespace-nowrap text-lg font-black sm:text-xl ${unavailable ? "text-muted line-through" : "text-foreground"}`}>
              {formatPrice(event.priceFrom)}
            </p>
          </div>

          {event.ticketUrl && !unavailable ? (
            <TicketLink
              href={event.ticketUrl}
              eventId={event.id}
              provider={event.ticketProvider}
              placement="card"
              className="shrink-0 rounded-xl bg-brand-strong px-5 py-3 text-sm font-black text-white transition hover:bg-brand-deep"
            >
              Comprar →
            </TicketLink>
          ) : (
            <button
              disabled
              className="shrink-0 cursor-not-allowed rounded-xl bg-tint px-5 py-3 text-sm font-bold text-muted"
            >
              {event.cancelled ? "Cancelado" : event.soldOut ? "Agotado" : "Próximamente"}
            </button>
          )}
        </div>
      </div>

      {/* Borde inferior de eventos destacados */}
      {event.featured && (
        <div className="absolute inset-x-0 bottom-0 h-[2px] bg-gradient-to-r from-transparent via-brand to-transparent" />
      )}
    </article>
  );
}
