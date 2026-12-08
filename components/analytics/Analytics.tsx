"use client";

import Script from "next/script";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { isTrackedPath, pageViewParams } from "@/lib/analytics.mjs";
import {
  GA_MEASUREMENT_ID,
  readConsent,
  saveConsent,
  previousPageTitle,
  setCollectionEnabled,
  subscribeConsent,
  trackPageView,
} from "./consent";

// En el servidor y durante la hidratación se asume «sin decidir» sin mostrar
// el aviso; el valor real llega en el primer render del cliente.
const serverConsent = () => "pending" as const;

export function useConsent() {
  return useSyncExternalStore(subscribeConsent, readConsent, serverConsent);
}

/**
 * GA4 del MVP. Sin NEXT_PUBLIC_GA_MEASUREMENT_ID no renderiza nada.
 * Solo carga gtag.js tras «Aceptar» y nunca en /admin.
 */
export default function Analytics() {
  const pathname = usePathname();
  const consent = useConsent();
  const tracked = isTrackedPath(pathname);
  const granted = consent === "granted";

  useEffect(() => {
    if (!GA_MEASUREMENT_ID) return;
    // Fuera de /admin y con consentimiento se mide; en cualquier otro caso,
    // gtag (si ya se cargó) queda deshabilitado por completo.
    setCollectionEnabled(granted && tracked);
    if (!granted || !tracked) return;
    // En la navegación de cliente, Next actualiza el título después de
    // cambiar la ruta: se espera a que cambie (máximo 1,5 s) para que la
    // page_view no herede el título de la página anterior.
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const send = () => {
      const title = document.title;
      const stale = !title || title === previousPageTitle();
      if (stale && Date.now() - started < 1500) {
        timer = setTimeout(send, 100);
        return;
      }
      trackPageView(
        pageViewParams({ origin: window.location.origin, pathname, title }),
      );
    };
    send();
    return () => clearTimeout(timer);
  }, [granted, tracked, pathname]);

  if (!GA_MEASUREMENT_ID || !tracked) return null;

  return (
    <>
      {granted && (
        <Script
          id="ga4"
          src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
          strategy="afterInteractive"
        />
      )}
      {consent === null && <ConsentBanner />}
    </>
  );
}

function ConsentBanner() {
  return (
    <div
      role="region"
      aria-label="Preferencias de analítica"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-xl rounded-2xl border border-white/10 bg-[#181720]/95 p-5 text-sm text-zinc-300 shadow-2xl backdrop-blur"
    >
      <p className="leading-6">
        Usamos Google Analytics para saber qué shows interesan más y mejorar
        la cartelera. Solo se activa si lo aceptas.{" "}
        <Link href="/privacidad" className="font-semibold text-purple-300 underline">
          Más información
        </Link>
      </p>
      <div className="mt-4 flex gap-3">
        <button
          type="button"
          onClick={() => saveConsent("granted")}
          className="flex-1 rounded-xl bg-purple-400 px-4 py-2 font-black text-purple-950 transition hover:bg-purple-300"
        >
          Aceptar
        </button>
        <button
          type="button"
          onClick={() => saveConsent("denied")}
          className="flex-1 rounded-xl bg-purple-400 px-4 py-2 font-black text-purple-950 transition hover:bg-purple-300"
        >
          Rechazar
        </button>
      </div>
    </div>
  );
}

/** Control para /privacidad: muestra la elección y permite cambiarla. */
export function ConsentSettings() {
  const consent = useConsent();
  if (!GA_MEASUREMENT_ID) return null;
  const label =
    consent === "granted"
      ? "Aceptada"
      : consent === "denied"
        ? "Rechazada"
        : "Sin decidir";
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <span className="text-sm">
        Tu elección actual: <strong className="text-white">{label}</strong>
      </span>
      <button
        type="button"
        onClick={() => saveConsent(consent === "granted" ? "denied" : "granted")}
        className="rounded-xl border border-white/10 px-4 py-2 text-sm font-bold text-white transition hover:border-purple-400/40"
      >
        {consent === "granted" ? "Retirar consentimiento" : "Aceptar analítica"}
      </button>
    </div>
  );
}
