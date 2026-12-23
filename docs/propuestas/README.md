# Propuestas preparadas el 23-12-2026 (ninguna aplicada)

Cada parche se generó sobre la rama `local/recertificacion-p4` y se probó por separado en una copia temporal. Los cinco primeros aplican juntos sin conflictos. Se aplican con `git apply docs/propuestas/parches/<archivo>`. Ninguno toca el manifiesto del procedimiento ni el conjunto de migraciones.

| # | Parche | Qué hace | Límites |
|---|---|---|---|
| 1 | `01-nombre-en-tarjeta` | Muestra el nombre del espectáculo bajo el comediante (máx. 2 líneas). | Las fichas sin título muestran «Stand-up comedy». |
| 2 | `02-busqueda-comuna` | El buscador de la cartelera también compara la comuna. | No ignora tildes: «nunoa» no encuentra «Ñuñoa» (hoy tampoco con los demás campos). |
| 3 | `03-retirar-boton-prueba` | Quita de `/admin/import` el botón que llama a `ingest_detected_candidate` con un evento fijo. La importación JSON queda igual. | La función sigue en la base; la usa la importación. |
| 4 | `04-texto-frecuencia` | «Actualización semanal» → «Fuentes revisadas a diario». | Lo publicado depende de tu aprobación. |
| 5 | `05-anio-inferido` | Guardar una candidata ya no puede borrar la marca «año inferido»; el panel la avisa antes de aprobar. | No protege contra escrituras directas a la API por un administrador; cubrirlo exigiría una migración, que cambia el conjunto certificado. Conservar la marca mantiene la regla actual: un año inferido nunca confirma por sí solo un duplicado, solo advierte. |
| 6 | `06-preview-sin-produccion` | `vercel.json`: solo `main` despliega; ninguna otra rama crea Preview. | Ver abajo. |
| 7 | `07-registro-migraciones` | Añade `recordedAfterPromotion` a `production-migrations.json` y una prueba. | No cambia `applied` ni la salida del verificador. |

Procedimiento para corregir o retirar un evento publicado: `corregir-o-retirar-evento.md`.

## Separación de Preview y producción

Hoy las variables de Supabase de producción aplican a Production y Preview (revisión del propietario del 19-12, en `STATUS.md`).

1. **Antes del primer push:** aplicar el parche 6 en la rama que se suba. Vercel documenta que, si una rama coincide con varias reglas y alguna es `true`, despliega; por eso `main` sigue desplegando. El efecto real solo se comprueba al subir: verificar en el panel que no apareció ninguna Preview.
2. **En el panel de Vercel (propietario):** limitar `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` a Production. Las ramas antiguas sin el parche dejarían de compilar en Preview en lugar de compilar contra producción.
3. Las Preview ya desplegadas siguen existiendo (protegidas por autenticación de Vercel).

Para volver a tener Preview, habría que dar a Preview variables de staging y quitar la regla `**`.

## URL de Healthchecks en el repositorio

- Ubicación: `scripts/tests/workflow-monitoring.test.mjs`, línea 32 (`GOOD_URL`). Ya está en `origin/main`.
- `docs/incidente-2026-12-16-urls-ping-healthchecks.md` la registra como inventada para pruebas (comprobado el 16-12). No se pudo comparar con los secretos reales, que no son legibles.
- El propietario decidió el 16-12 no rotar las URL; no se propone ninguna rotación.
