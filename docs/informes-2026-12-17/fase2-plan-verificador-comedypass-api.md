# Plan de la Fase 2 del verificador Comedy Pass/API en modo sombra (staging) — SOLO PLAN, nada ejecutado

17-12-2026. Código en `origin/codex/fase2-p0` = `e319d9b` (idéntico al árbol integrado y probado). Sin despachos, sin consultas externas del verificador, sin aprobaciones solicitadas. Motor `MANUAL|false|{}`; sin cambios en producción, `main`, CATEG-01, F1 ni D5.

## 1. ¿Se cumplen los criterios de aceptación de la Fase 1? [C]
Criterios del procedimiento L (§Fase 1) y de la Fase 0 que la precede:
| Criterio | Resultado |
|---|---|
| `check-production-promotion.mjs` sin cambios (BLOQUEADA, solo lectura) | cumple (sigue BLOQUEADA; no es una promoción) |
| `npm test` (L esperaba 451) | **480/480** sobre el árbol exacto del remoto (la cifra sube por catálogo, compensatorio y pendientes integrados) |
| lint, `tsc`, build (variables ficticias), `workflow-separation` | cumplen (0 advertencias; `tsc` 0; 28/28). Nota: `tsc` falló una vez por archivos duplicados «x 2.ts» generados en `.next` (ignorado, no es código); se borraron y pasó |
| Sin cambios de workflows ⇒ sin `actionlint` | cumple: `.github/`, `supabase/` y `vercel.json` sin diferencias respecto a `c30bfe4` |
| Avance rápido, sin force; checkout principal intacto | cumple (`c30bfe4..6eb62aa..e319d9b`; 23 entradas y respaldos intactos) |
| Efecto del push: solo el registro del workflow | mejor que lo esperado: **0 ejecuciones**, 0 despliegues de Vercel; `main` en `1cff3d3` |
| Árbol remoto = árbol probado | cumple (`git diff origin/codex/fase2-p0 HEAD` vacío) |
| El verificador nuevo entra en el hash de versión del lote | cumple (`comedypass-store-api.mjs` figura en `verify-independent-batch-staging.mjs`) |
| Pendiente opcional: `ff-only` del checkout principal | no hecho, no exigido (alteraría los 23 pendientes) |
**Fase 0 (criterios de paso):** cumplidos para los **24 de 30 pares ejecutados** (0 `verified` nuevos con contradicción; todo `verified` anterior sigue `verified`; guardia histórica y `canonical` operan con HTML real —casos forzados correctos—; ≤ 3 lecturas lógicas por par: ficha + ≤ 2 de API; sin destinos fuera de lista). **No cumplida la cobertura de 6 pares** (presupuesto de 90 GET agotado): ver §7. Por tanto: la Fase 1 está cumplida; la Fase 0 está cumplida con una salvedad que este plan cierra antes del despacho.

## 2. Procesos incompatibles [C, solo lectura, 17-12 ~14:00Z]
- GitHub: 0 ejecuciones en curso, en cola o en espera. Última de staging: `49955410008` (recuperación B, `success`, 01:59Z). Ningún cron de staging.
- Staging: motor `MANUAL|false|{}` rev54; lista permitida B.3 = 0; 43 eventos; 37/329/3; huellas de eventos (`98c9c5b1…`) y de decididas (`364833ad…`) **idénticas** a la línea base posterior a B; última verificación creada 02:03Z (B), **15 vigentes**, ninguna posterior; 0 identidades duplicadas; 90 vínculos D5 activos, 0 revocados.
- Entornos: `staging-verifier` exige revisor `SebaFloresFuentes`; el descubrimiento usa `staging`; grupo de concurrencia `risas-rm-discovery-staging` (no hay otra corrida). Programador externo (Cloudflare) deshabilitado. Los cron de producción corren desde `main` y no comparten entorno ni secretos con staging.
- Atención: el mecanismo B (`verify_only_*`) sigue en el workflow pero atado a la corrida `49937563816`: **debe quedar vacío**; no sirve para una corrida nueva.

