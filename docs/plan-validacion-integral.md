# Plan de validación integral previo al lanzamiento (diciembre de 2026)

Fecha: 2026-12-07. Plan, no ejecución: cada fase con escrituras remotas
requiere la autorización habitual.

**Prioridades:**
- **L** (indispensable para lanzar): sin ella no se lanza.
- **D** (después): mejora que puede esperar al primer ciclo tras el
  lanzamiento.

**Entornos:**
- **Local**: pruebas automáticas y PostgreSQL aislado sin red.
- **Staging**: scripts del propietario que fallan cerrado.
- **Producción**: solo lectura, salvo los ciclos programados autorizados.

Criterio general de salida (todas las L):
- `npm test`, `npm run lint`, `npx tsc --noEmit`, `npm run build` (Webpack)
  y actionlint en verde;
- `node scripts/check-production-promotion.mjs` sin bloqueos no explicados;
- una ejecución integral en el entorno objetivo. Una prueba local aislada no
  basta.

## 1. Descubrimiento

| # | Prueba | Método | Cobertura actual | Prioridad |
|---|---|---|---|---|
| 1.1 | Las 6 fuentes responden y el manifiesto las registra | Ensayo en staging (`write_enabled=false`) | `discovery-health`, `pipeline-run` | L |
| 1.2 | Una fuente caída o con desafío anti-bots da `access_restricted`/error sin bloquear el resto | Local con *fixtures* | `access-restrictions`, `club-http-fixture` | L |
| 1.3 | Alerta de cobertura si una fuente cae por debajo de su mínimo | Local | `source-coverage` | L |
| 1.4 | Primer ciclo programado de descubrimiento tras F5 validado contra el respaldo `p0-f4-sched-20261207T012110Z` (F6) | Producción, solo lectura + `p0-f4-scheduled-check.mjs` | Pendiente: no ha habido ciclo programado | L |
| 1.5 | Límites: tiempos, tamaño de respuesta, reintentos acotados | Local | `independent-source-fetch`, extractores | L |
| 1.6 | Puntualidad del disparo (programador externo) | Tras autorizar el programador | Prototipo local (`external-scheduler`) | D |

## 2. Normalización

| # | Prueba | Método | Cobertura | Prioridad |
|---|---|---|---|---|
| 2.1 | Fechas y horas en America/Santiago; año inferido como siguiente ocurrencia, sin mover funciones ya comenzadas hoy | Local | `date-hypothesis`, `year-inference-audit` | L |
| 2.2 | Comunas: catálogo de 52; «Santiago» no confirma comuna; conflictos a revisión | Local | `venue-catalogue` | L |
| 2.3 | Precios CLP: sin precio inventado, 0 solo con evidencia explícita | Local | `test-price-extractor`, extractores | L |
| 2.4 | Títulos: oficial frente a descriptivo, sin inventar espectáculos | Local | `show-title` | L |
| 2.5 | Comediantes confirmados, inferidos o desconocidos con procedencia | Local + ensayo en staging | `performer-identification` | L |

## 3. Identidades y duplicados

| # | Prueba | Método | Cobertura | Prioridad |
|---|---|---|---|---|
| 3.1 | Cada función fechada es distinta; misma URL y distinta hora no se fusionan | Local + SQL aislado | `candidate-matching`, `source-record-identity` | L |
| 3.2 | Duplicado confirmado bloqueado en la base, también en aprobaciones concurrentes | Staging (B.3/B.4) | `test-b3-same-candidate-staging`, B4 | L (hecho en staging; repetir antes de promover) |
| 3.3 | Transición D5: vínculos inequívocos, ambiguos sin vínculo, idempotencia, revocación | Staging | Ejecutada el 07-12 (39 vínculos) | L (hecho) |
| 3.4 | Cola de revisión sin pares pasados (cierre manual) | Staging/producción, `past-pairs-check.sql` | `docs/cierre-calidad-datos-mvp.md` §2 | L |
| 3.5 | Vincular las 25 heredadas vigentes no vistas | Transición posterior | — | D |

