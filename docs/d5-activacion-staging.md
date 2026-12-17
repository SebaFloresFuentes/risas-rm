# D5: activación controlada de la identidad por función en staging (preparada, NO activada)

Objetivo: que Comedy Pass y Ticketplus lleguen al verificador independiente
con una identidad de origen respaldada por la propia fuente. Requiere
autorización expresa del propietario antes de cualquier despacho con
`source_id_transition=true`.

## Qué existe ya en staging [C, STATUS]

- **Migración D5 `202612070002`** aplicada (49 migraciones en su momento),
  con la RPC `radarrisas_ingest_source_candidate_v2`.
- **Transición del 2026-12-07:** 39 candidatas vinculadas a su identidad de
  origen y 1 ambigua, quedada en revisión.
  - Idempotente.
  - Sin cambios en candidatas ni publicaciones.

**No hace falta ninguna migración nueva:** la activación cambia solo el
código del pipeline y una entrada del workflow de staging.

## Cambios locales (sin push) [C]

| Pieza | Archivo | Salvaguarda |
|---|---|---|
| Entrada `source_id_transition` (falsa por defecto) | `.github/workflows/staging-discover-events.yml` | Solo con `shadow_mode`, `write_enabled`, sin C.2 ni programador, actor y relanzador = propietario; ausente en producción (prueba) |
| ID de producto como `source_record_id` | `scripts/lib/structured-evidence.mjs` | Solo con la bandera; formato `[A-Za-z0-9-]{1,64}`; PuntoTicket excluido |
| Reconfirmación independiente | `scripts/lib/independent-source-verifier.mjs` | El ID se recalcula sobre la ficha descargada; si no coincide, `source_identifier_not_confirmed` |
| Guardas del extractor | `scripts/lib/source-product-id.mjs` | Comedy Pass: producto principal simple, sin variantes. Ticketplus: un solo `Product` de la propia URL y una sola función |
| Plan de ingesta | `scripts/lib/source-identity-transition.mjs` (existente) | Clave heredada: reconoce la candidata existente en lugar de duplicarla |

Pruebas: `d5-product-identity.test.mjs` (2), `source-product-id.test.mjs`
(producto variable) y `workflow-evidence-wiring.test.mjs` (activación única).

## Evidencia real (ejecución `47953589061`) [C]

- **Comedy Pass:** 90 de 99 fichas tienen ID de producto.
  - 4 fichas reales comprobadas son productos simples, una función fechada
    cada uno.
  - Las 9 restantes seguirían sin identidad, en revisión.
- **Ticketplus:** 9 de 9 fichas tienen ID.
- **IDs compartidos entre funciones distintas:** ninguno.
- **Cobertura esperada:**
  - **Antes:** ningún par verificable de Comedy Pass ni de Ticketplus.
  - **Después:** hasta 99 observaciones con identidad. El límite real lo
    imponen la verificación (cartelera `/santiago/` para fechas sin año) y
    el reparto del lote: 25 por ejecución y 10 por fuente.

## Ensayo aislado sobre datos reales (2026-12-08, 02:55Z) [C]

`scripts/dev/rehearse-d5-local.mjs`, en Docker sin red:

- **Datos de entrada:**
  - la copia de staging exportada el 2026-12-08 (después del día 0),
    restaurada y comprobada por huella; la exportación se hizo antes de que
    se restringiera el token de la CLI, y el ensayo no usa ninguna
    credencial;
  - las candidatas normalizadas reales de la ejecución del 2026-12-08 00:29Z.
- **Plan:** mismo `transitionAction` que `plan-supabase-sync` con la
  bandera. La aplicación reproduce la rama de origen de
  `apply-supabase-sync`, con la misma puerta `classifySourceBeforeIngest`,
  las mismas RPC, el rol `radarrisas_automation` y el principal real de la
  copia.

| Resultado | Comedy Pass | Ticketplus |
|---|---|---|
| Candidatas en el lote | 64 | 7 |
| Sin ID válido (siguen como hoy, en revisión) | 6 | 0 |
| Acciones D5 (clave e ID únicos) | 58 (22 incompletas) | 7 |
| `existing_candidate`: reconoce la candidata heredada | 57 | 7 |
| `identity_review_required` | 1 | 0 |
| Candidatas nuevas o duplicadas | 0 | 0 |

