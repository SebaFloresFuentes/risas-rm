import Image from "next/image";
import type { Caricature } from "@/lib/caricatures";

// Ancho real de la tarjeta: 1 columna en móvil, 2 en md y 3 en lg dentro de
// max-w-7xl (≈ 400 px). El optimizador sirve la variante más cercana.
const CARD_SIZES = "(min-width: 1024px) 400px, (min-width: 768px) 50vw, 100vw";

type ComedianCaricatureProps = {
  caricature: Caricature;
};

/**
 * Caricatura completa, sin recortes ni deformación (object-contain). Detrás,
 * la misma imagen desenfocada rellena el espacio sobrante cuando la
 * proporción no coincide con la tarjeta. Ambas capas usan la misma URL, por
 * lo que el navegador la descarga una sola vez.
 */
export default function ComedianCaricature({
  caricature,
}: ComedianCaricatureProps) {
  return (
    <>
      <Image
        src={caricature.image.src}
        alt=""
        aria-hidden
        fill
        sizes={CARD_SIZES}
        className="scale-110 object-cover opacity-50 blur-2xl"
      />
      <Image
        src={caricature.image.src}
        alt={`Caricatura de ${caricature.name}`}
        fill
        sizes={CARD_SIZES}
        className="object-contain transition duration-500 group-hover:scale-105"
      />
    </>
  );
}