## 4. Enriquecimiento

| # | Prueba | Método | Cobertura | Prioridad |
|---|---|---|---|---|
| 4.1 | Sugerencias solo como propuesta, sin sobrescribir campos editoriales | Local + staging (B1) | `candidate-enrichment`, `candidate-suggestions-*` | L (B1 validado en staging) |
| 4.2 | Recinto verificado aporta comuna con procedencia; conflicto se mantiene | Local | `venue-catalogue`, `evidence-assessment` | L |
| 4.3 | D7 (confirmación cruzada de intérpretes) aplicada a candidatas | Local | `cross-source-corroboration` | D |

## 5. Publicación automática

Estado:
- el motor `202612010001` solo existe en staging, en MANUAL, apagado y sin
  fuentes;
- la publicación con año inferido sigue retenida (`202612010013`);
- producción publica solo por aprobación manual.

| # | Prueba | Método | Cobertura | Prioridad |
|---|---|---|---|---|
| 5.1 | **Falla cerrada:** sin el motor no se publica nada automáticamente; el rol técnico no puede aprobar | Producción, solo lectura (RPC administrativas rechazadas a `anon`/técnico) | F4/F6, `test-c1-nonadmin-access` | L |
| 5.2 | Aprobación manual: reconocimiento de coincidencias, bloqueo de duplicados, `PT409` en revisión obsoleta | Staging | C.1/B.4 | L |
| 5.3 | Parada de emergencia del motor y `RADARRISAS_WRITE_ENABLED=false` | Staging + procedimiento | C.2 R5–R7 | L |
| 5.4 | Motor automático en producción: frontera de verificación del servidor, paridad con la aprobación manual, pruebas transaccionales y de apagado | Staging completo + decisión documentada | Parcial (C.2) | **Decisión del propietario**: L solo si se lanza con publicación automática; si no, D |
| 5.5 | Retirar la retención 013 (año inferido) | Validación integral | — | D (no retirar sin decisión documentada) |

## 6. Precios y disponibilidad

| # | Prueba | Método | Cobertura | Prioridad |
|---|---|---|---|---|
| 6.1 | Estados `available`/`limited`/`sold_out`/`unknown` con evidencia por función; un sector agotado no agota la función | Local | `commercial-lifecycle`, extractores | L |
| 6.2 | Errores, bloqueos y tiempos de espera dan `unknown` y no sobrescriben el último estado confirmado | Local + ciclo programado (F6 comercial correcto) | `commercial-lifecycle` | L (hecho en producción) |
| 6.3 | Reposición por niveles (A inmediato, B con segunda verificación); contradicción retenida | Local | `commercial-lifecycle` (14 pruebas) | L |
| 6.4 | Comedy Pass: producto principal de la función concreta, todas las variantes | Local | `source-product-id`, extractores | L |
| 6.5 | Verificación de próximas 36 h cada hora | Producción (ciclo `13 * * * *`) | Activo | L |
| 6.6 | Segunda verificación del nivel B entre ciclos, con historial | Migración futura | — | D |

## 7. Archivado

| # | Prueba | Método | Cobertura | Prioridad |
|---|---|---|---|---|
| 7.1 | La cartelera retira la función a los 120 min de su inicio (o al confirmar su fin), con cambio de horario | Local | `commercial-lifecycle` | L |
| 7.2 | v2 (`202612070003`) archiva por hora, idempotente, sin borrar ni desarchivar; solo la automatización | Aislado (hecho) → **fase 1 de E en staging** (`e-phase1.sh`) → aplicación autorizada | `test-archive-finished-local`, `e-rehearsal-*` | L |
| 7.3 | La ficha archivada sigue en su URL, «Función finalizada», sin compra, `noindex` (`202612070004`) | Aislado (hecho) → staging | `commercial-lifecycle` | L |
| 7.4 | El verificador usa la v2 y recurre a la v1 solo si la v2 no existe | Local (hecho) → ciclo comercial en staging | `commercial-lifecycle` | L |
| 7.5 | Sin la migración, una ficha archivada da 404 (degradación conocida) | Producción hoy | Comprobado | L (aceptar o aplicar 004 antes de promover) |

