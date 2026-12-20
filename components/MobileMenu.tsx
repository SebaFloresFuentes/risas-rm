"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { NAV_LINKS, isActive } from "@/components/NavLinks";

const MENU_LINKS = [...NAV_LINKS, { href: "/privacidad", label: "Política de privacidad" }];

export const MENU_BUTTON_CLASS =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-soft transition hover:border-brand hover:text-foreground md:hidden";

function MenuIcon({ open }: { open: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
    </svg>
  );
}

/** Marcador estático mientras se resuelve la ruta (Suspense del servidor). */
export function MobileMenuPlaceholder() {
  return (
    <button type="button" aria-label="Abrir menú" aria-expanded="false" className={MENU_BUTTON_CLASS}>
      <MenuIcon open={false} />
    </button>
  );
}

export default function MobileMenu() {
  const pathname = usePathname();
  // Se guarda la ruta en que se abrió: al navegar, el menú se cierra solo.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpenAt(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        buttonRef.current?.focus();
      }
    };
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target)) close();
    };
    // Si la pantalla pasa a escritorio, el menú ya no aplica.
    const mq = window.matchMedia("(min-width: 768px)");
    const onMq = () => mq.matches && close();
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    mq.addEventListener("change", onMq);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      mq.removeEventListener("change", onMq);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={open ? "Cerrar menú" : "Abrir menú"}
        aria-expanded={open}
        aria-controls="menu-movil"
        onClick={() => setOpenAt(open ? null : pathname)}
        className={MENU_BUTTON_CLASS}
      >
        <MenuIcon open={open} />
      </button>

      {open && (
        <div
          ref={panelRef}
          id="menu-movil"
          className="absolute inset-x-0 top-full max-h-[calc(100dvh-5rem)] overflow-y-auto border-b border-line bg-header shadow-xl md:hidden"
        >
          <nav aria-label="Menú móvil" className="mx-auto flex max-w-7xl flex-col px-4 py-3 sm:px-6">
            {MENU_LINKS.map(({ href, label }) => {
              const active = isActive(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setOpenAt(null)}
                  className={`flex min-h-12 items-center border-l-2 px-4 text-base font-medium transition ${
                    active
                      ? "border-brand bg-tint text-foreground"
                      : "border-transparent text-soft hover:bg-tint hover:text-brand-soft"
                  }`}
                >
                  {label}
                </Link>
              );
            })}
          </nav>
        </div>
      )}
    </>
  );
}
