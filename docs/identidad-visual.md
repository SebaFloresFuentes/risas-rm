# Identidad visual Radar Risas (2026-12-16)

Registro del cambio de identidad visual. `STATUS.md` vive solo en la rama
`codex/fase2-p0` y no se modifica desde `main`; el bloque final está listo
para copiarse allí cuando esa rama se integre.

Leyenda: **[C]** comprobado en esta sesión · **[I]** informado, sin verificar.

## Qué se publicó

- **[C]** PR #10 (`d3576f4`, despliegue `dpl_CJW4rTJnEWtLGmr7HTLFAjucyqgC`):
  nueva identidad, tokens de color, logo, favicons, Open Graph, manifest y
  selector de tema claro/oscuro. Punto de restauración: etiqueta
  `pre-rebrand-2026-12-16` (`c91a68c`) o Instant Rollback en Vercel.
- Ajustes posteriores: menú móvil tipo hamburguesa (`components/MobileMenu.tsx`)
  con Cartelera, Locales, Nosotros, Contacto y Política de privacidad.

## Diseño

- Tokens semánticos en `app/globals.css` (`:root` oscuro y
  `:root[data-theme="light"]`). Los componentes usan utilidades de token
  (`bg-card`, `text-muted`, `bg-brand-strong`…), no hex sueltos.
- Rojo de marca `#FF073B` para acentos; `#C9002C` en botones con texto blanco
  (AA); `--rr-brand-soft` para texto rojo (claro `#FF5B78` en oscuro,
  `#C9002C` en claro).
- Tema: clave `rr-theme` en `localStorage` (`light` | `dark`); sin valor se usa
  `prefers-color-scheme`. Un script síncrono en `<head>` fija `data-theme`
  antes de pintar. `components/theme/`.
- Logo: oscuro → `logo-principal.svg` / `isotipo.svg`; claro →
  `logo-claro-420.png` / `isotipo-claro-160.png` (arte original aprobado, que
  conserva legibilidad sobre fondo claro). Activos en `public/brand/`.
- Sin cambios de lógica de negocio, base de datos, APIs, automatizaciones,
  rutas existentes ni variables de entorno. Rutas nuevas: solo
  `/manifest.webmanifest`.

## Pendientes conocidos

- **[C]** El panel de administración autenticado no se pudo revisar: la
  sesión requiere credenciales del propietario que no se manejan aquí.
- **[C]** Aviso de desarrollo preexistente: `generateMetadata` de
  `/eventos/[slug]` consulta datos sin caché (no afecta producción).

## Bloque para `STATUS.md` (rama `codex/fase2-p0`)

> **Identidad visual (2026-12-16).** PR #10 fusionado en `main` (`d3576f4`)
> con nueva identidad Radar Risas, temas claro/oscuro y menú móvil; despliegue
> de producción verificado. Sin cambios en lógica, base de datos, APIs ni
> automatizaciones. Restauración: etiqueta `pre-rebrand-2026-12-16`. Detalle:
> `docs/identidad-visual.md` en `main`. Pendiente: revisión visual del admin
> autenticado por el propietario.
