# Propuesta C — Verificar las fuentes completas aunque otra falle su cobertura (borrador, NO implementado)

Objetivo: que en futuras ejecuciones el fallo de cobertura de **una** fuente no impida verificar las demás, **sin ocultar el error ni convertir la ejecución en exitosa**. Etiquetas: **[C]** comprobado; **[I]** inferido.

## 1. Estado actual [C]
- Paso final de `discover`, «Señalar cobertura incompleta» (`if: always()`), hace `exit 1` si cualquier fuente del manifiesto está en `error`/`incomplete`/`empty_unverified`. Corre después de «Guardar resultados» (los artefactos se suben).
- `shadow-verify` y `verify-associated` usan `needs: discover` con `if:` sin función de estado (⇒ `success()` implícito): si `discover` falla por **cualquier** causa, se omiten.
- El monitor Healthchecks del staging se notifica dentro de `discover` con `JOB_STATUS=${{ job.status }}`; tras el paso de cobertura fallido, `job.status=failure` ⇒ ping `/fail` (el monitor de staging está pausado y los pings solo se registran).
- Las observaciones de una fuente incompleta **ya** se excluyen aguas arriba (`missingOrIncompleteSources`; Ticketplus en R4: 0 observaciones).

## 2. Principios
1. El resultado global sigue siendo **failure** mientras alguna fuente esté incompleta. Nunca `continue-on-error` en el paso de cobertura.
2. Solo se permite verificar si **todo lo anterior a la cobertura funcionó** (ingesta, observaciones, asociación, subida de artefactos) y la causa del fallo es **exclusivamente** la cobertura.
3. Solo se verifican pares de fuentes en `success`; el lote declara explícitamente que es **parcial** y por qué.
4. Cobertura de verificación se mide sobre las fuentes incluidas; el diario y los informes lo etiquetan «parcial».
5. Cero publicación; los límites del lote no cambian.

## 3. Arquitectura propuesta (cambios mínimos)
**3.1 Salidas del trabajo `discover`** — un paso `id: scope`, `if: always()`, **antes** del paso de cobertura, que escribe solo salidas (no cambia el estado):
- `coverage_state` = `complete` | `partial` | `none` (según el manifiesto: todas `success` / mezcla / ninguna o manifiesto ausente).
- `ingest_ok` = `true` solo si los resultados de los pasos de ingesta real, construcción, registro y asociación de observaciones y «Guardar resultados» son `success` (`steps.<id>.outcome`).
- `verifiable_sources` = lista (JSON) de fuentes con estado `success`.
El paso «Señalar cobertura incompleta» **no se toca** (sigue fallando el trabajo).

**3.2 Condición de `shadow-verify`**:
```
if: always() && github.event_name=='workflow_dispatch' && <condiciones actuales de rama/actor/entradas>
    && (needs.discover.result=='success'
        || (needs.discover.result=='failure' && needs.discover.outputs.ingest_ok=='true'
            && needs.discover.outputs.coverage_state=='partial'))
```
Cualquier otro fallo de `discover` (ingesta, autenticación, extractores caídos en todas las fuentes → `coverage_state=none`) sigue omitiendo la verificación.

**3.3 Alcance por fuente en el lote**: variable `RADARRISAS_VERIFY_SOURCES` (de `verifiable_sources`) y un filtro en `selectBatch` (`source_not_in_scope`), probado. Sin la variable (ejecución con cobertura completa) el comportamiento es idéntico al actual.

**3.4 Resultado global honesto**: nuevo trabajo final `resultado-global` (`needs: [discover, shadow-verify]`, `if: always()`, sin secretos) que **falla** si `discover` no fue `success` o si el lote fue parcial, y escribe en el resumen: «Cobertura incompleta: <fuentes>. Verificación parcial: <n>/<fuentes>». Así la ejecución sigue en rojo aunque `shadow-verify` termine bien, y el resumen de la ejecución lo explica.

**3.5 Healthchecks:** sin cambio de comportamiento: `discover` sigue enviando `/fail` cuando la cobertura es incompleta (porque su `job.status` sigue en `failure`). El trabajo de verificación **no** enviaría un ping de éxito que pudiera enmascarar: si se quiere monitorear la verificación, usar un check separado (otro secreto, opcional y autorizado). Impacto: ninguno en el monitor existente; el monitor de staging permanece pausado.

## 4. Pruebas necesarias
- Unitarias (`node --test`): cálculo de `coverage_state`/`verifiable_sources` con manifiestos sintéticos (todas `success`; una `incomplete`; una `error`; todas `error`; `empty_unverified`; manifiesto ausente); filtro `source_not_in_scope`; lote vacío cuando no hay fuentes válidas.
- Prueba de **no regresión de la política**: con cobertura completa el flujo y el lote son bit a bit equivalentes (mismo conjunto de pares y límites).
- Prueba de **no enmascaramiento**: con una fuente incompleta, el resultado global es `failure`, `resultado-global` falla y el ping de Healthchecks sigue siendo `/fail`.
- `workflow-separation.test.mjs` verde (cada trabajo exige `workflow_dispatch`; el `push` sigue sin ejecutar pasos); `actionlint`; análisis estático de que ningún trabajo nuevo recibe secretos de producción ni de automatización.
- Ensayo local de la expresión `if:` con matrices de resultados (`success`, `failure`, `cancelled`, `skipped`) para evitar el error clásico de `always()` ejecutando sobre artefactos ausentes.

## 5. Riesgos
- Mala interpretación de `always()` (ejecutar tras cancelación): mitigado con `ingest_ok` y exigir `needs.discover.result` explícito, nunca `always()` solo.
- Una fuente «incompleta» podría tener observaciones parciales: por eso se excluye en bloque (decisión conservadora de la versión 1).
- Verificar solo fuentes completas puede dar una falsa sensación de normalidad: contrarrestado por el resultado global rojo y la etiqueta «parcial».
- Más código en el flujo de staging: mantener fuera del flujo de producción (`discover-events.yml` no se toca).

## 6. Reversión
Un único commit revertible (flujo + script + tests). Al revertirlo vuelve el comportamiento actual (job completo omitido ante cobertura incompleta). No hay migraciones ni cambios de datos. Verificaciones ya escritas: anexables, expiran a 24 h.

## 7. Relación con B y orden sugerido
C solo actúa en ejecuciones **futuras**: no puede rescatar la corrida 49937563816, cuyo `discover` ya terminó en `failure` con la definición del flujo del commit 542e148 (ver B §1). Comparten la pieza «alcance por fuente» (§3.3) y el cálculo de fuentes válidas. Opciones: (1) **B1 primero** (cambio mínimo; permite validar R4 sin repetir la ingesta) y C después reutilizando la guardia; (2) **C primero** y una nueva ejecución completa cuando Ticketplus se estabilice (repite la ingesta, que B evita). Recomendación: B1 y C como dos confirmaciones separadas con la guardia compartida. Decisión suya.
