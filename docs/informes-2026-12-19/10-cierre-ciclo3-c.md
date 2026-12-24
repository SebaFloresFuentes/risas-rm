# Cierre del ciclo 3 de C — run 50514393248 sobre ec7762a (2026-12-19)

**Clasificación (decisión del propietario):** VALIDADO para operación normal con cobertura completa (criterio A). Staging, modo sombra, motor MANUAL|false|{} (rev54) sin cambios.

## Salvedades
- La aceptación **B** (aislamiento de cobertura parcial en una ejecución real) **sigue pendiente**.
- La discrepancia de Iván Arenas (26-12 20:00, Comedy Pass, `description_time_conflict`) es legítima y se conserva sin resolver automáticamente.
- Las 2 retenciones preventivas de identidad (Comedy Pass 1198088 y 1202948, 15-01-2027 20:00 y 22:00, `ambiguous_legacy_candidates`) son esperadas.
- Los 2 resultados `unavailable` (Comedy Pass 19-12 18:00 «producto no a la venta»; Club San Miguel 19-12 22:30 `source_unavailable_or_invalid`) **no autorizan publicación**.
- **No se contabiliza como día limpio de certificación v1.1:** hubo 2 retenciones, 1 discrepancia, 2 no disponibles y cobertura de verificación parcial; se evalúa contra los criterios originales de `docs/modo-sombra-7-dias.md` solo si el propietario lo decide expresamente.
- Cobertura de verificación del lote: **25/157 = 15,9 %**; tasa de `verified`: **22/25 = 88 %**.

## Resultados [C]
- discover: success (17:01:42–17:05:28 UTC); cobertura `complete`, `ingest_ok=true`, 0 fuentes excluidas; digest de alcance `b515fdb2c0fe0cced88cfeee3eb7e8bcb4f99fb59521bc90be4dcfd73783226d`.
- Ingesta: 164 planificados, 162 persistidos, 2 retenidos, 0 errores, 0 violaciones. 225 observaciones registradas y asociadas (0 errores).
- shadow-verify (aprobado por el propietario): 17:10:15–17:12:28 UTC; 25 completadas (22 verified, 1 mismatch, 2 unavailable); omitidas: 124 por límite de lote, 6 por límite de fuente, 2 por función ya iniciada. Resultado global: success.
- Protegidos sin cambios: 43 eventos (huella `98c9c5b1…`), 40 decididas (`364833ad…`), 342 pendientes, 29 decisiones, 90 vínculos, config rev54 (54 filas de historial), 0 duplicados; +225 observaciones y +25 verificaciones (lo previsto).

## Conciliación 250 → 225 (sin consultas nuevas; artefacto `discovery-28`)
| Fuente | Hallados | En feed unificado | Diferencia | Motivo |
|---|---|---|---|---|
| Ticketplus | 6 | 6 | 0 | — |
| PuntoTicket | 9 | 9 | 0 | — |
| Comedy Pass | 126 | 126 | 0 | — |
| Club San Miguel | 27 | 24 | −3 | categoría «Fiesta» (filtro `stand up` de `build-review-feed.mjs`) |
| Ticketealo | 34 | 19 | −15 | sin evidencia de comedia (`comedyEvidence` 19, 15 no) |
| Palermo Teatro Bar | 48 | 41 | −7 | otras categorías (`comedy` 41, `otherCategories` 7) |
| **Total** | **250** | **225** | **−25** | sin fusión entre fuentes |
Del feed: 155 a revisión, 41 necesitan verificación, 27 excluidos, 2 pasados.

## Hashes (no confundir)
- **Proceso hijo** (guardado en BD como `verifier_version`, 25/25 filas): `sha256-e094366b8fab328c53d739b508f5890ca7200573226342bd9bff84a5a053594c` (sin cambios respecto de ciclos previos).
- **Lote** (en `summary.json` y en las 25 evidencias): `sha256-46e955b6123ccd26dd39cfa9400269be5322d214e96e55d85910557fb1910a94` (con C; era `d8d24a5f…` en 7c7c6ca).

## Vencimiento efectivo de las 25 verificaciones
Creadas entre 2026-12-19 17:10:26.98Z y 17:12:28.81Z; vencen entre **2026-12-20 17:10:26.845Z y 17:12:28.778Z** (TTL 23:59:59,86–23:59:59,98 por fila). Tras ese instante dejan de ser frescas.

## Límites por fuente e intervalo (registro `requests.ledger`, precisión de milisegundos)
51 peticiones en total (máx. 100). Por fuente: Comedy Pass 32, Ticketealo 6, Palermo 9, Ticketplus 2, Club San Miguel 2 (máx. 40). Intervalo mínimo observado por fuente: Comedy Pass 3000 ms, Club San Miguel y Ticketealo 3003 ms, Palermo 3761 ms, Ticketplus 39601 ms (mínimo exigido 3000 ms). Duración 2 min 13 s (máx. 15 min).

## Healthchecks vs. resultado global
El `success` de Healthchecks es el aviso del **job discover** (17:05, estado del job), no el resultado del workflow. El resultado global (cobertura + verificación) se calcula después y también terminó en success; el diseño no envía ping de éxito desde verificación ni desde el resultado global (prueba 228).

## Conservación local protegida
`~/RadarRisas-backups/staging/fase2-ciclo3/artefactos/` (0700; 48 archivos 0600 (17 + 29 + 2 registros; listados en SHA256SUMS)): `discovery-28/` (17), `shadow-verifier-28-1/` (29), logs de ambos jobs, `SHA256SUMS` (48 líneas) y `DIGESTS-ZIP-GITHUB.txt` (zip discovery `ce1b3f2c…1345789`, zip verifier `3b80b1fd…bb143f23`). Retención en GitHub: 14 días.