## 3. Ejecución exacta
- Workflow `.github/workflows/staging-discover-events.yml`; rama `codex/fase2-p0` (commit `e319d9b` o posterior solo documental); despacho manual del propietario (`github.actor_id == 49701603` y `triggering_actor == actor`).
- Parámetros: `write_enabled=true`, `shadow_mode=true`, `source_id_transition=true`, `c2_synthetic_run=false`, `trigger=manual`, `slot=""`, `verify_only_run_id=""`, `verify_only_confirmation=""`. **Desviación respecto a L:** L omitía `source_id_transition`; las corridas R3b y R4 lo usaron y, sin él, cualquier retención de identidad detiene la ingesta como error. Se recomienda mantenerlo (decisión D1).
- Jobs: `coordinate` (sin secretos) → `discover` (entorno `staging`, 30 min; ingesta de candidatas pendientes y observaciones con la identidad de automatización) → `shadow-verify` (entorno `staging-verifier`, **requiere su aprobación**, 40 min; identidad verificadora `d0c13514…`). Ejecutor: `ubuntu-latest`, Node 22, `npm ci --ignore-scripts`. Proyecto verificado por código: `stckxqupsgcaifpwpshv`.
- Punto de control natural: tras `discover` yo leo el resumen (candidatas nuevas, retenciones, cobertura) y solo entonces usted decide si aprueba `staging-verifier`; sin aprobación no se verifica nada.

## 4. Sin autoridad de publicación [C por lectura de código; se comprueba con huellas]
`shadow-verify` no llama a ningún RPC de publicación ni a la identidad de automatización; las verificaciones nacen con `publicationAuthority:false`, caducan a las 24 h y se atan al hash de la observación; el motor está en MANUAL, apagado y sin fuentes autorizadas, y los disparadores B.3 siguen habilitados. Prueba posterior: 43 eventos, huellas `i_fp_events` e `i_fp_decided_candidates` idénticas, motor igual, 0 decisiones nuevas. La elegibilidad sigue siendo informativa (depende de `active_upcoming_listing`, que no se modifica).

## 5. Presupuesto de peticiones del ciclo (nuevo; no hereda el de la Fase 0)
| Concepto | Tope |
|---|---|
| Pares por lote | ≤ 25 en total, ≤ 10 por fuente, ≤ 15 min, 3 s entre peticiones a la misma fuente (valores por defecto de `independent-batch.mjs`; no se sobrescriben) |
| Comedy Pass | ≤ 10 pares × ≤ 3 lecturas (1 ficha + ≤ 2 de API) = **≤ 30 GET**; ≤ 512 KB por respuesta de API; 0 redirecciones; solo la ruta de la API permitida |
| Peor caso del verificador (todas las fuentes) | ≤ 25 pares × ≤ 3 = **≤ 75 GET** |
| Descubrimiento | las lecturas habituales del propio descubrimiento (mismas fuentes que R1–R4); no forman parte del presupuesto del verificador |
| Reintentos | ninguno adicional al diseño; una API que falla = `unavailable`, nunca `verified` |

## 6. Resultados esperados, métricas y detención
**Esperado** (simulación K sobre 146 fichas, Fase 0 real sobre 24 pares): de los ≤ 10 pares de Comedy Pass, la mayoría con ID, recinto RM y «HRS» verifica por `store_api` (R4: 1 de 10; objetivo ≥ 5 de 10 en el lote equivalente); disponibilidad confirmada = 0 (no hay año explícito); elegibilidad informativa sin cambio por esta causa.
**Métricas de éxito:** M1 `verified` de Comedy Pass vs motivos y método (`store_api`/`city_listing`); M2 **0** `verified` con contradicción de identidad, título, fecha/hora o recinto; M3 fallos de API (429/503/tiempo) ≤ 10 % de las lecturas de API y todos terminan en `unavailable`; M4 peticiones, bytes y ms por par dentro de §5; M5 0 destinos fuera de lista; M6 0 publicaciones, 43 eventos, huellas y motor idénticos, solo escrituras esperadas (candidatas pendientes nuevas, observaciones, verificaciones); M7 cada una de las 6 categorías de §7 cubierta (en el lote o en la Fase 2a).
**Detención:** antes de despachar: cualquier ejecución activa, remoto ≠ `e319d9b`, motor distinto, huellas distintas o aprobación pendiente anterior. Durante: > 10 pares de Comedy Pass o > 25 en total, petición a destino no permitido, `verified` con conflicto, 2 respuestas 429/503 seguidas de la API de un mismo lote, o error de `discover`. Después: cualquier `DETENER` en los controles `r4-controls.sql`/`r4-compare.mjs`. Cancelar una corrida en curso (`gh run cancel`) requiere su autorización previa (decisión D3).
**Riesgo conocido:** si `discover` termina con cobertura incompleta (como Ticketplus en R4), `shadow-verify` no corre y el ciclo no produce verificaciones; el mecanismo de recuperación B no es reutilizable. Ese resultado cuenta como «sin validar», no como fallo del verificador.