- **Vínculos de identidad:** 39 → 66. Hay 27 nuevos; el resto ya existía por
  la transición del 2026-12-07.
- **Datos intactos:**
  - `event_candidates` y `events` con huella de fila completa idéntica;
  - estados de las candidatas sin cambios (37 aprobadas, 3 rechazadas, 232
    pendientes);
  - ninguna histórica reactivada;
  - motor `MANUAL|false|{}`; decisiones 29.
- **Sin duplicados:**
  - 0 IDs de origen vinculados a más de una candidata;
  - los 4 grupos de pendientes con la misma función eran **previos y no
    cambian**. Son 3 pares entre fuentes (Palermo/Comedy Pass y
    Palermo/Ticketéalo) más 1 par sintético de QA, y esperan revisión
    editorial.
- **Conflicto histórico detectado:** Chiqui Aguayo, 17-12 19:30, Palermo
  Teatro Bar.
  - Es la misma función publicada por Palermo y por Comedy Pass.
  - D5 no la vincula: queda en `identity_review_required`.
  - En el pipeline real esto aparece como error «La RPC retuvo el
    registro», sin escritura. Es esperado.
- **Idempotencia:** la segunda aplicación no cambia ninguna tabla y devuelve
  la misma candidata en cada caso.
- **Reversión:** D5 solo añade filas a `event_candidate_identity_links`.
  - La copia se descarta.
  - La restauración desde la exportación reproduce el estado previo exacto
    (probado con `prod-copy`).
- **Candidatas que entrarían al verificador:** 64 con identidad de origen
  confirmada (57 de Comedy Pass y 7 de Ticketplus), frente a 0 pares
  verificables hoy.
  - Límite: 25 por ejecución y 10 por fuente.
  - Comedy Pass sin año explícito depende de la cartelera `/santiago/`.
  - Estimación [I]: hasta 10 de Comedy Pass y 7 de Ticketplus por
    ejecución.

## Impacto en el modo sombra

- La activación es un cambio material de entrada para Comedy Pass y
  Ticketplus.
- Se registran el commit y el `verifierVersion` del lote. Las métricas de
  esas dos fuentes se separan en antes y después.
- Esas dos fuentes necesitan **7 días propios de observación desde la
  activación**, aunque el período general termine el lunes 14-12 a las 21:56
  (Santiago; 15-12 00:56Z).
- Las demás fuentes no cambian; sus resultados anteriores no se recalculan.
- Se esperan más `would-publish` informativos de esas fuentes. Siguen siendo
  simulación: el motor sigue `MANUAL`, apagado y sin fuentes.

## Plan del miércoles 09-12 (America/Santiago), tras el push `c769c19..28c1320`

Push hecho el 2026-12-08 a las 14:34Z con autorización del propietario.

- Antes del push:
  - respaldo `~/RadarRisas-backups/git/codex-fase2-p0-28c1320-20261208T1434Z.bundle`,
    verificado;
  - validación sobre una copia limpia de `28c1320`: actionlint, `npm test`
    382/382, separación y cableado 38/38, lint, `tsc` y build.
- Después del push:
  - la ejecución `48082959315` quedó `skipped`;
  - `vercel.json` desactiva los despliegues de la rama;
  - sin despliegues nuevos.

**Consecuencia del push para el día 1 (hoy):** el despacho de esta noche ya
ejecuta `28c1320`.

- **Ticketéalo** usa desde el día 1 el verificador contra `/calendario`,
  porque no depende de la bandera.
- **D5 sigue inactiva** mientras no se despache con
  `source_id_transition=true`.
- El día 1 se despacha **sin** esa entrada.

### Dos períodos separados

| Período | Fuentes | Inicio | Fin | Autorización |
|---|---|---|---|---|
| **Modo sombra original** | Todas; sus criterios de aceptación cuentan las fuentes sin cambio de método | lun 07-12 21:56 | lun 14-12 21:56 | Vigente |
| **Ticketéalo, verificador nuevo** | Ticketéalo | mar 08-12 (despacho del día 1) | mar 15-12 21:56 | **Faltan los despachos del 15-12** |
| **Observación D5** | Comedy Pass y Ticketplus | mié 09-12 (despacho del día 2 con D5) | mié 16-12 21:56 | **Faltan los despachos del 15-12 y el 16-12** |

