import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, CONTACT_MAILTO } from "@/lib/contact.mjs";
import { ConsentSettings } from "@/components/analytics/Analytics";
import { measurementIdFrom } from "@/lib/analytics.mjs";

const analyticsEnabled = Boolean(
  measurementIdFrom(process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID),
);

export const metadata: Metadata = {
  title: "Política de privacidad",
  description: "Política de privacidad de RadarRisas.",
};

export default function PrivacidadPage() {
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

      <article className="mx-auto max-w-3xl px-6 py-16 md:py-24">
        <p className="text-sm font-black uppercase tracking-[0.25em] text-brand-soft">
          RadarRisas
        </p>

        <h1 className="mt-5 text-4xl font-black tracking-tight md:text-5xl">
          Política de privacidad
        </h1>

        <p className="mt-4 text-sm text-muted">
          Última actualización:{" "}
          diciembre de 2026
        </p>

        <div className="mt-12 space-y-10 leading-7 text-muted">
          <section>
            <h2 className="text-xl font-black text-foreground">
              Información general
            </h2>
            <p className="mt-3">
              RadarRisas es una plataforma informativa dedicada a recopilar y
              organizar información sobre shows de comedia y stand-up en
              Santiago y la Región Metropolitana.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-black text-foreground">
              Información personal
            </h2>
            <p className="mt-3">
              RadarRisas no solicita actualmente la creación de cuentas ni el
              ingreso de información personal para consultar la cartelera.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-black text-foreground">
              Enlaces externos
            </h2>
            <p className="mt-3">
              El sitio puede contener enlaces a plataformas externas,
              incluyendo ticketeras y sitios relacionados con los eventos.
              Al visitar esos servicios se aplican sus propias políticas de
              privacidad y condiciones de uso.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-black text-foreground">
              Cookies y servicios de terceros
            </h2>
            {analyticsEnabled ? (
              <>
                <p className="mt-3">
                  Con tu consentimiento, RadarRisas usa Google Analytics 4
                  (Google LLC) para medir de forma agregada las visitas, las
                  páginas vistas, la procedencia del tráfico, los
                  espectáculos más consultados y los clics hacia las
                  ticketeras. No enviamos tu nombre, correo ni otros datos que
                  te identifiquen directamente, ni el texto de tus búsquedas.
                </p>
                <p className="mt-3">
                  Si aceptas, Google instala las cookies <code>_ga</code> y{" "}
                  <code>_ga_*</code> para distinguir visitas recurrentes. Los
                  datos se procesan en servidores de Google, que pueden estar
                  fuera de Chile, y se conservan como máximo 2 meses en el
                  detalle de usuario. Si rechazas, no se carga Google
                  Analytics. No usamos publicidad ni señales publicitarias, y
                  el panel administrativo nunca se mide.
                </p>
                <p className="mt-3">
                  Puedes cambiar tu elección cuando quieras:
                </p>
                <ConsentSettings />
              </>
            ) : (
              <p className="mt-3">
                Si en el futuro incorporamos herramientas de analítica,
                publicidad u otros servicios que utilicen cookies o
                tecnologías similares, esta política será actualizada para
                informar sobre su utilización.
              </p>
            )}
          </section>

          <section>
            <h2 className="text-xl font-black text-foreground">Contacto</h2>
            <p className="mt-3">
              Si nos escribes, recibimos tu dirección de correo y el contenido
              de tu mensaje, y los usamos para responderte y corregir la
              cartelera. El correo lo gestiona Gmail (Google). Para consultas
              sobre privacidad o pedir que borremos tus mensajes, escribe a{" "}
              <a href={CONTACT_MAILTO} className="break-all text-brand-soft underline">
                {CONTACT_EMAIL}
              </a>
              .
            </p>
          </section>

          <section>
            <h2 className="text-xl font-black text-foreground">
              Cambios en esta política
            </h2>
            <p className="mt-3">
              Esta política puede modificarse cuando RadarRisas incorpore nuevas
              funciones o servicios. La fecha de la última actualización se
              mantendrá publicada en esta página.
            </p>
          </section>
        </div>
      </article>
    </main>
  );
}