## 7. Los seis pares sin validar de la Fase 0 [C]
| # | Categoría | Qué debe demostrar |
|---|---|---|
| 14 | `api_grouped` (interrumpido: API no respondió) | agrupado verifica por API, o falla de forma cerrada |
| 15 | `agotado_simple` (API sin respuesta) | `unavailable:product_not_on_sale` real |
| 18 | `fuera_rm_simple` | API abierta **no** vence la geografía (`geography_unconfirmed`) |
| 20 | `fuera_rm_grouped` | ídem para agrupados |
| 23 | `ambiguo_simple` | título sin «HRS» sigue `partial_date_or_time_ambiguous` |
| 26 | `sin_id` | sin ID de origen no se usa la API (`source_identifier_not_confirmed`) |
**Propuesta (Fase 2a, recomendada, requiere autorización aparte):** repetir solo esos 6 pares con el arnés local ya existente (`~/RadarRisas-backups/staging/verificador-cp-api-fase0/`, directorio 0700, fuera del repositorio), **presupuesto propio y nuevo: ≤ 20 GET públicos** (≤ 3 por par, 3 s entre peticiones, ≤ 512 KB, 0 redirecciones, solo `comedypass.online`), sin credenciales ni contacto con staging; se detiene con 2 respuestas 429/503 seguidas o cualquier destino no permitido. Así la primera lectura real de esas categorías no ocurre dentro del despacho. En 14 y 15 se distingue si la falla fue del presupuesto o de la API.

## 8. Evidencia necesaria para decidir la promoción a producción
1. Validación completa con HTML real de las 30 categorías (no solo 24), incluidas guardia histórica y `canonical`.
2. Al menos **3 ciclos sombra en días distintos** sin `DETENER`, con M2 = 0 y tasa de fallos de API estable; tabla de motivos y métodos por ciclo.
3. Revisión humana por muestreo de cada `verified` de Comedy Pass (ficha y función reales), con tasa de falsos positivos = 0 y registro de tiempos del revisor.
4. Costos y límites: bytes, tiempo y minutos de Actions por ciclo dentro del USD 0; cumplimiento de los términos y límites del proveedor sobre su API pública (por verificar [I]).
5. Efecto en la carga editorial: candidatas pendientes con evidencia y verificación vigente vs revisión manual (criterio ≤ 30 min/día).
6. Reversión probada en staging (`git revert -m 1 7f59ca9` en rama nueva + expiración de verificaciones a 24 h; no se borra evidencia).
7. Decisiones aparte: cobertura incompleta (C), extractor/`active_upcoming_listing`, y el estado de la promoción de E: `check-production-promotion.mjs` sigue BLOQUEADA (74 objetos sin equivalente productivo).

## 9. Recuperación
- Sin verificaciones nuevas: no se hace nada (expiran); nuevo despacho otro día.
- Verificación incorrecta: se detiene, se conservan las filas (inmutables), se revierte el código con `git revert -m 1 7f59ca9` en una rama nueva y fast-forward autorizado; sin reescribir historia.
- Datos de ingesta: candidatas pendientes nuevas quedan para revisión (como en R1–R4); no se borra historial comercial; se identifican con la lista de IDs previa al despacho (respaldo 0700 de huellas y conteos).

## Decisiones solicitadas
D1 `source_id_transition=true` (recomendado). D2 realizar la Fase 2a antes del despacho (recomendado). D3 autorización previa para cancelar la corrida si se cumple una condición de detención. D4 ventana de despacho en horario diurno de Santiago, con usted disponible para aprobar `staging-verifier`.
