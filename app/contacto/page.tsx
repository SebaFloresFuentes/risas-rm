import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Contacto",
  description:
    "Información de contacto para comediantes, productores, locales y usuarios de RadarRisas.",
};

export default function ContactoPage() {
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
          Contacto
        </p>

        <h1 className="mt-5 text-4xl font-black tracking-tight md:text-6xl">
          Hablemos de
          <span className="text-brand-soft"> comedia.</span>
        </h1>

        <p className="mt-8 text-lg leading-8 text-muted">
          Si eres comediante, productor, representante de un local o quieres
          informarnos sobre una función que debería aparecer en RadarRisas,
          podrás contactarnos desde aquí.
        </p>

        <div className="mt-12 rounded-3xl border border-line bg-card p-8">
          <h2 className="text-xl font-black">
            Publicar o corregir un evento
          </h2>

          <p className="mt-4 leading-7 text-muted">
            Próximamente habilitaremos nuestro canal oficial de contacto para
            recibir nuevas funciones, correcciones y consultas.
          </p>
        </div>

        <div className="mt-6 rounded-3xl border border-line bg-card p-8">
          <h2 className="text-xl font-black">
            Productores y locales
          </h2>

          <p className="mt-4 leading-7 text-muted">
            RadarRisas también contempla espacios destacados para promocionar
            funciones y ayudar a que nuevos públicos descubran la cartelera
            de comedia de la Región Metropolitana.
          </p>
        </div>
      </section>
    </main>
  );
}
