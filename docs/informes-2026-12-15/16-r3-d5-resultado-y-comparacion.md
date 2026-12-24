# R3 con D5 (staging) — resultado y comparación con R1/R2

Run 49682355140, despachado 2026-12-16 00:20:00Z (21:20 Santiago), commit `28c1320`, parámetros autorizados. Evidencia (0700): `~/RadarRisas-backups/staging/shadow/2026-12-16-r3/`, `d5-activation-before-20261215-205708`, `d5-activation-after-20261215-212818`.

## Resultado [C]
- **Fallo del job de ingesta** (5 min 15 s): 175 planificados, 173 completados, 2 retenidos por la RPC con `identity_review_required` (ambos Comedy Pass). `apply-supabase-sync.mjs` cuenta toda retención como error y sale con 1.
- Los jobs «Modo sombra – verificación independiente por lotes» y «Verificar y evaluar…» se **omitieron**: R3 no aporta verificación; `staging-verifier` nunca esperó aprobación.
- `after`: «D5 sin desviaciones de seguridad». Sin paradas.

## Línea base → después [C]
| | antes | después |
|---|---|---|
| Decisiones / publicadas | 29 / 12 | 29 / 12 |
| Motor / allowlist / B.3 / hold013 | MANUAL\|false\|{} / 0 / O,O / false | igual |
| Aprobadas / pendientes / rechazadas | 37 / 304 / 3 | 37 / 316 / 3 |
| Vínculos activos | 39 (CP 32, T+ 7) | 90 (CP 83, T+ 7) |
| ID de origen en >1 candidata | 0 | 0 |
| Grupos pendientes duplicados | 15 | 15 |
| Huella `events` (43) y decididas (40) | `98c9c5b1…` / `8287e609…` | idénticas |
| RPC admin a `anon` | rechazadas | rechazadas |

## Separación de efectos
- **Efecto D5:** +51 vínculos de identidad, todos Comedy Pass (T+ sin cambios: ya tenía 7 en la base); 0 IDs duplicados; 2 retenciones `identity_review_required` (previstas ≥1; salieron 2).
- **Nuevas detecciones (no D5):** +12 pendientes (CP 7 del 05 al 26-01-2027; Palermo 3; PuntoTicket 1; Ticketplus 1 del 13-01-2027). Los grupos duplicados no crecieron (15).
- **Sesgo del lote:** no medible en R3 (la verificación por lotes no corrió). La comparación de repetición/cobertura R1↔R2 sigue sujeta al sesgo conocido (~88 % de repetidas).
- Ticketplus: sin vínculos nuevos; Ticketéalo y PuntoTicket no tienen ID en el extractor (mejora pendiente).

## Pendiente
Revisar los 2 registros retenidos (claves en `supabase-sync-result.json`), decidir si la retención debe contarse como error de salida en modo sombra con D5 (cambio de código/flujo, requiere autorización) y si se repite R3 para obtener la verificación por lotes. No se repite el despacho tal cual: fallaría igual.
