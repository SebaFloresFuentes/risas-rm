# Etapa D — plan de validación integral para el cierre

Estado de partida (2026-12-06), según `STATUS.md`:

- **Local [C]:** D1–D7, el catálogo de recintos v2, la transición de
  identidad D5, la corroboración D7, las restricciones de acceso D6 y la
  interfaz y el paso de pipeline de sugerencias. Todo está en
  `codex/fase2-p0`, sin push.
- **Staging:** D1 está validada. `202612070001` (B1) **aplicada el
  2026-12-06** (fases 1 y 2 revisadas [C]); 48 migraciones. `202612070002`
  (D5) no está autorizada en remoto.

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
3. **Preparado [C]:** `~/RadarRisas-backups/staging/b1-validate/`
   (`b1-validate.sh seed|editorial|concurrency|status|cleanup` y
   `dev-staging.sh`), ensayado completo en PostgreSQL aislado. Probar la
   interfaz contra staging. Requiere autorización para escrituras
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
2. **Hecho (2026-12-06):** F5 ejecutada por el propietario
   (`p0-f5-run-20261206T224234Z`, `result=ok`) y ensayos F6 de ambos
   workflows correctos sin cambios en los datos. Pendiente: el siguiente
   ciclo programado de cada workflow.
3. El incidente OAuth sigue abierto hasta que el propietario lo confirme.
4. Siguen vigentes la retención `202612010013` (sin publicación automática
   con año inferido), el motor MANUAL y apagado, y la regla permanente de
   inferencia de año.

## 7. Validación integral restante de D2–D7 (preparada, sin ejecutar)

Todo en modo de simulación sobre artefactos o despachos de staging; ninguna
escritura real salvo las sintéticas de B. Cada fila compara contra la línea
base D0 (`risas-rm-discovery-9`) con `compare` de D0 y su alerta D6.

| Bloque | Despacho / entrada | Criterio de aceptación |
|---|---|---|
| D2 espectáculo | staging dry-run | `show` solo con procedencia `title_quoted` o `title_segment_rule`; ninguna sugerencia de segmento derivado; 0 cambios en eventos publicados |
| D3 fechas | mismo artefacto | 0 desajustes hora título/fuente sin conflicto; Comedy Pass conserva día y mes originales y año `inferred`; ninguna función ya iniciada hoy movida al año siguiente |
| D4 recintos | mismo artefacto + catálogo v2 | comuna y región solo desde recintos verificados con procedencia; «Santiago» ciudad sigue sin confirmar; conflictos conservados; pendientes del catálogo (Distrito 04, La Barra Perrucha, La Cantera) sin efecto |
| D5 identidad | ver §8 | — |
| D6 cobertura | `discover-atrapalo-leads.mjs` una vez | `access_restricted` registrado sin reintentos; Passline deshabilitada; pistas nunca candidatas |
| D7 corroboración | staging dry-run con `RADARRISAS_CROSS_SOURCE_CORROBORATION=true` | mismas confirmaciones que el informe local; Mey Zamora sin aprobación y año `inferred`; Don Carter sin confirmar |

Salida: un informe por bloque en la carpeta de evidencia, con SHA-256, y su
resumen [C] en `STATUS.md`. Autorizaciones: despacho de staging (propietario).

## 8. Plan de transición de identidades D5 (no autorizado)

Objetivo: pasar de clave por URL a ID estable (`postid` de Comedy Pass,
`productID` de Ticketplus) sin duplicar, reactivar ni modificar candidatas.

1. **Medición (solo lectura):** contar en staging las candidatas de Comedy
   Pass y Ticketplus por estado y cuántas tienen `sourceProductId` en el
   último artefacto; simular localmente la conciliación con el volcado de
   B1 (restaurado sin red) para clasificar: enlazable (clave antigua exacta,
   misma URL, fecha, hora y proveedor), retenida por motivo, sin
   equivalente.
2. **Fase 1 (patrón B1, solo lectura):** huella, `pg_dump` con SHA-256,
   restauración aislada, ensayo de `202612070002` + registro, ensayo
   funcional revertido (enlazar, retener, revocar), rechazos y reversión
   compensatoria comparada con la huella. Criterio: aditiva, 0 candidatas
   modificadas.
3. **Fase 2 (autorización aparte):** aplicar en staging con las mismas
   guardas (motor MANUAL, apagado, `{}`; retención 013).
4. **Ejecuciones:** despacho de staging dry-run con
   `RADARRISAS_SOURCE_ID_TRANSITION=true`, revisión de enlaces propuestos y
   retenciones; después escritura limitada (autorización) y segunda
   ejecución: 0 candidatas nuevas, solo `existing`.
5. **Recuperación ensayada:** revocar un enlace →
   `identity_review_required`; nunca borrar.
6. **Producción:** fuera de alcance; requiere decisión documentada en
   `production-migrations.json` y la promoción general.

Riesgos: un `postid` reutilizado entre funciones (mitigado: el enlace exige
fecha y hora iguales y unicidad por función fechada); PuntoTicket sin ID
(sigue por URL, revisión).

## Criterio de cierre de la etapa D

La etapa D se cierra cuando se cumplan todas estas condiciones:

- los pasos 1.1–1.3 están completados;
- D7 está comparado en staging (paso 3);
- F4 está cerrada (paso 6.1, hecho);
- `STATUS.md` está actualizado con la evidencia [C] de cada paso.

D5 en remoto (paso 2), el procesamiento de candidatas reales y cualquier
promoción a producción pertenecen a la etapa siguiente y necesitan su propia
autorización.
