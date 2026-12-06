# Etapa D — plan de validación integral para el cierre

Estado de partida (2026-12-06), según `STATUS.md`:

- **Local [C]:** D1–D7, el catálogo de recintos v2, la transición de
  identidad D5, la corroboración D7, las restricciones de acceso D6 y la
  interfaz y el paso de pipeline de sugerencias. Todo está en
  `codex/fase2-p0`, sin push.
- **Staging:** D1 está validada.
  - `202612070001` no está aplicada; sus scripts están preparados en
    `~/RadarRisas-backups/staging/b1-scripts/`.
  - `202612070002` no está autorizada en remoto.

Este plan no autoriza nada. Cada paso remoto (staging, push, despacho,
producción) requiere autorización expresa y se detiene ante la primera
desviación. Ninguna prueba local aislada sustituye a la ejecución en el
entorno objetivo.

## 0. Requisitos previos (local)

1. `npm test`, `npm run lint`, `npx tsc --noEmit` y `npm run build`
   (Webpack) en verde, y `actionlint` si cambia algún workflow.
2. `node scripts/test-candidate-enrichment-local.mjs` y
   `node scripts/test-source-identity-transition-local.mjs`. Usar ambas
   cadenas: la validada y la completa (`RADARRISAS_ENRICHMENT_FULL_CHAIN=true` y `RADARRISAS_IDENTITY_FULL_CHAIN=true`).
3. `node scripts/check-production-promotion.mjs`: se esperan 72 bloqueos,
   todos explicados en `STATUS.md`. No se promueve nada mientras haya
   bloqueos.
4. Respaldo Git (`git bundle`), revisión del diff (sin secretos, correos,
   `.env*`, referencias productivas nuevas ni workflows) y exportación limpia.

## 1. B — sugerencias en staging (autorizado con condiciones)

1. El propietario ejecuta `b1-phase1.sh`, que es de solo lectura. Criterios
   de aceptación:
   - `phase1-ok.txt` existe;
   - `compare-restore`, `compare-rehearsal-additive`,
     `compare-smoke-reverted` y `compare-rollback` dicen `ok`;
   - `smoke|ok`;
   - 8 rechazos esperados.
2. Claude revisa la evidencia. Si todo está correcto, el propietario ejecuta
   `b1-phase2.sh`. Criterios de aceptación:
   - `phase2-ok.txt` existe;
   - `verify-diff.txt` está vacío;
   - la huella final es solo aditiva;
   - los objetos nuevos son idénticos a los ensayados;
   - el motor sigue MANUAL, apagado y sin fuentes.
3. Probar la interfaz contra staging. Requiere autorización para escrituras
   sintéticas:
   - Se crean 2 o 3 sugerencias sobre candidatas sintéticas o de prueba,
     nunca sobre lotes reales.
   - Se ejerce aceptar, descartar, aceptar en bloque y el caso de cambio
     editorial concurrente (superada).
   - Se verifica el historial, `review_status` sin cambios y ninguna
     publicación.
4. Ejecutar `apply-candidate-suggestions.mjs` contra staging. Requiere una
   autorización aparte.
   - Primero en modo de simulación y después con
     `RADARRISAS_CANDIDATE_SUGGESTIONS_MAX` ≤ 5.
   - Comprobar la idempotencia ejecutándolo dos veces: la segunda vez todo
     debe dar `existing_suggestion`.
   - El procesamiento masivo de candidatas reales sigue sin autorizar.

## 2. C — D5 en staging (no autorizado todavía)

1. Respaldo verificado por restauración aislada, con el mismo patrón que B1.
2. Ensayar `202612070002` sobre la copia restaurada con datos reales de
   staging. Comprobar:
   - la conciliación de enlaces sobre las candidatas históricas de Comedy
     Pass y Ticketplus;
   - que ninguna candidata se duplica, reactiva o modifica;
   - motivos de retención contados y revisados.
3. Aplicar en staging; después, dos despachos de staging, primero en
   simulación y luego en escritura sintética autorizada, con
   `RADARRISAS_SOURCE_ID_TRANSITION=true`. La segunda ejecución con ID
   estable no debe crear candidatas nuevas.
4. Recuperación: revocar un enlace y comprobar `identity_review_required`.

## 3. D — D7 (corroboración)

1. Despacho de staging en modo de simulación con
   `RADARRISAS_CROSS_SOURCE_CORROBORATION=true`.
2. Comparar con el informe local `report-cross-source-corroboration.mjs`:
   - las mismas funciones confirmadas;
   - Mey Zamora sin aprobación automática y con el año todavía `inferred`;
   - ninguna confirmación en funciones simultáneas sin ficha común.
3. Revisión editorial de cada confirmación antes de considerar activar la
   regla en producción.

## 4. E — D6 (cobertura y restricciones)

1. Ejecutar `discover-atrapalo-leads.mjs` una sola vez en línea, respetando
   el desafío: si aparece, se registra como `access_restricted` y no se
   insiste.
2. Revisar manualmente las 5 pistas de comedia sin cubrir. Decidir si
   procede una fuente oficial de recinto (Happy People) en lugar de una
   ticketera protegida.
3. Passline sigue deshabilitada mientras su acceso exija superar el desafío.

## 5. Catálogo de recintos (A)

1. Volver a comprobar la dirección de Palermo Teatro Bar (base heredada).
2. Resolver los pendientes solo con evidencia que cumpla la política;
   `validateCatalogueFile` debe seguir en verde.
3. Simulación sobre el artefacto real: recintos y comunas que se completan
   y ningún conflicto silenciado.

## 6. F — seguridad y producción

1. **Hecho (2026-12-06):** `p0-f4-scheduled-check.mjs` en verde contra
   `p0-f4-sched-20261206T184341Z`, después de corregir el script para que
   use respaldos intermedios. F4 está cerrada y la nueva referencia es
   `p0-f4-sched-20261206T223335Z`.
2. F5 (borrar los secretos de repositorio) sigue sin autorizar. Su script
   ya espera `main` = `3102229` y exige la evidencia de F4. Si `main`
   cambia antes de F5, hay que repetir la comprobación de F4 y actualizar
   ambas referencias.
3. El incidente OAuth sigue abierto hasta que el propietario lo confirme.
4. Siguen vigentes la retención `202612010013` (sin publicación automática
   con año inferido), el motor MANUAL y apagado, y la regla permanente de
   inferencia de año.

## Criterio de cierre de la etapa D

La etapa D se cierra cuando se cumplan todas estas condiciones:

- los pasos 1.1–1.3 están completados;
- D7 está comparado en staging (paso 3);
- F4 está cerrada (paso 6.1, hecho);
- `STATUS.md` está actualizado con la evidencia [C] de cada paso.

D5 en remoto (paso 2), el procesamiento de candidatas reales y cualquier
promoción a producción pertenecen a la etapa siguiente y necesitan su propia
autorización.