## 8. Panel administrativo

| # | Prueba | Método | Cobertura | Prioridad |
|---|---|---|---|---|
| 8.1 | Acceso solo para administradores; un usuario autenticado no administrador es rechazado | Staging (C.1) | `test-c1-nonadmin-access` | L (hecho en staging) |
| 8.2 | Revisar, editar, rechazar y aprobar candidatas; reconocimiento de coincidencias obligatorio | Staging, propietario | `/admin` validado | L |
| 8.3 | Panel de sugerencias y frescura de la automatización | Staging + producción | `candidate-suggestions-ui`, `automation-freshness` | L |
| 8.4 | Inicio de sesión sin OAuth mientras siga abierto el incidente | Producción, propietario | `admin-login` | L |
| 8.5 | Panel en móvil (375 px) | Navegador | No probado con sesión | D (uso del propietario en escritorio) |

## 9. Seguridad

| # | Prueba | Método | Cobertura | Prioridad |
|---|---|---|---|---|
| 9.1 | Sin secretos en el repositorio ni en artefactos o registros | `p0-f6-run-check.sh` + búsqueda | F5 | L |
| 9.2 | RPC administrativas rechazadas para `anon`, técnico y verificador | Producción, solo lectura | F4 | L |
| 9.3 | Despacho productivo con escritura solo del propietario | `fix/owner-write-dispatch` (local) → PR autorizado | `production-dispatch-owner` (10 casos) | L |
| 9.4 | RLS de `events`: anónimo sin archivadas ni no verificadas; RPC pública con columnas limitadas | Aislado (hecho) → staging | `archive-finished-performances.sql` | L |
| 9.5 | Rotación de la contraseña técnica y revocación del principal | Procedimiento documentado | `AGENTS.md` | L (ensayar una vez) |
| 9.6 | Protección de contraseñas filtradas; acciones de GitHub en Node 24 | Configuración | Pendiente | D |
| 9.7 | Cierre del incidente OAuth | Propietario | Abierto | **Decisión del propietario** |

## 10. Recuperación ante fallos

| # | Prueba | Método | Cobertura | Prioridad |
|---|---|---|---|---|
| 10.1 | Interruptor `RADARRISAS_WRITE_ENABLED=false` detiene escrituras en el siguiente ciclo | Procedimiento + prueba de expresiones | `workflow-separation` | L |
| 10.2 | Respaldo externo `0700` + huella editorial antes de cambios de automatización | Propietario | F4 | L |
| 10.3 | Healthchecks alerta si falta un ciclo; transición a «up» y recuperación | Staging/producción | C.3 V2/V3 abiertas | L |
| 10.4 | Reversión compensatoria de migraciones (D5 y E) ensayada | Aislado | Hecho | L |
| 10.5 | Caída de una fuente: `unknown` y conservación del último estado | Local + producción | Hecho | L |
| 10.6 | Caída del programador externo: respaldo `schedule` | Tras autorizar el programador | Prototipo | D |
| 10.7 | Procedimiento gratuito de recuperación de producción: volcado integral cifrado (roles, esquema, datos y `auth`), copia fuera del proveedor y restauración aislada comparada por huella. La exportación `prod-copy` no basta | Propietario (credencial de base con autorización) + aislado | Solo exportación parcial (`prod-copy`, 2026-12-08); ver `docs/control-economico.md` § 4 | L antes de cualquier migración productiva |

## 11. Experiencia móvil

