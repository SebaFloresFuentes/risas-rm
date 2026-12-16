import { Suspense } from "react";
import Link from "next/link";
import EventsGrid from "@/components/EventsGrid";
import FeaturedEvents from "@/components/FeaturedEvents";


export default function Home() {
  return (
<main className="min-h-screen bg-canvas text-foreground">
      {/* Navegación */}
   

      {/* Hero */}
    {/* Hero */}
<section className="relative overflow-hidden border-b border-line">
  {/* Iluminación de fondo */}
  <div className="pointer-events-none absolute inset-0">
    <div className="absolute -right-32 -top-40 h-[600px] w-[600px] rounded-full bg-brand/15 blur-[130px]" />
    <div className="absolute left-[20%] top-[45%] h-72 w-72 rounded-full bg-brand/10 blur-[120px]" />
  </div>

  <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-6 py-20 lg:min-h-[620px] lg:grid-cols-[1.05fr_0.95fr] lg:py-24">
    {/* Contenido principal */}
    <div>
      <div className="inline-flex items-center gap-2 rounded-full border border-brand/30 bg-brand/10 px-4 py-2 text-xs font-black tracking-[0.15em] text-brand-soft">
        <span className="text-brand-soft">✦</span>
        TU GUÍA DE COMEDIA EN SANTIAGO
      </div>

      <h1 className="mt-7 max-w-3xl text-5xl font-black leading-[0.98] tracking-[-0.055em] md:text-7xl">
        La comedia,
        <span className="block text-brand-soft">en tu radar.</span>
      </h1>

      <p className="mt-7 max-w-xl text-lg leading-8 text-muted">
        Stand-up, bares y noches de comedia en Santiago y toda la
        Región Metropolitana. Encuentra el show, revisa el precio y
        compra en la ticketera oficial.
      </p>

      {/* Búsqueda rápida */}
      <form
        action="/"
        className="mt-9 flex max-w-xl flex-col gap-3 rounded-2xl border border-line bg-tint p-2 sm:flex-row"
      >
        <div className="flex flex-1 items-center gap-3 px-3">
          <span className="text-muted">⌕</span>

          <input
            type="search"
            name="search"
            placeholder="Comediante, local o comuna..."
            className="w-full bg-transparent py-3 text-sm text-foreground outline-none placeholder:text-muted"
          />
        </div>

        <button
          type="submit"
          className="rounded-xl bg-brand-strong px-6 py-3 text-sm font-black text-white transition hover:bg-brand-deep"
        >
          Buscar
        </button>
      </form>

      <div className="mt-6 flex flex-wrap gap-x-6 gap-y-3 text-sm text-muted">
        <span>📍 Región Metropolitana</span>
        <span>🎟️ Entradas oficiales</span>
        <span>🔄 Actualización semanal</span>
      </div>
    </div>

    {/* Panel derecho */}
    <div className="relative">
      <div className="absolute -inset-10 bg-brand/10 blur-3xl" />

      <div className="relative overflow-hidden rounded-[32px] border border-brand/20 bg-surface p-6 shadow-2xl shadow-black/30 md:p-8">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.2em] text-brand-soft">
              En cartelera
            </p>

            <h2 className="mt-2 text-2xl font-black">
              Shows destacados
            </h2>
          </div>

          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/20 bg-brand-strong/10 text-2xl">
            🎙️
          </div>
        </div>

        <div className="mt-7">
          <FeaturedEvents />
        </div>

        {/* Pie del panel */}
        <div className="mt-6 flex items-center justify-between border-t border-line pt-6">
          <div>
            <p className="text-xs text-muted">
              Cartelera
            </p>

            <p className="mt-1 text-sm font-bold text-soft">
              Santiago · RM
            </p>
          </div>

          <Link
            href="/#cartelera"
            className="text-sm font-black text-brand-soft transition hover:text-brand-soft"
          >
            Ver todos →
          </Link>
        </div>
      </div>
    </div>
  </div>

  {/* Accesos rápidos */}
  <div className="relative border-t border-line bg-tint">
    <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-8 gap-y-4 px-6 py-5">
      <span className="text-xs font-black uppercase tracking-[0.15em] text-muted">
        Descubre
      </span>

      <Link
        href="/#cartelera"
        className="text-sm font-semibold text-muted transition hover:text-brand-soft"
      >
        Esta semana
      </Link>

      <Link
        href="/#cartelera"
        className="text-sm font-semibold text-muted transition hover:text-brand-soft"
      >
        Próximos shows
      </Link>

      <Link
        href="/locales"
        className="text-sm font-semibold text-muted transition hover:text-brand-soft"
      >
        Locales
      </Link>

      <Link
        href="/#cartelera"
        className="text-sm font-semibold text-muted transition hover:text-brand-soft"
      >
        Ver cartelera completa →
      </Link>
    </div>
  </div>
</section>

      {/* Cartelera */}
      <section id="cartelera" className="mx-auto max-w-7xl px-6 py-20">
        <div className="mb-10">
          <span className="rounded-full border border-brand/30 bg-brand/10 px-4 py-2 text-xs font-bold text-brand-soft">
            ENCUENTRA TU PANORAMA
          </span>

          <h2 className="mt-6 text-4xl font-black tracking-tight">
            Próximos shows
          </h2>

          <p className="mt-3 text-muted">
            Comedia y stand-up en distintos rincones de Santiago.
          </p>
        </div>

        {/* Filtros */}
        <div className="mb-10">
          
        </div>


        {/* Aquí pondremos los eventos */}
        <Suspense
        fallback={
          <div className="py-16 text-center text-muted">
            Cargando cartelera...
          </div>
        }
>
  <EventsGrid />
</Suspense>
      </section>

      {/* Publicidad */}
      <section className="mx-auto max-w-7xl px-6 pb-20">
        <div className="rounded-2xl border border-dashed border-line bg-tint p-8 text-center">
          <p className="text-xs font-bold tracking-[0.2em] text-muted">
            PUBLICIDAD
          </p>

          <p className="mt-3 text-sm text-muted">
            Espacio preparado para Google AdSense
          </p>
        </div>
      </section>

      {/* Footer */}
     
    </main>
  );
}
