# Cambios previos al lanzamiento (23-12-2026)

Autorizados y aplicados el 23-12-2026 en la rama local `local/recertificacion-p4`, un commit por fila, sin push. Ninguno toca el manifiesto del procedimiento ni el conjunto de migraciones.

| # | Cambio | Qué hace | Límites |
|---|---|---|---|
| 1 | nombre en tarjeta | Muestra el nombre del espectáculo bajo el comediante (máx. 2 líneas). | Las fichas sin título muestran «Stand-up comedy». |
| 2 | busqueda comuna | El buscador de la cartelera también compara la comuna. | No ignora tildes: «nunoa» no encuentra «Ñuñoa» (hoy tampoco con los demás campos). |
| 3 | retirar boton prueba | Quita de `/admin/import` el botón que llama a `ingest_detected_candidate` con un evento fijo. La importación JSON queda igual. | La función sigue en la base; la usa la importación. |
| 4 | texto frecuencia | «Actualización semanal» → «Fuentes revisadas a diario». | Lo publicado depende de tu aprobación. |
| 5 | anio inferido | Guardar una candidata ya no puede borrar la marca «año inferido»; el panel la avisa antes de aprobar. | No protege contra escrituras directas a la API por un administrador; cubrirlo exigiría una migración, que cambia el conjunto certificado. Conservar la marca mantiene la regla actual: un año inferido nunca confirma por sí solo un duplicado, solo advierte. |
| 6 | preview sin produccion | `vercel.json`: solo `main` despliega; ninguna otra rama crea Preview. | Ver abajo. |
| 7 | registro migraciones | Añade `recordedAfterPromotion` a `production-migrations.json` y una prueba. | No cambia `applied` ni la salida del verificador. |

Procedimiento para corregir o retirar un evento publicado: `corregir-o-retirar-evento.md`.

## Separación de Preview y producción

**Pendiente:** las variables de Supabase de producción siguen aplicando a Production y Preview (revisión del propietario del 19-12, en `STATUS.md`).

1. El cambio 6 (hecho) evita crear Preview desde las ramas que lo incluyan. Vercel documenta que, si una rama coincide con varias reglas y alguna es `true`, despliega; por eso `main` sigue desplegando. El efecto real solo se comprueba al subir: verificar en el panel que no apareció ninguna Preview.
2. **En el panel de Vercel (propietario):** limitar `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` a Production. Las ramas antiguas sin el cambio 6 dejarían de compilar en Preview en lugar de compilar contra producción.
3. Las Preview ya desplegadas siguen existiendo (protegidas por autenticación de Vercel).

Para volver a tener Preview, habría que dar a Preview variables de staging y quitar la regla `**`.

Efecto en otros procesos (comprobado en el repositorio el 23-12): ningún workflow de `.github/workflows` usa despliegues ni Preview de Vercel, y el ruleset de `main` no exige comprobaciones de estado. `main` tiene su regla explícita en `true`.

## URL de Healthchecks en el repositorio

- Ubicación: `scripts/tests/workflow-monitoring.test.mjs`, línea 32 (`GOOD_URL`). Ya está en `origin/main`.
- `docs/incidente-2026-12-16-urls-ping-healthchecks.md` la registra como inventada para pruebas (comprobado el 16-12). No se pudo comparar con los secretos reales, que no son legibles.
- El propietario decidió el 16-12 no rotar las URL; no se propone ninguna rotación.