- Las métricas de esas tres fuentes se separan en antes y después de su
  cambio, por la fecha del despacho. No se recalcula lo anterior.
  - **Ticketéalo:** referencia el día 0; el método cambia el día 1.
  - **Comedy Pass y Ticketplus:** referencia el día 1; el método cambia el
    día 2, con D5.
- **Validación de Ticketéalo desde esta noche:** las 5 fichas reales con
  `primary_performance_not_unique` del día 0 se comprueban ya en el
  `summary.json` del día 1, con los criterios del § 6. No hay que esperar
  al miércoles.
- **Para cerrar las dos observaciones propias hace falta autorizar** uno o
  dos despachos diarios después del 14-12, con el mismo alcance (staging,
  `write_enabled` y `shadow_mode`). Si no se autorizan, esas fuentes cierran
  con 6 o 5 días de observación y se indica así.

### Secuencia del miércoles (cada paso del propietario, con autorización expresa)

1. **20:45.** Comprobación previa de solo lectura y volcado de staging
   (§ 3):
   `bash ~/RadarRisas-backups/staging/d5-scripts/d5-activation-check.sh before`.
   - Exige motor `MANUAL|false|{}`, allowlist B.3 = 0 y las dos guardas B.3
     habilitadas (`O`).
   - Exige que las RPC administrativas se rechacen para `anon` y que no
     haya ningún ID de origen vinculado a dos candidatas.
   - Si falla algo, no hay despacho.
2. **Antes de las 21:20: autorización explícita del propietario en el
   chat** para el despacho con `source_id_transition=true`. Claude no
   despacha.
3. **21:20.** Despacho del día 2 en `codex/fase2-p0` con `write_enabled`,
   `shadow_mode` y `source_id_transition`.
4. **Al terminar, y desde las 21:56:**
   - `d5-activation-check.sh after …` (§ 5);
   - `shadow-day.sh` (control del día 2).
   - Paradas: las del § 5.

**Garantías que no cambian:**
- Motor `MANUAL`, apagado y sin fuentes.
- Guardas B.3 activas: impiden aprobar candidatas reales e insertar eventos
  reales en staging.
- El workflow de staging no tiene secretos de producción.
- `RADARRISAS_SOURCE_ID_TRANSITION` no existe en producción.

## Procedimiento de activación (preparado el 2026-12-08; cada paso con autorización expresa)

Motor `MANUAL`, apagado y sin fuentes durante todo el procedimiento. Ningún
paso publica, aprueba, archiva ni borra.

### 0. Cuándo

- **Justo después del control diario** del modo sombra (`shadow-day.sh` del
  día N), en el mismo despacho del día N+1. Así el día N queda como
  referencia previa sin D5.
- **Cambio de metodología** registrado para Comedy Pass, Ticketplus y
  Ticketéalo:
  - Comedy Pass y Ticketplus cambian por D5;
  - Ticketéalo cambia por el verificador contra `/calendario`, que llega con
    el mismo push y no depende de la bandera;
  - las demás fuentes no cambian.
- Esas tres fuentes cuentan 7 días propios desde la activación.
- **Fechas en America/Santiago** (referencia: «Calendario canónico» de
  `docs/modo-sombra-7-dias.md`), con la fecha más temprana posible:
  - el control del día 1 (martes 08-12, 21:56) queda como referencia sin
    D5;
  - D5 se activa en el despacho del día 2, el miércoles 09-12 hacia las
    21:20; su control es a las 21:56;
  - los 7 días propios de esas fuentes terminan el **miércoles 16-12 a las
    21:56** (17-12 00:56Z), antes del lanzamiento;
  - el período general no cambia y termina el lunes 14-12 a las 21:56.
- Requisito previo: el push de `codex/fase2-p0` (§ 1), autorizado antes
  del despacho del miércoles.

### 1. Commits que se promueven (push de `codex/fase2-p0`, sin force)

Un push lleva toda la rama: no se puede promover solo una parte. Revisión
de los pendientes sobre `origin/codex/fase2-p0` (`c769c19`):

