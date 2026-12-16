import BrandLogo from "@/components/BrandLogo";
import Link from "next/link";

export default function Footer() {
    return (
      <footer className="mt-auto border-t border-line bg-header">
        <div className="mx-auto max-w-7xl px-6 py-12">
          <div className="grid gap-10 md:grid-cols-3">
            <div>
              <Link href="/" aria-label="Radar Risas, inicio" className="inline-block">
                <BrandLogo />
              </Link>
  
              <p className="mt-4 max-w-sm text-sm leading-6 text-muted">
                Tu guía para descubrir stand-up y comedia en Santiago y la
                Región Metropolitana.
              </p>
            </div>
  
            <div>
              <p className="text-sm font-bold text-foreground">
                Explorar
              </p>
  
              <div className="mt-4 flex flex-col gap-3 text-sm text-muted">
                <Link
                  href="/#cartelera"
                  className="transition hover:text-brand-soft"
                >
                  Cartelera
                </Link>
  
                <Link
                  href="/locales"
                  className="transition hover:text-brand-soft"
                >
                  Locales
                </Link>
  
                <Link
                  href="/nosotros"
                  className="transition hover:text-brand-soft"
                >
                  Nosotros
                </Link>
              </div>
            </div>
  
            <div>
              <p className="text-sm font-bold text-foreground">
                RadarRisas
              </p>
  
              <div className="mt-4 flex flex-col gap-3 text-sm text-muted">
                <Link
                  href="/contacto"
                  className="transition hover:text-brand-soft"
                >
                  Contacto
                </Link>
  
                <Link
                  href="/privacidad"
                  className="transition hover:text-brand-soft"
                >
                  Política de privacidad
                </Link>
              </div>
            </div>
          </div>
  
          <div className="mt-12 flex flex-col gap-3 border-t border-line pt-8 text-xs text-muted md:flex-row md:items-center md:justify-between">
            <p>© 2026 RadarRisas. Todos los derechos reservados.</p>
  
            <p>
              La comedia, en tu radar. ✦
            </p>
          </div>
        </div>
      </footer>
    );
  }
