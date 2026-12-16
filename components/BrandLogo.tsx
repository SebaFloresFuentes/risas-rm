/* Logo oficial de Radar Risas. No se deforma: se fija solo la altura. */
/* eslint-disable @next/next/no-img-element */

/*
 * Contraste por tema: el logo principal (letras blancas con contorno oscuro)
 * se usa sobre fondos oscuros; sobre fondos claros se usa el arte original
 * aprobado, diseñado para fondo claro. El tema lo fija data-theme en <html>
 * antes de pintar, y la variante `dark:` conmuta con CSS (sin JS ni hidratación).
 */
type BrandLogoProps = {
  /** "full" = logo completo; "compact" = completo desde sm, isotipo en móvil. */
  variant?: "full" | "compact";
};

export default function BrandLogo({ variant = "full" }: BrandLogoProps) {
  const compact = variant === "compact";
  const fullSize = "h-12 w-auto sm:h-14";

  return (
    <>
      {compact && (
        <>
          <img
            src="/brand/iconos/isotipo.svg"
            alt="Radar Risas"
            width={50}
            height={56}
            className="hidden h-12 w-auto max-sm:dark:block"
          />
          <img
            src="/brand/iconos/isotipo-claro-160.png"
            alt="Radar Risas"
            width={42}
            height={48}
            className="h-12 w-auto sm:hidden dark:hidden"
          />
        </>
      )}
      <img
        src="/brand/logos/logo-principal.svg"
        alt="Radar Risas"
        width={168}
        height={72}
        className={`hidden dark:block ${fullSize} ${compact ? "max-sm:dark:hidden" : ""}`}
      />
      <img
        src="/brand/logos/logo-claro-420.png"
        alt="Radar Risas"
        width={168}
        height={72}
        className={`dark:hidden ${fullSize} ${compact ? "max-sm:hidden" : ""}`}
      />
    </>
  );
}