| Commit | Contenido | Efecto remoto |
|---|---|---|
| `2ed3c3c` | Entrada `source_id_transition`, ID de producto con la bandera, reconfirmación en el verificador, métricas v2 y revisor | **D5** (apagada por defecto) |
| `4576a30`, `c53bb00`, `187e6b2`, `beb25e4` | `STATUS.md` | Ninguno |
| `53fcea0`, `a034478` | `prod-copy` y ensayo D5 (`scripts/dev/`, solo local) | Ninguno: ningún workflow los usa |
| `25179a1` | Directriz económica (documentación) | Ninguno |
| `a5451c9` | Analítica GA4 con consentimiento | Vista previa de Vercel de la rama. **Inactiva sin `NEXT_PUBLIC_GA_MEASUREMENT_ID`**, que no existe en ningún entorno |
| Respaldo propio (`scripts/backup/`) | Scripts locales del Mac | Ninguno |
| Verificador de Ticketéalo | `compareTicketealoListing` | **Cambia la verificación de Ticketéalo** en staging |
| Guarda de red de las pruebas | `npm test` | Ninguno |

- **Workflows de producción** (`discover-events.yml` y
  `verify-commercial.yml`): sin cambios en ningún commit pendiente.
- **`main`:** sin cambios; el push no toca producción.
- **Antes del push:**

  ```bash
  git diff --stat origin/codex/fase2-p0..HEAD -- .github/workflows/discover-events.yml .github/workflows/verify-commercial.yml supabase/
  ```

  Debe salir vacío. Además:

  ```bash
  npm test
  ```

  `workflow-separation.test.mjs` y `workflow-evidence-wiring.test.mjs`
  deben pasar.

### 2. Aislamiento staging/producción (comprobado en el código)

- `staging-discover-events.yml` está fijado al proyecto
  `stckxqupsgcaifpwpshv` y al entorno `staging`, sin secretos de
  producción. El push no ejecuta pasos: todos sus jobs exigen
  `workflow_dispatch`.
- `RADARRISAS_SOURCE_ID_TRANSITION` solo vale `true` si se cumplen a la
  vez:
  - `source_id_transition`, `shadow_mode` y `write_enabled`;
  - sin C.2 y sin el programador externo;
  - actor y relanzador = propietario (`49701603`).
- No existe en los workflows de producción (prueba
  `workflow-evidence-wiring`).
- La variable `RADARRISAS_WRITE_ENABLED` de producción no se toca.
  Comprobación de lectura:

  ```bash
  gh variable list
  ```

### 3. Respaldo previo, restauración aislada y estado de referencia (solo lectura)

```bash
bash ~/RadarRisas-backups/staging/d5-scripts/d5-activation-check.sh before
```

- **Comprobaciones** (se detiene si falla alguna):
  - motor `MANUAL|false|{}`;
  - allowlist B.3 = 0;
  - **guardas B.3** `radarrisas_b3_guard_candidate_approval` y
    `radarrisas_b3_guard_event_insert` habilitadas (`O`);
  - retención de 013;
  - RPC administrativas rechazadas para `anon`;
  - 0 IDs de origen vinculados a más de una candidata.
- **Respaldo y restauración:** `pg_dump` completo (0700 con sha256) y
  restauración en Docker sin red. Exige huella idéntica de tablas y campos
  editoriales.
- **Estado de referencia:** candidatas por estado, vínculos por fuente,
  grupos de funciones pendientes duplicadas y decisiones automáticas.
- El SQL se validó el 2026-12-08 sobre una copia local de staging; no se ha
  ejecutado contra staging.

### 4. Despacho (propietario)

En *Actions → staging-discover-events*:

- rama `codex/fase2-p0`;
- `write_enabled=true`, `shadow_mode=true`, `source_id_transition=true`;
- todo lo demás por defecto.

Anotar el ID de la ejecución y el commit.

### 5. Comprobación posterior (solo lectura)

```bash
bash ~/RadarRisas-backups/staging/d5-scripts/d5-activation-check.sh after "$(cat ~/RadarRisas-backups/staging/d5-scripts/last-activation-before)"
```

Seguido del control diario habitual:

```bash
bash ~/RadarRisas-backups/staging/shadow/shadow-day.sh summary.json
```

**Paradas:** cualquiera de estas detiene D5.

- Cambian las decisiones automáticas, la huella editorial de `events` o la
  de las candidatas ya decididas.
- Cambia el número de candidatas aprobadas, rechazadas o duplicadas.
- Crecen los grupos de funciones pendientes duplicadas.
- Aparece un ID de origen vinculado a dos candidatas.

### 6. Validación por fuente (artefacto `summary.json` y `daily.json`)

