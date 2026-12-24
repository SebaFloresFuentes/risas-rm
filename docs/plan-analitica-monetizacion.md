# Analítica (MVP) y monetización (posterior al lanzamiento)

Fecha: 2026-12-07; alcance revisado por el propietario el 2026-12-08.
Directriz económica: `docs/control-economico.md`.

- **Analítica en el MVP:** Google Analytics 4 y Google Search Console
  **desde el lanzamiento público**.
- **AdSense:** sigue siendo posterior al lanzamiento.
- **Integración:** se prepara en local sin activar servicios externos. Se
  activa solo con autorización, al configurar el ID de medición en Vercel.
- **Prioridad:** no retrasa los trabajos críticos del lanzamiento.

## 1. Alcance del MVP

| Indicador | Cómo se obtiene | Estado |
|---|---|---|
| Visitas (sesiones) y usuarios | GA4, medición estándar | Preparado en local |
| Páginas vistas | GA4 `page_view`, incluida la navegación del cliente (*enhanced measurement*, cambios de historial) | Preparado |
| Usuarios recurrentes | GA4: usuarios nuevos frente a recurrentes, que requiere la cookie `_ga` y, por tanto, consentimiento | Preparado |
| Fuentes de tráfico | GA4: adquisición de tráfico | Preparado |
| Espectáculos más visitados | Evento `view_show` en la ficha, con `event_id`, `comedian`, `show` y `venue` (datos públicos de la cartelera) | Preparado |
| Clics hacia las ticketeras | Evento `ticket_click` con `provider` (normalizado por `ticketProviderFromUrl`), `event_id` y `placement` | Preparado |
| Posicionamiento orgánico | Search Console: consultas, impresiones, CTR y posición. Vinculación con GA4 en la administración de GA4 | Metaetiqueta de verificación ya publicada [C]; el propietario confirma la propiedad y envía `sitemap.xml` |
| Privacidad y consentimiento | Aviso propio de aceptar o rechazar, Consent Mode v2 con denegación por defecto, y `/privacidad` actualizada | Preparado |

Fuera de alcance: identificadores personales, User-ID, grabación de
sesiones, mapas de calor, píxeles publicitarios y AdSense.

## 2. Diseño técnico (local)

- `lib/analytics.ts`:
  - ID de medición desde `NEXT_PUBLIC_GA_MEASUREMENT_ID`;
  - validación del formato `G-XXXXXXXX`;
  - funciones `trackEvent`, `trackShowView` y `trackTicketClick`;
  - sin efecto si GA4 no está activo o no hay consentimiento.
- `components/analytics/Analytics.tsx`:
  - carga `gtag.js` con `next/script` (`afterInteractive`) **solo** si hay
    ID **y** el visitante aceptó;
  - Consent Mode v2: por defecto, `analytics_storage` en `denied` y los
    `ad_*` en `denied`;
  - `anonymize_ip` no aplica en GA4, que no almacena IP [I].
- `components/analytics/ConsentBanner.tsx`:
  - aviso discreto con «Aceptar» y «Rechazar», con el mismo peso visual;
  - recuerda la elección en `localStorage` (`radarrisas-consent-v1`) y
    permite cambiarla desde `/privacidad`.
- **Exclusiones:** `/admin` nunca carga el script ni el aviso.
- **Sin ID** (desarrollo, *previews* y el estado actual de producción): no se
  carga nada, no se muestra el aviso y no hay ninguna petición externa.
- **Sin dependencias nuevas:** `next/script` es del propio framework; no se
  usa `@next/third-parties`.
- **Pruebas:** `scripts/tests/analytics.test.mjs` cubre la validación del ID,
  el proveedor normalizado y la ausencia de datos personales en los
  parámetros.

## 3. Activación (requiere autorización; no bloquea el resto del lanzamiento)

1. El propietario crea la propiedad GA4 (gratuita) con retención de datos de
   2 meses, Google Signals desactivado y sin vincular a Ads.
2. El propietario define `NEXT_PUBLIC_GA_MEASUREMENT_ID` en Vercel, solo en
   *Production*. Es un cambio en Vercel, con autorización expresa.
3. Comprobar en producción:
   - sin aceptar, no hay peticiones a Google;
   - tras aceptar, `page_view` y `ticket_click` aparecen en *DebugView*.
4. El propietario confirma Search Console, envía el sitemap y vincula Search
   Console con GA4.

## 4. Privacidad y marco legal

- **Ley 21.719 [C, BCN]:** la Ley 21.855 (publicada el 2026-11-23) fija su
  entrada en vigor el **15 de octubre de 2027**. Hasta entonces rige la Ley
  19.628. El diseño ya sigue criterios exigentes: consentimiento previo
  para la analítica, información clara y posibilidad de retirarlo.
- **Pendiente:** no se ha hecho una evaluación jurídica de las obligaciones
  concretas para RadarRisas. No se presenta como cumplimiento certificado.
- **`/privacidad`:** debe describir GA4 y la finalidad de la medición, las
  cookies (`_ga`, `_ga_*`), la retención de 2 meses, la transferencia a
  Google (EE. UU.), cómo aceptar o retirar el consentimiento y el contacto.
- **Anuncios a visitantes del EEE, Reino Unido o Suiza:** Google exige una
  plataforma de consentimiento certificada [I]. Se revisa al preparar
  AdSense.

## 5. AdSense (posterior al lanzamiento)

- **Requisitos oficiales [C]:** contenido de calidad, original y con
  audiencia; cumplimiento de las políticas del programa; titular mayor de 18
  años; acceso al HTML del sitio.
- **Preparación:**
  - contenido editorial propio además de la cartelera;
  - `ads.txt` solo con una cuenta aprobada;
  - espacios reservados que no desplacen el contenido;
  - revisión del consentimiento publicitario.
- **Bloqueo previo:** elegibilidad de Vercel Hobby
  (`control-economico.md`, § 3.1).

## 6. Evaluación mensual de ingresos frente a costos

| Mes | Usuarios | Recurrentes | Páginas vistas | Clics a ticketeras | Clics orgánicos (Search Console) | Ingresos (CLP) | Costos (CLP) | Saldo | Decisión |
|---|---|---|---|---|---|---|---|---|---|

Un costo nuevo solo se propone si el saldo de los tres últimos meses lo
cubre, o si lo exigen la seguridad, la estabilidad, la recuperación o las
condiciones de un proveedor.

## Fuentes

- [Requisitos de AdSense](https://support.google.com/adsense/answer/9724).
- [Ley 21.855, BCN](https://www.bcn.cl/leychile/navegar?idNorma=1230520).
