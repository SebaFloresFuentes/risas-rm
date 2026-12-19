# Fase 2 — ciclo sombra 1 (run 50108023326, commit 7c7c6ca): resultados y consumo de peticiones

17-12-2026. Artefacto `risas-rm-shadow-verifier-25-1` descargado y analizado en solo lectura (copia 0700 en `~/RadarRisas-backups/staging/fase2-ciclo1/artefacto-verifier/`). Motor `MANUAL|false|{}`.

## Consumo de peticiones [C] (libro `requests.ledger` + `summary.json`, que coinciden)
| Concepto | Resultado | Límite | ¿Cumple? |
|---|---|---|---|
| GET efectivos totales | **50** | ≤ 100 | sí (50 %) |
| Comedy Pass | 33 | ≤ 40 | sí |
| Palermo Teatro Bar | 8 | ≤ 40 | sí |
| Club San Miguel | 4 | ≤ 40 | sí |
| Ticketealo | 4 | ≤ 40 | sí |
| Ticketplus | 1 | ≤ 40 | sí |
| `requests.exhausted` | `null` | — | sí (nunca se agotó) |
| Intervalo mínimo entre peticiones de la misma fuente | Comedy Pass 3000 ms (exacto), Ticketealo 3003, Palermo 4045, Club San Miguel 28636; **0 pares < 3000 ms** | ≥ 3000 ms | sí |
| Pares / por fuente / tiempo | 25 / máx. 10 (Comedy Pass) / 2 min 54 s de peticiones (17:09:07–17:12:01 UTC; job 3 min 43 s) | 25 / 10 / 15 min | sí |
**Redirecciones:** el contador cuenta cada salto HTTP por diseño y por prueba unitaria; el libro no guarda la URL, por lo que el desglose redirección/lectura no puede reconstruirse a partir del artefacto. Es coherente con lo observado: Comedy Pass 33 GET para 10 pares (≈ ficha 301 + 200, API y cartelera) frente a las 3–4 por par medidas en la Fase 2a. [C] contabilización por código y pruebas; [I] desglose por salto no comprobable.

## Resultados del lote [C]
25 pares completados (0 sin completar): 16 `verified`, 9 `unavailable`, 0 `mismatch`; `publicationAuthority:false` en el resumen y en cada evidencia; `readyForEligibility` 16 (informativo).
- Comedy Pass: 5 verified (todos `active_upcoming_store_api`, host `comedypass.online`) y 5 unavailable (`partial_date_or_time_ambiguous` ×3, `geography_unconfirmed` ×1, `product_not_on_sale` ×1): comportamiento esperado de las reglas validadas en Fase 0/2a.
- Palermo Teatro Bar 8/8, Ticketealo 2/2, Ticketplus 1/1 verified.
- **Club San Miguel 4/4 `unavailable: source_unavailable_or_invalid`** (host `elclubsanmiguel.com`). Cierre seguro (no es contradicción ni `verified`), pero es un resultado a investigar aparte: causa no determinada [I]; no pertenece al verificador Comedy Pass/API.

## Criterios de aceptación del ciclo 1
| Criterio | Estado |
|---|---|
| Despacho solo tras controles previos y con remoto = commit probado | cumple |
| `discover` sin errores/violaciones; retenciones ≤ 10 | cumple (0/0; 2) |
| Aprobación manual de `staging-verifier` | cumple |
| ≤ 25 pares, ≤ 10 por fuente, 15 min, ≥ 3 s | cumple |
| ≤ 100 GET totales y ≤ 40 por fuente, `exhausted = null` | cumple (50 / 33) |
| 0 `verified` con contradicción; 0 `mismatch` | cumple |
| Comedy Pass: ≥ 5 verified de 10 (R4: 1) | cumple (5) |
| Sin destinos fuera de lista | cumple (solo hosts de fuente por evidencia) |
| 0 publicaciones; motor igual; 43 eventos; huellas idénticas; 0 duplicados | cumple |
| Escrituras solo las esperadas (9 candidatas pendientes, 248 observaciones, 25 verificaciones) | cumple |
**Conclusión:** el ciclo 1 cumple todos los criterios de aceptación definidos. Reservas: el desglose de redirecciones no es verificable en el artefacto; 4 fallos de Club San Miguel por investigar; un solo ciclo no basta para producción (se exigen ≥ 3 ciclos en días distintos, muestreo humano, costos/términos, reversión y decisiones aparte).
