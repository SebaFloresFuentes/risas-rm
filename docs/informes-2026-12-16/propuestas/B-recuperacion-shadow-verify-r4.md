# Propuesta B — Ejecutar solo `shadow-verify` sobre la corrida 49937563816 (borrador, NO implementado)

Estado: R4 **no validada**. Nada de esto está implementado ni autorizado; no se modifica código ni datos. Etiquetas: **[C]** comprobado hoy (lectura/artefactos/simulación local); **[I]** inferido o por verificar.

## 1. Por qué hace falta un cambio (no hay atajo sin código) [C]
- `shadow-verify` declara `needs: discover`. Con `discover` en `failure`, GitHub lo **omite**.
- «Re-run failed jobs» o `gh run rerun --job` reutilizan la **definición del flujo del commit original (542e148)** y el resultado previo de `discover` (failure): `shadow-verify` seguiría omitido, y repetir `discover` repetiría la ingesta (prohibido).
- Un despacho normal vuelve a ejecutar `coordinate` + `discover` (ingesta completa) y además cambia `run_number`, de modo que el artefacto `risas-rm-discovery-<run_number>` ya no sería el de la corrida 22.
- Conclusión: se necesita una **entrada nueva y explícita** de solo verificación, en una confirmación separada y autorizada.

## 2. Diseño mínimo (opción recomendada B1: entrada `verify_only_run_id` en el mismo flujo)
Se prefiere el flujo ya registrado (`staging-discover-events.yml`) a un flujo nuevo: un archivo nuevo exigiría una nueva excepción de «registro por push» y más superficie. Cambios:
1. Nueva entrada `verify_only_run_id` (cadena numérica; vacía por defecto) y `verify_only_confirm` (texto literal `VERIFICAR-SIN-INGESTA-49937563816`, para que el despacho sea inequívoco).
2. Condición de los trabajos:
   - `coordinate` y `discover`: **no se ejecutan** si `verify_only_run_id != ''`.
   - Nuevo trabajo `verify-guard` (sin entorno ni secretos salvo `GITHUB_TOKEN` con `actions: read`): valida la corrida de origen y expone `source_run_number`, `observations_run_id`, `allowed_sources`.
   - `shadow-verify`: `needs: verify-guard`, mismas condiciones de actor/rama/entorno que hoy más `verify_only_run_id != ''`; descarga el artefacto de la **corrida de origen** (`actions/download-artifact` con `run-id` y `github-token`), no el de la corrida actual.
3. Script nuevo de guardia `scripts/lib/verify-source-run-guard.mjs` (puro, probado).

## 3. Garantías solicitadas
**Identificación inequívoca de la corrida y de sus artefactos** (el guardia falla cerrado si cualquiera no coincide):
- Entradas esperadas fijadas en el despacho: run id **49937563816**, `run_number` **22**, commit **542e148771e921b9268a5aecbb5c4804d8831d88**, rama `codex/fase2-p0`, evento `workflow_dispatch`, actor id **49701603**, `runId` de evidencia **7a439825-461e-4428-b36e-17556c837778**, artefacto `risas-rm-discovery-22` (retención hasta ~30-12-2026, **[C]** run creado 17-12 00:03Z).
- Se consulta la API de Actions: el flujo es el mismo archivo, `head_sha` coincide, la conclusión es `failure` **solo por** el paso «Señalar cobertura incompleta» (los pasos de ingesta y observaciones figuran `success`), el artefacto no ha expirado y su resumen SHA-256 coincide con el valor registrado al descargarlo (se pasa como entrada `expected_artifact_sha256`; hoy se calcula y se registra en el informe, **[I]** si la API ofrece `digest` se compara además).
- Dentro del artefacto: `event-evidence-observations.json`, `persisted-evidence-current.json` y `evidence-association-current.json` deben llevar el mismo `runId` (`buildPairs` ya lo exige), `persisted.complete=true`, `association.complete=true`, `dryRun=false`, `errors=0`; los conteos deben coincidir (239 = 239 = 239 **[C]**).
- Contraste con la base (solo lectura, vía RPC del verificador existente, sin nuevas RPC): las observaciones de `runId` existen en la tabla (239 **[C]** en staging) antes de reclamar nada.

**Exclusión de la fuente incompleta**
- El guardia lee `discovery-source-manifest.json` y construye `allowed_sources` = fuentes con estado `success`. Fallo si el manifiesto falta o está vacío.
- **[C]** Ticketplus (`incomplete`) ya está fuera por construcción: `missingOrIncompleteSources=["Ticketplus"]` y la corrida no persistió observaciones de Ticketplus (R3b tenía 8). El filtro `allowed_sources` lo convierte en una defensa explícita y comprobable: cualquier par de una fuente fuera de `allowed_sources` se omite con el motivo `source_not_in_scope`, y el guardia exige `missingOrIncompleteSources ⊆ fuentes no completas`.