| # | Prueba | Método | Cobertura | Prioridad |
|---|---|---|---|---|
| 11.1 | Portada, cartelera, ficha, locales, contacto y privacidad a 375 px sin desbordamiento horizontal | Navegador (dev) | Ficha comprobada el 07-12 (sin desbordamiento) | L |
| 11.2 | Botón de compra visible y oculto en funciones finalizadas o agotadas | Navegador + prueba estática | `commercial-lifecycle` | L |
| 11.3 | Rendimiento móvil (LCP, imágenes de caricaturas y portadas) | Lighthouse sobre la vista previa de Vercel | — | D |

## 12. SEO técnico básico

| # | Prueba | Método | Cobertura | Prioridad |
|---|---|---|---|---|
| 12.1 | `robots.txt` y `sitemap.xml` con dominio canónico; solo fichas verificadas | Build + petición local | `app/robots.ts`, `app/sitemap.ts` | L |
| 12.2 | Título, descripción, canónica y Open Graph por ficha | Navegador | Comprobado el 07-12 | L |
| 12.3 | JSON-LD `Event` válido con zona horaria de Chile | Prueba de resultados enriquecidos de Google | `EventJsonLd` | L |
| 12.4 | Ficha inexistente con `noindex`; ficha finalizada con `noindex, follow` | Navegador + prueba estática | Comprobado / `commercial-lifecycle` | L |
| 12.5 | Aviso de Next.js en desarrollo: `generateMetadata` con datos sin caché bloquea la metadata (Cache Components). No afecta al build ni al contenido. Valorar `"use cache"` con revalidación corta | Revisión | Detectado el 07-12, previo a este bloque | D |
| 12.6 | Search Console: propiedad confirmada, `sitemap.xml` enviado y vinculación con GA4 | Propietario | Metaetiqueta de verificación publicada | L (MVP de analítica) |
| 12.7 | GA4 con consentimiento: sin aceptar no hay peticiones a Google; tras aceptar, `page_view`, `view_show` y `ticket_click` en DebugView; `/admin` excluido | Local (`analytics.test.mjs`) + producción tras autorizar el ID | Integración local preparada, desactivada | L (MVP de analítica) |
| 12.8 | Consulta escrita a Vercel sobre la elegibilidad de Hobby | Propietario | Pendiente | L |

## Orden sugerido de ejecución

1. **Local, ya en verde:** pruebas, lint, `tsc`, build y actionlint.
2. **Promociones independientes** (autorizar una a una):
   - `fix/owner-write-dispatch` (9.3);
   - `codex/fase2-p0` según `check-production-promotion.mjs`.
3. **Staging:**
   - fase 1 de E (`e-phase1.sh`, solo lectura);
   - aplicación de E (autorización aparte);
   - ciclo comercial con la v2;
   - cierre de los pares pasados.
4. **Producción:**
   - F6 de descubrimiento (1.4);
   - respaldo y huella;
   - aplicación de E (autorización aparte);
   - control posterior (9.2, 3.1, campos editoriales).
5. **Revisión editorial** de las candidatas vigentes (`cierre-calidad-datos-mvp.md`).
6. **Recorrido final** en escritorio y móvil sobre producción, y SEO (11, 12).

## Directriz económica (2026-12-07, precisada el 2026-12-08)

- Costo operativo mensual objetivo de USD 0 durante el lanzamiento, sin el
  dominio. Ninguna contratación ni cambio de plan sin autorización expresa.
- Inventario, límites, respaldo gratuito, impacto del restablecimiento de la
  contraseña de PostgreSQL y condiciones para un plan superior:
  `docs/control-economico.md`.
- Analítica (GA4 y Search Console) en el MVP, con consentimiento; AdSense
  después del lanzamiento: `docs/plan-analitica-monetizacion.md`.
- Elegibilidad de Vercel Hobby sin confirmar: los Términos limitan Hobby a
  uso «personal o no comercial» sin definirlo. Hay que consultarlo antes del
  lanzamiento (`control-economico.md`, § 3.1).
- Fecha objetivo tentativa del lanzamiento: **28 de diciembre de 2026**,
  condicionada a las validaciones L.
