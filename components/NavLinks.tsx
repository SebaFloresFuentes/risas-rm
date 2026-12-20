"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const NAV_LINKS = [
  { href: "/#cartelera", label: "Cartelera" },
  { href: "/locales", label: "Locales" },
  { href: "/nosotros", label: "Nosotros" },
  { href: "/contacto", label: "Contacto" },
];

export function isActive(pathname: string, href: string) {
  if (href === "/#cartelera") return pathname === "/" || pathname.startsWith("/eventos");
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Resuelve la ruta activa en el cliente (requiere Suspense en el servidor). */
export default function NavLinks() {
  return <NavLinksView pathname={usePathname()} />;
}

export function NavLinksView({ pathname }: { pathname: string }) {
  return (
    <nav aria-label="Principal" className="hidden items-center gap-8 text-sm md:flex">
      {NAV_LINKS.map(({ href, label }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`border-b-2 py-1 font-medium transition ${
              active
                ? "border-brand text-foreground"
                : "border-transparent text-soft hover:text-brand-soft"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
