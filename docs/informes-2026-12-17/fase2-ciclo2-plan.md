# Fase 2 — plan del ciclo sombra 2 de Comedy Pass (SOLO PLAN; nada despachado)

17-12-2026. Mismas restricciones y misma versión del verificador que el ciclo 1. Motor `MANUAL|false|{}`. Club San Miguel permanece `unavailable` y fuera de alcance (investigación aparte, propuesta conservada sin implementar).

## 1. Qué debe ser idéntico al ciclo 1
| Elemento | Valor |
|---|---|
| Workflow / rama | `staging-discover-events.yml` · `codex/fase2-p0` |
| Versión del verificador | commit **`7c7c6ca`** (el remoto actual). El «hash de versión» del lote (`verifierVersion`) cubre `verify-independent-*`, `independent-source-*`, `comedypass-store-api`, `club-san-miguel`, `palermo`, `event-normalization`, `evidence-assessment`, `rm-communes.json`, `package-lock.json`: **no empujar nada que toque esos archivos antes del ciclo 2**. Se permiten solo cambios de documentación si se autorizan. |
| Parámetros | `write_enabled=true shadow_mode=true source_id_transition=true c2_synthetic_run=false trigger=manual`, sin `verify_only_*` ni `slot` |
| Límites del lote | ≤ 25 pares, ≤ 10 por fuente, 15 min, ≥ 3 s entre peticiones a la misma fuente (también dentro del par); presupuesto **efectivo** (con redirecciones): **≤ 100 GET y ≤ 40 por fuente**, libro `requests.ledger` con cerrojo |
| Retenciones de identidad | ≤ 10; detención ante conflicto, motivo desconocido o superar el límite |
| Aprobación | `staging-verifier` por el propietario tras el resumen de `discover` |
| Sin autoridad de publicación | `publicationAuthority:false`; 43 eventos; huellas idénticas |

## 2. Fecha y ventana
- **Día distinto** del 17-12: ventana propuesta **18-12 (viernes) 14:00 hora de Santiago**, con el propietario disponible para aprobar. Cualquier fecha posterior es válida; no requiere cambios si el remoto sigue en `7c7c6ca`.
- Efectos de «un día después» a tener en cuenta [I, a confirmar con el resumen del ciclo]: las 31 verificaciones vigentes del ciclo 1 expiran a las 24 h (≈ 17:09–17:12 UTC del 18-12) y las funciones del 17-12 ya habrán pasado; el lote toma las 25 funciones **más próximas** de entre las observaciones de la corrida nueva (la selección por corrida no usa las verificaciones de otras corridas: el estado del lote es por `runId`), de modo que muchas funciones del 18 y 19-12 pueden volver a verificarse (útil como medida de repetibilidad).
- Club San Miguel: sus pares más próximos volverán a entrar en el lote y, mientras la página no se corrija o el verificador se adapte, darán `unavailable` y ocuparán hasta 4–10 plazas (≈ 1 GET cada una si hay tiempo agotado, ≈ 2–3 si la página responde sin marcadores). No se cambia: es una pérdida de capacidad aceptada, no un fallo.

## 3. Controles previos (P1, solo lectura; yo los ejecuto antes de pedir la autorización final de despacho)
1. `git ls-remote`: `codex/fase2-p0` = `7c7c6ca…`, `main` = `1cff3d3…` (si `main` avanza por trabajo del propietario, se registra, no bloquea).
2. 0 ejecuciones `in_progress/queued/waiting`; entornos `production`, `staging`, `staging-verifier` sin cambios.
3. Staging (`r4-controls.sql` o la consulta compacta del 17-12): motor `MANUAL|false|{}` rev54; 43 eventos; huellas `i_fp_events 43|98c9c5b1e4353c5646510912108bf0aa` y `i_fp_decided_candidates 40|364833ad2bf2e50149f4c0d1ccfb9445`; pendientes **338** y observaciones **1583** (nueva línea base), verificaciones **180** (155 `verified`), 0 identidades duplicadas, 90 vínculos D5 activos.
4. Respaldo 0700 de la nueva línea base y de la lista de IDs pendientes (carpeta `~/RadarRisas-backups/staging/fase2-ciclo2/`).
5. Que el repositorio local de trabajo no tenga cambios sin resguardar (`local/integracion-c` en `72323f1`, 7 commits de documentación **sin empujar**: no hace falta empujarlos para el ciclo).

## 4. Ejecución y vigilancia (igual que el ciclo 1)
P2 despacho con el comando exacto del ciclo 1 (autorización explícita del propietario en ese momento) → P3 vigilancia de `discover` (errores, retenciones ≤ 10, candidatas/observaciones nuevas) → P4 resumen y petición de aprobación de `staging-verifier` → P5 verificación → P6 post-controles (artefacto `risas-rm-shadow-verifier-25-N`: `summary.json` y `requests.ledger`; consultas de staging; huellas) → informe y `STATUS.md`.
**Detención inmediata (autorizada, D3):** destino fuera de lista; `requests.exhausted` ≠ `null`; 2 respuestas 429/503 seguidas; `verified` con conflicto; > 10 pares de Comedy Pass; retención desconocida o > 10; error de `discover`; cualquier señal de publicación; remoto o motor distintos de lo esperado. Cancelar con `gh run cancel <id>`.

## 5. Métricas de éxito del ciclo 2 (y comparación con el ciclo 1)
| Métrica | Ciclo 1 | Criterio ciclo 2 |
|---|---|---|
| Comedy Pass `verified` / pares CP | 5/10 | ≥ 5 de 10 (si hay menos de 10 CP en el lote, ≥ 50 %) |
| `mismatch` o `verified` con contradicción | 0 | 0 |
| GET efectivos totales / por fuente | 50 / 33 (CP) | ≤ 100 / ≤ 40, `exhausted = null` |
| Intervalo mínimo por fuente | 3000 ms | ≥ 3000 ms, 0 infracciones |
| Motivos de `unavailable` de CP | 3 ambiguo, 1 geografía, 1 no a la venta | solo motivos cerrados esperados; revisar cualquier motivo nuevo |
| Repetibilidad | — | funciones verificadas en el ciclo 1 y presentes en el 2: mismo resultado en ≥ 90 %; las diferencias se explican |
| Publicaciones, 43 eventos, huellas, motor | sin cambios | sin cambios |
| Revisión humana (los 5 `verified` del ciclo 1) | preparada | resultado registrado antes de decidir sobre promoción |

## 6. Recuperación
Igual que el plan v2: expiración a las 24 h; `git revert` en rama nueva si se debiera retirar el cambio de verificador (sin reescribir historia); candidatas pendientes nuevas quedan para revisión; no se borra evidencia; recuperación B no reutilizable.

## 7. Decisiones/autorizaciones que se pedirán en su momento (ninguna se asume)
(a) ventana del ciclo 2; (b) despacho; (c) aprobación de `staging-verifier`; (d) descarga del artefacto para el análisis; (e) cualquier push (incluido el de la documentación acumulada).