**Conservación de los límites de verificación** (sin variables de entorno de anulación en este modo)
- Valores del código actual **[C]**: `maxItems=25`, `maxPerSource=10`, `budget=15 min`, intervalo por fuente 3 s; topes duros `LIMITS` (50 / 20 / 30 min / ≥1 s). Siguen siendo los mismos; el trabajo conserva `timeout-minutes: 40`, el entorno `staging-verifier` con **aprobación manual**, el principal verificador separado, redirecciones prohibidas, tamaños y tiempos acotados, y `RADARRISAS_VERIFIER_ATTEST_TICKET_LINK/YEAR=false`.
- Omisiones naturales de `selectBatch`: función ya iniciada o pasada, fecha/hora desconocida, vigencia de 24 h, reintento de fuente no disponible a 6 h.
- **Simulación local con el código remoto actual y los artefactos de R4 (sin red, sin escrituras) [C]:** 160 pares; se seleccionarían **25** (Comedy Pass 10, Palermo 9, Club San Miguel 4, Ticketealo 2); omitidos: 3 por función pasada, 9 por límite por fuente y 123 por límite de lote. Es decir, un lote cubre ~16 % de los pares; esto es consecuencia de los límites y **no se propone cambiarlos**. Cubrir más exigiría lotes sucesivos, cada uno con su aprobación.

**Ausencia de nueva ingesta**
- No se ejecutan `coordinate` ni `discover`; el trabajo no recibe los secretos del principal de automatización (`STAGING_SUPABASE_AUTOMATION_*`) ni invoca RPC de ingesta; descarga artefactos, no extractores ni red hacia las fuentes salvo la verificación acotada por dominio.

**Ausencia de publicaciones automáticas**
- El lote no llama RPC de publicación; el motor permanece `MANUAL|false|{}` (se comprueba antes y después); el script de lote seguiría sin permiso para ello (role `radarrisas_verifier`).

**Conservación de decisiones, identidades y controles de seguridad**
- Escrituras permitidas: solo filas de verificación/evidencia del verificador (anexables, vigentes 24 h). No toca decisiones, candidatas, vínculos ni la configuración del motor.
- Controles posteriores obligatorios (los de hoy, sin cambios): `r4-controls.sql`+`r4-compare.mjs`, `d5-activation-check.sh after`, `shadow-day.sh` con el `summary` del lote. Criterios de detención idénticos; se añade: cualquier fila nueva fuera de verificaciones/evidencias detiene.

**Aprobación expresa antes de ejecutar**
- (1) Autorización textual del propietario para: «despachar solo verificación sobre la corrida 49937563816, commit del flujo X»; (2) aprobación del entorno `staging-verifier` en GitHub; (3) confirmación previa de condiciones (motor, B.3, sin ejecuciones concurrentes, respaldo del día).

## 4. Qué hay que cambiar (estimación) y qué requiere decisión
- `staging-discover-events.yml`: 2 entradas, un trabajo nuevo, condiciones en 3 trabajos, descarga entre ejecuciones (~60 líneas).
- `scripts/lib/verify-source-run-guard.mjs` + tests (~120 líneas) y una pequeña extensión de `selectBatch` (`allowedSources`) con tests.
- `scripts/tests/workflow-separation.test.mjs` debe seguir verde (el push `codex/fase2-p0` solo registra y no ejecuta pasos; la excepción documentada no se extiende).
- **Bloqueo previo:** requiere commit y push a `codex/fase2-p0`, cuya divergencia local/remota está sin resolver y es decisión suya; el flujo ejecutado en GitHub es el del remoto.
- Producción: ningún cambio (`discover-events.yml`, `verify-commercial.yml` intactos).

## 5. Pruebas previstas
Guardia: rechaza run id, `run_number`, SHA, actor o rama distintos; artefacto vencido o con otro `runId`; manifiesto ausente; `missingOrIncompleteSources` incoherente; conclusión por otro paso que no sea cobertura; entrada sin confirmación literal. Lote: par de fuente fuera de alcance se omite; límites sin anulación por entorno; sin `discover` no hay secretos de ingesta; ningún RPC de publicación. Flujo: con `verify_only_run_id=''` el comportamiento es idéntico al actual (prueba de no regresión); `actionlint` y `workflow-separation.test.mjs`.

## 6. Riesgos
- Las fuentes pueden haber cambiado desde 21:03: pares con función iniciada se omiten (esperado); una verificación `mismatch` es legítima y se conserva como conflicto.
- Descargar artefactos de otra ejecución exige `actions: read`; un permiso excesivo debe evitarse (token solo de lectura).
- Vigencia: las 24 verificaciones previas caducan esta noche (~23:10); las nuevas durarían 24 h. No se renuevan las existentes.
- Reutilizar una corrida `failure`: aceptable solo con la condición «falló únicamente por cobertura»; cualquier otro paso fallido detiene.

## 7. Reversión
Revertir el commit del flujo/scripts (sin cambios de datos que deshacer); las verificaciones escritas son anexables y expiran a las 24 h; el motor permanece MANUAL; si hubiera cualquier desviación, `RADARRISAS_WRITE_ENABLED` de producción no se toca y R4 permanece no validada.
