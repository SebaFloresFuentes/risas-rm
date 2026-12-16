import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Nosotros",
  description:
    "Conoce RadarRisas, una cartelera independiente para descubrir stand-up y comedia en Santiago y la Región Metropolitana.",
};

export default function NosotrosPage() {
  return (
    <main className="min-h-screen bg-canvas text-foreground">
      <nav aria-label="Volver" className="border-b border-line">
        <div className="mx-auto flex max-w-5xl items-center px-6 py-5">
          <Link
            href="/"
            className="text-sm font-semibold text-muted transition hover:text-foreground"
          >
            ← Volver al inicio
          </Link>
        </div>
      </nav>

      <section className="mx-auto max-w-3xl px-6 py-16 md:py-24">
        <p className="text-sm font-black uppercase tracking-[0.25em] text-brand-soft">
          Sobre el proyecto
        </p>

        <h1 className="mt-5 text-4xl font-black tracking-tight md:text-6xl">
          La comedia de Santiago,
          <span className="text-brand-soft"> en un solo lugar.</span>
        </h1>

        <div className="mt-10 space-y-6 text-lg leading-8 text-muted">
          <p>
            RadarRisas es una cartelera independiente creada para facilitar el
            descubrimiento de shows de stand-up y comedia en Santiago y la
            Región Metropolitana.
          </p>

          <p>
            Reunimos información sobre funciones, comediantes, locales,
            fechas, horarios, precios y plataformas de venta de entradas para
            que puedas encontrar más fácilmente qué ver y dónde.
          </p>

          <p>
            RadarRisas no es una ticketera. Cuando un evento dispone de venta
            online, te dirigimos a la plataforma correspondiente para realizar
            la compra.
          </p>
        </div>

        <div className="mt-12 rounded-3xl border border-brand/20 bg-brand-strong/5 p-8">
          <h2 className="text-2xl font-black">
            🎭 Nuestra idea
          </h2>

          <p className="mt-4 leading-7 text-muted">
            Queremos que descubrir un panorama de comedia sea tan sencillo
            como abrir RadarRisas, revisar qué se presenta cerca de ti y elegir
            tu próximo show.
          </p>
        </div>
      </section>
    </main>
  );
}
