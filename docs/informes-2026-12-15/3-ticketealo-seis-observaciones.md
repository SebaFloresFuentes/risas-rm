# Informe 3 — Ticketéalo: 6 observaciones con ID sin asociación

Datos: artefactos locales de R2 (`~/RadarRisas-backups/staging/shadow/2026-12-15-r2/`), solo lectura.

## Diagnóstico [C]
Las 6 son funciones fuera de la RM: Coronel (2), Pichilemu, Antofagasta, Puerto Montt y Osorno (dic 2026–ene 2027). En el feed unificado figuran como `region_not_confirmed` o `outside_rm` (estado `needs_verification` / `excluded`) y **no existen en `normalized-candidates.json` ni en el plan de sincronización**: no hay candidata. `radarrisas_resolve_source_observation_v1` devuelve `unmatched` cuando no hay candidata pendiente con el mismo proveedor, ID, fecha y hora (migración 202612010009).

## Conclusión
No es un defecto: es el comportamiento esperado de la regla geográfica. Ningún ID es erróneo. No requiere cambios; conviene excluirlas del indicador "observaciones sin asociar" para no leerlo como fallo.

## Riesgo menor
El indicador mezcla "no RM" con fallos reales de asociación. Decisión pendiente: ¿registrarlas aparte en el informe de modo sombra (cambio de reporte, solo local)?
