# Fase 2 — plan actualizado (v2), par 14 y procedimiento definitivo de despacho (SOLO PLAN; nada despachado)

17-12-2026. Reemplaza los topes y el procedimiento de `fase2-plan-verificador-comedypass-api.md` donde difieran. Motor `MANUAL|false|{}`.

## 1. Par 14 (agrupado) — validado con presupuesto propio de 4 GET [C]
Ficha 301 → 200 (183 KB), API del padre (`include=1220034`, grouped, hijos 1220025/27/30; el padre es `is_purchasable=false` por ser agrupado) y API de las 3 opciones (`include=1220025,1220027,1220030&per_page=3`; PREVENTA, PROMO 2 x $10000, GENERAL: simples, en stock y comprables). **Resultado: `verified` por `store_api`, sin conflictos.** 4 de 4 GET (301 y 200 incluidos), ≥ 3 s no necesario en cada salto del mismo par pero respetado entre pares; sin 429/5xx. Con ello la regla «el agrupado verifica por API, padre y opciones» queda validada: 29 de 30 pares (#15 no reproducible: ficha 404; documentado, sin forzar). Evidencia: `~/RadarRisas-backups/staging/verificador-cp-api-fase0/fase2a/out14/`.

## 2. Hallazgo: 40 y 100 GET NO eran límites efectivos (corregido solo en local)
Revisado el código de `origin/codex/fase2-p0` (`e319d9b`): los topes del lote (25 pares, 10 por fuente, 15 min, 3 s) limitan **pares y tiempo**, no GET. Cada par corre en un proceso hijo; `fetchValidatedSource` permite hasta 2 redirecciones por lectura y el verificador hace varias lecturas por par. Por tanto 40/100 eran estimaciones derivadas (en teoría, por par: ficha ≤ 3 + cartelera ≤ 3 + API ≤ 2).
**Corrección implementada en local, commit nuevo sobre `e319d9b` (sin push):**
- `independent-source-fetch.mjs`: contador de peticiones efectivas; cada salto HTTP (incluida cada redirección) consume 1 **antes** de resolver DNS o conectar; al agotarse se lanza «Presupuesto de peticiones agotado» (resultado cerrado `unavailable`, nunca `verified`). Máximos duros en código: **100 en total y 40 por fuente**; los parámetros del entorno solo pueden bajarlos.
- `verify-independent-batch-staging.mjs` (padre) pasa a cada hijo el consumo acumulado y los topes; el hijo (`verify-independent-source-staging.mjs`) los aplica y devuelve el uso; el resumen del lote incluye `requests: {caps, used, bySource, exhausted}`.
- Pruebas: 481/481 (1 nueva: cada redirección cuenta, tope total, tope por fuente, consumo previo, máximos duros, sin conexión al agotarse), lint, `tsc` 0 y `workflow-separation` 28/28.
- Límite de este control: es consumo contado por el proceso del verificador; no cubre las lecturas de `discover` ni garantiza el comportamiento real de GitHub hasta verlo ejecutar [I]. Con Comedy Pass: máximo duro **40 GET efectivos** y **100 en el lote**, con redirecciones; real observado por par: 3 (simple) y 4 (agrupado).

### 2b. Revisión previa al push: defectos encontrados en `cacb461` y corregidos en `8c11469` y posteriores
La revisión exigida antes del push halló dos fallos del primer diseño (contador en memoria, consumo devuelto por el hijo en su salida): (1) un hijo terminado por tiempo o error **perdía su consumo** (el padre no lo recibía) y el presupuesto se «recuperaba»; (2) las peticiones dentro de un mismo par (ficha, redirección, API) iban seguidas, sin el intervalo aprobado. **Diseño final:** libro de cuentas en disco (`independent-batch/<run>/requests.ledger`, 0600), una línea por petición añadida de forma síncrona **antes** de conectar; padre e hijos lo leen en cada petición; el consumo sobrevive a hijos caídos y a reanudaciones del mismo lote y nunca se recupera; ilegible o corrupto ⇒ no hay petición (cierre seguro); intervalo mínimo entre peticiones a la misma fuente = `sourceIntervalMs` (3 s por defecto) **también dentro de un par y entre hijos**; tiempo máximo por par acotado por el tiempo límite del hijo (60 s). Pruebas: 482/482 (libro compartido, redirecciones, ritmo, agotamiento sin conexiones, tope por fuente, libro corrupto, y que el verificador no produce `verified` con el presupuesto agotado).

### 2c. Concurrencia y fallo de registro (verificado antes del push)
- Ejecución ya secuencial (un hijo a la vez con `spawnSync`, cerrojo de proceso del lote, grupo de concurrencia del workflow) **y** exclusión mutua propia: la sección «leer, comprobar, anotar» se hace bajo un cerrojo exclusivo (`<libro>.lock`, `wx`), sin esperas dentro; la espera de ritmo ocurre fuera y se vuelve a comprobar todo. Cerrojo ocupado ~2 s u huérfano ⇒ no hay petición (no se roba).
- Prueba concurrente en el mismo proceso (12 lecturas, saldo 5 ⇒ exactamente 5 conexiones) y entre procesos (6 procesos × 10 intentos, saldo 30 ⇒ exactamente 30 anotaciones, 0 de más).
- Si el registro falla (libro de solo lectura, ausente, corrupto o cerrojo ocupado) **no se abre ninguna conexión**: el registro precede siempre a la conexión.

## 3. Plan v2 (cambios)
| Punto | v2 |
|---|---|
| Presupuesto verificador | ≤ 25 pares, ≤ 10 por fuente, 15 min, ≥ 3 s entre pares **y ≤ 100 GET efectivos en total, ≤ 40 por fuente (efectivos, con redirecciones)** |
| Comedy Pass | ≤ 10 pares; real 3–4 GET por par; tope duro 40 |
| `source_id_transition` | **autorizado** (D1) solo para este despacho manual |
| Pares 14/15 | 14 validado; 15 no reproducible (404), documentado |
| Detención añadida | `requests.exhausted` ≠ null en el resumen: se informa y se investiga antes de otro ciclo; resultados con «Presupuesto agotado» no cuentan como éxito ni como fallo del verificador |
| Cancelación | autorizada si se incumple una condición de seguridad (D3) |
Restricciones D1 vigentes: ≤ 10 retenciones de identidad; detención ante conflicto, motivo desconocido o superar el límite; sin duplicar candidatas ni modificar registros existentes fuera de lo autorizado; sin autoridad de publicación; motor MANUAL|false|{}.

## 4. Procedimiento definitivo (cada paso con su autorización; nada ejecutado)
**P0 – Autorización previa (usted):** (a) push por avance rápido de `codex/fase2-p0` a ese commit (no activa workflows ni despliegues, como los dos pushes anteriores; se comprobará antes y después); (b) despacho de la Fase 2; (c) ventana horaria con usted disponible (D4); (d) aprobación de `staging-verifier` tras el resumen de `discover`.
**P1 – Antes del despacho (yo, solo lectura):** remoto = commit probado; 0 ejecuciones activas; `r4-controls.sql` con huellas (eventos `98c9c5b1…` ×43, decididas `364833ad…` ×40, motor MANUAL|false|{} rev54, 37/329/3, 15 verificaciones vigentes); respaldo 0700 de la línea base y de los IDs de candidatas; variables y entornos sin cambios.
**P2 – Despacho (usted lo autoriza; yo lo lanzo):** `gh workflow run staging-discover-events.yml --ref codex/fase2-p0 -f write_enabled=true -f shadow_mode=true -f source_id_transition=true -f c2_synthetic_run=false -f trigger=manual` (sin `verify_only_*`, sin `slot`).
**P3 – Vigilancia de `discover` (yo):** `coordinate` y `discover` en verde; leer resumen: candidatas nuevas, retenciones (≤ 10), cobertura, errores. Condiciones de detención: retención desconocida o > 10, conflicto, error de ingesta, destino no previsto, cualquier señal de publicación → cancelo (D3) e informo.
**P4 – Punto de decisión:** presento el resumen. `shadow-verify` queda a la espera de **su** aprobación en `staging-verifier`; sin ella no hay verificación (y nada más se escribe).
**P5 – Verificación:** tras su aprobación, ≤ 25 pares / ≤ 100 GET efectivos / ≤ 40 por fuente / 15 min. Detención: `requests.exhausted`, 2 respuestas 429/503 seguidas, `verified` con conflicto, > 10 pares Comedy Pass.
**P6 – Post-controles (yo, solo lectura):** `r4-controls.sql` y `r4-compare.mjs`: 43 eventos, huellas idénticas, motor igual, 0 decisiones/publicaciones nuevas, 0 identidades duplicadas, solo escrituras esperadas, M1–M7 del plan. STATUS actualizado con **[C]/[I]**.
**P7 – Recuperación:** como en el plan v1 (expiración 24 h; `git revert` en rama nueva; sin borrar evidencia); recuperación por «solo verificación» no disponible.