| Fuente | Esperado | Criterio |
|---|---|---|
| Comedy Pass | Unas 57 candidatas reconocidas como existentes, 1 en `identity_review_required` (Chiqui Aguayo, 17-12) y unas 6 sin ID, que siguen como hoy. Hasta 10 por ejecución en el verificador | Ninguna candidata nueva duplicada; `verified` o conflicto explícito; ninguna con `source_identifier_not_confirmed` sin explicar |
| Ticketplus | 7 reconocidas y 7 al verificador | Igual |
| Ticketéalo (las 5 fichas reales del día 0) | Dejan de dar `primary_performance_not_unique` y pasan a `verified` o a un conflicto explícito: `performance_not_found_in_listing`, `source_record_not_unique`, `source_url_identity_conflict` o `performance_not_confirmed_on_detail` | Cada conflicto se contrasta a mano con `/calendario` y la ficha |
| PuntoTicket | Sin cambios: en revisión, sin ID por función | — |
| Club San Miguel, Palermo | Sin cambios | — |

- **Antes y después:** comparar `daily.json` del día N (sin D5) con el del
  día N+1 (con D5), por fuente:
  - pares verificables, seleccionados, `verified`, `mismatch` y
    `unavailable`;
  - elegibles HYBRID y EXTENDED;
  - motivos de revisión.
- **Criterio de éxito:** ningún falso positivo de identidad y ninguna
  función fechada duplicada.

### 7. Reversión

1. **Inmediata:** no volver a usar `source_id_transition`. Los despachos
   siguientes usan la ruta anterior y el código queda inactivo.
2. **Si hay un vínculo erróneo:** el propietario lo revoca con
   `radarrisas_admin_revoke_identity_link_v1(id, motivo)` desde su sesión
   de administrador. La RPC exige `admin_users`. No hay botón en `/admin`:
   la llamada se prepara junto con el propietario si llega a hacer falta.
   - Los vínculos son inmutables salvo revocación: nada se borra y queda la
     traza.
   - Las candidatas no cambian, porque D5 no las modifica.
3. **Último recurso:** restaurar el respaldo del paso 3 (huella comprobada).
   También descarta los datos del modo sombra posteriores, así que exige una
   decisión aparte.
4. **Verificador de Ticketéalo:** revertir su commit y hacer un nuevo push
   (autorización aparte). No escribe nada que haya que deshacer.

## Hallazgos de las otras fuentes [C]

- **Ticketéalo:** las 5 fichas `primary_performance_not_unique` del día 0
  **no tienen varias funciones**.
  - Cada ficha publica un único `Event` en JSON-LD, sin `url` ni
    `canonical`, así que el verificador encuentra cero coincidencias.
  - El ID de origen viene del calendario público (`/calendario`), no de la
    ficha.
  - **Corrección implementada en local (2026-12-08, sin commit ni push):**
    `compareTicketealoListing` en `independent-source-verifier.mjs`.
    - Descarga `/calendario` (una vez por lote si hay caché).
    - Exige un único registro con el `source_record_id` de la observación
      y el mismo slug que `source_url`.
    - Exige que el JSON-LD de la ficha confirme la misma fecha y hora.
    - Compara fecha, hora, título, recinto y categoría de comedia.
    - Toma la geografía del catálogo de recintos o de una comuna explícita
      con «Región Metropolitana»; «Santiago» solo no basta.
    - **Conflictos distintos:**
      - `performance_not_found_in_listing`;
      - `source_record_not_unique`;
      - `source_url_identity_conflict`;
      - `performance_not_confirmed_on_detail`, cuando otra función
        comparte la ficha.
    - **Pruebas:** 5 nuevas en `scripts/tests/ticketealo.test.mjs`, sin red
      real.
    - **Resultado esperado en staging:** las fichas de Ticketéalo con
      `source_record_id` pasan a `verified` o a un conflicto explícito, en
      vez de `primary_performance_not_unique`. Las observaciones sin ID
      siguen en `missing_source_identity_or_listing`, o sea, en revisión.
    - Pendiente de comprobar sobre las 5 fichas reales en un despacho
      autorizado.
- **PuntoTicket:** el HTML estático solo publica el código del espectáculo
  (`EventoId`, p. ej. `CCM014`), compartido por todas sus funciones. Las
  funciones (`EventoCalendarioId`) se cargan por un endpoint no documentado,
  que no se sondea.
  - Sin un ID por función verificable, sus candidatas siguen en revisión.
  - No se usa la URL ni el código del espectáculo como identidad de función.
