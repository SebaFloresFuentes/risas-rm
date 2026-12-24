import { Suspense } from "react";
import EventJsonLd from "@/components/EventJsonLd";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { loadPublicEventSummary } from "@/lib/public-event";
import { isPerformanceFinished } from "@/lib/performance-schedule.mjs";

type Props = {
  children: ReactNode;
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({
  params,
}: Props): Promise<Metadata> {
  const { slug } = await params;

  const event = await loadPublicEventSummary(slug);

  if (!event) {
    return {
      title: "Evento no encontrado",
      robots: { index: false, follow: false },
    };
  }

  const date = new Intl.DateTimeFormat("es-CL", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "America/Santiago",
  }).format(new Date(`${event.event_date}T12:00:00-03:00`));

  // Una función finalizada conserva su URL, pero no se ofrece en buscadores
  // como próxima función.
  const finished = Boolean(event.archived_at) || isPerformanceFinished(event);
  const title = `${finished ? "Función finalizada: " : ""}${event.comedian} en ${event.comuna} | ${event.show}`;

  const description =
    `${event.comedian} presenta ${event.show} ` +
    `el ${date} en ${event.venue}, ${event.comuna}. ` +
    "Revisa la información de la función en RadarRisas.";

  const canonical = `/eventos/${slug}`;

  return {
    title,
    description,
    alternates: {
      canonical,
    },
    ...(finished ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      title: `${title} | RadarRisas`,
      description,
      url: canonical,
      type: "website",
      locale: "es_CL",
      siteName: "RadarRisas",
      images: [
        {
          url: "/brand/redes/og-radar-risas-1200x630.png",
          width: 1200,
          height: 630,
          alt: "Radar Risas",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      images: ["/brand/redes/og-radar-risas-1200x630.png"],
      title: `${title} | RadarRisas`,
      description,
    },
  };
}

export default function EventLayout({
  children,
  params,
}: Props) {
  return (
    <>
      <Suspense fallback={null}>
        <EventJsonLd params={params} />
      </Suspense>

      {children}
    </>
  );

}
