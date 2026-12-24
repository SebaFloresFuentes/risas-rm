# RadarRisas v1.0.1 — candidato para evaluación

Rama local `release/v1.0.1`, creada desde `main` (`05ecc42`). Sin push, sin fusión y sin cambios en producción.
Fecha: 24-12-2026.

## Cambios

| # | Mejora | Estado | Alcance y límites |
|---|---|---|---|
| 1 | Comedy Pass sin año | Hecho | Año inferido solo si el enlace final es el publicado, o si la ficha está en la cartelera de la ciudad. Un agotado inferido pide segunda comprobación. |
| 2 | PuntoTicket | Hecho | Estado por función (fecha y hora) y precio en enlaces cortos. |
| 3 | Agotados visibles | Hecho | Sello, imagen atenuada, precio tachado y botón deshabilitado. |
| 4 | Editar publicadas | Hecho en código | `/admin/eventos`: editar, retirar, restaurar; historial y control de edición simultánea. Precio y disponibilidad editados a mano quedan protegidos de la automatización hasta liberarlos. |
| 5 | Aprobación masiva | Hecho en código | Hasta 25, con resultado por ficha y confirmación aparte para coincidencias o contradicciones. |
| 6 | Identificadores estructurados | Hecho, apagado | Columnas, relleno de históricas y disparador. La ingesta completa título e ID solo con `RADARRISAS_STRUCTURED_IDS=true`. |
| 7 | Duplicados | Mejora acotada | La publicación usa las columnas estructuradas y detecta comediante + recinto + fecha + hora. No hay un nuevo motor de coincidencias difusas. |
| 8 | Funciones de la RM sin procesar | Parcial | El recinto del catálogo verificado sitúa las que no traen dirección: 9 de las 39 sin región de la corrida del 24-12. Las otras 30 no están en el catálogo (en su mayoría, otras ciudades). |
| 9 | Fechas y horarios contradictorios | Hecho para Comedy Pass | Compara título y texto. En la corrida del 24-12 marca 4 (incluida Iván Arenas). No decide cuál es correcto. |
| 10 | Caricaturas | Sin cambios en la asignación | Ya era automática por nombre. Se agrega `scripts/report-caricatures.mjs`: 31 comediantes de la cartelera no tienen imagen. No se generaron imágenes. |
| 11 | Panel: rendimiento y búsqueda | Hecho | Corrige nombres con punto («Mr. Feromonas»), busca también por recinto, consultas en paralelo y 25 pendientes por página. No se midió la mejora de tiempos. |
| 12 | Publicación automática en sombra | Hecho, sin publicar | `/admin/sombra` y, opcionalmente, tras la ingesta con `RADARRISAS_SHADOW_PUBLISH=true`. Exige verificación independiente, así que hoy casi nada cumplirá la regla completa; el informe señala aparte las que solo fallan en eso. |

## Pruebas (local)

- Node 24: 739/739. Node 22 (contenedor sin red, el de los workflows): 737 correctas, 2 omitidas, 0 fallos.
- `tsc --noEmit` sin errores, lint sin errores (15 advertencias), `next build --webpack` correcto contra una API simulada.
- SQL: `supabase/v1.0.1/tests.sql` (permisos, historial, concurrencia, lote, sombra, identificadores) y reversión, en Postgres 17 desechable (`scripts/db/harness.sh`).
- Fuentes reales en solo lectura: 81 fichas Comedy Pass → 72 disponibles, 1 agotada, 8 sin confirmar, ningún precio cambiado.
- Vista pública: agotadas revisadas en el navegador con datos simulados.
- `check-production-promotion.mjs`: bloqueado, igual que `main`; la única diferencia son las 6 funciones nuevas, aún no aplicadas.

## No comprobado

- Las páginas del panel (`/admin`, `/admin/eventos`, `/admin/sombra`) no se han usado en un navegador: no hay autenticación local. Requiere staging.
- La migración no se ha aplicado en staging.
- Los workflows no se modificaron ni se ejecutaron.

## Siguiente paso: staging (lo ejecuta el propietario)

1. En el editor SQL de **staging** (`stckxqupsgcaifpwpshv`), pegar y ejecutar `supabase/v1.0.1/202612240001_v101_admin_and_identity.sql`. Es una sola transacción: si falla, no queda nada aplicado. No ejecutar `tests.sql` allí.
2. Levantar la rama contra staging e iniciar sesión como administrador.
3. Probar: editar una función y deshacer el cambio, retirar y restaurar, publicar un lote de 2, abrir el modo sombra.
4. Si algo falla: `supabase/rollback/202612240001_v101_rollback.sql`.

## Antes de producción (requiere autorización)

- La migración está en `supabase/v1.0.1/`, fuera de `supabase/migrations/`, para no alterar las compuertas de v1.0. Al promover hay que incorporarla al inventario y al procedimiento de aplicación, con respaldo previo.
- Aplicar la base **antes** de desplegar el código. Sin ella, la web pública funciona y las páginas nuevas del panel muestran un aviso.
- Activar las dos variables requiere pasarlas en el workflow de Discovery.
