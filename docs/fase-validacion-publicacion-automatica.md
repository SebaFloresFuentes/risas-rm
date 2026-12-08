# Fase de validación de la publicación automática (MVP de diciembre)

Abierta el 2026-12-07 por decisión del propietario: la publicación automática
forma parte del lanzamiento del MVP.

**Estado al abrirla:**
- el motor (`202612010001` a `014`) existe **solo en staging**, en MANUAL,
  apagado y sin fuentes autorizadas [C];
- producción publica solo por aprobación manual [C];
- la retención del año inferido (`202612010013`) sigue vigente;
- **no se activa el motor ni se publica ninguna función real en esta
  fase** hasta una autorización expresa por etapa.

Etiquetas: **[C]** comprobado; **[I]** informado o pendiente; **[P]**
propuesto, sin ejecutar.

## 0. Criterio de salida

La publicación automática se habilita en producción solo si:
1. todas las pruebas de §2 pasan en staging sobre datos sintéticos aislados
   y, después, en modo sombra sobre el descubrimiento real (§3);
2. existe una migración productiva **consolidada**, con definiciones
   completas. Las migraciones del motor en staging parchean funciones por
   sustitución de texto, y CLAUDE.md lo prohíbe en producción;
3. se cumplen la paridad con la aprobación manual y las pruebas
   transaccionales, de apagado y de recuperación;
4. hay una decisión documentada del propietario por fuente (competencia y
   alcance) y para retirar o sustituir `013`.

Si algo falla, el lanzamiento sigue con aprobación manual como contingencia.
El motor se mantiene apagado y falla cerrado.

## 1. Fronteras que no cambian

- El rol técnico solo envía observaciones estructuradas. Su afirmación nunca
  es autoridad de publicación (AGENTS.md).
- La verificación independiente usa un principal propio y restringido:
  - dominios explícitos y DNS fijado;
  - tiempo y tamaño acotados;
  - vigencia de 24 h, ligada al hash de la observación (`010`, `012`, `014`).
- Una fuente no disponible o una contradicción → revisión, nunca
  publicación.
- `RADARRISAS_WRITE_ENABLED=false` y el apagado del motor detienen todo. Ni
  uno ni otro borran el historial.

## 2. Matriz de validación (staging aislado, datos sintéticos)

| # | Área | Prueba | Aceptación |
|---|---|---|---|
| 2.1 | Descubrimiento real | El ciclo de descubrimiento produce observaciones con extractor, marca de tiempo y hash | Ninguna observación sin procedencia; dry-run idéntico |
| 2.2 | Evidencia independiente | El verificador consulta solo los dominios autorizados para la fuente y compara con la observación | Discrepancia → `review`; caducada (>24 h) o hash distinto → rechazo |
| 2.3 | Identificación de funciones | Cada fecha y hora es una identidad propia; el ID de fuente prevalece sobre la URL | Dos horas del mismo día → dos funciones; una URL compartida sola nunca une |
| 2.4 | Prevención de duplicados | Publicación concurrente de dos candidatas de la misma función (motor ∥ manual y motor ∥ motor) | Exactamente un evento; la otra queda en revisión; serialización probada con transacciones paralelas |
| 2.5 | Publicación por el motor existente | `radarrisas_publish_verified_candidate_v1` sobre una candidata elegible | Mismo resultado que la aprobación manual (paridad campo a campo), traza completa |
| 2.6 | Edición posterior | El administrador edita la ficha publicada; luego llega una sincronización comercial | Los campos editoriales no se sobrescriben; la revisión obsoleta da `PT409` |
| 2.7 | Información incompleta | Sin precio, sin disponibilidad, comuna sin confirmar, año inferido | Precio y disponibilidad desconocidos no bloquean; geografía sin confirmar o conflicto → revisión; nunca se inventan valores |
| 2.8 | Fallos de fuente | HTTP 4xx/5xx, tiempo agotado, bloqueo, parseo fallido | Resultado `unknown` o `review`; no sobrescribe el último estado confirmado; reintento acotado |
| 2.9 | Apagado de emergencia | Apagar el motor a mitad de un lote; `RADARRISAS_WRITE_ENABLED=false` | Ninguna publicación tras el apagado; lote parcial coherente; reactivar no relanza lo rechazado |
| 2.10 | Recuperación e idempotencia | Repetir el mismo lote, reiniciar tras un fallo y reconciliar (`011`) | Cero eventos nuevos en la repetición; reconciliación sin duplicados |
| 2.11 | Trazabilidad | Cada decisión (publicar, revisar o rechazar) guarda motivo, evidencia, verificación, versión del motor y actor | Consulta de auditoría reconstruye por qué se publicó cada función |
| 2.12 | Permisos | `anon`, `authenticated` no administrador y rol técnico no pueden publicar, aprobar ni cambiar fuentes o competencias | Rechazo en todos los casos (equivalente a C.1) |
| 2.13 | Archivado | Una función publicada automáticamente se archiva a las 2 h del inicio y no se reactiva | Como en la etapa E |

Método: ampliar las pruebas SQL locales en Docker sin red, como en la etapa
E, y repetirlas en staging con respaldo previo y autorización por etapa.

## 3. Modo sombra sobre datos reales [P]

Antes de publicar nada real:
- el motor evalúa cada candidata del descubrimiento real en staging;
- registra la decisión que **habría** tomado, sin publicar;
- se compara durante al menos 7 días con la revisión manual del propietario.

**Aceptación:**
- cero publicaciones que el editor habría rechazado (falsos positivos);
- falsos negativos explicados por evidencia insuficiente.

**Requiere autorizaciones separadas:**
- configurar la fuente en staging en modo sombra;
- ejecutar el workflow de staging.

## 4. Retención del año inferido (`013`): evaluación

**Qué hace hoy:** añade `mvp_date_not_confirmed` cuando el `date_status` de la
observación no es `confirmed`. En la práctica, bloquea toda publicación
automática con año inferido [C].

**Regla permanente (AGENTS.md):**
- para una función anunciada sin año se usa la próxima ocurrencia, en el
  año actual o el siguiente, conservando la procedencia inferida;
- el año inferido por sí solo no exige revisión, día de la semana,
  corroboración ni un límite de 180 días;
- nunca se mueve al año siguiente una función que ya empezó hoy;
- el día y el mes originales necesitan su propia evidencia.

La retención es más estricta que la regla y es temporal. Retirarla es
coherente con la regla **solo si** el servidor garantiza todas estas
condiciones:

1. **Día y mes originales con evidencia propia:** `original_date.status =
   confirmed` (ya lo exige `003`). La confirmación del día y el mes no se
   presenta como confirmación del año.
2. **Año calculado por el servidor, no aportado por el cliente:**
   - se recalcula con la función compartida de próxima ocurrencia, en
     `America/Santiago`, a partir de la fecha de observación;
   - si no coincide con `event_date`, se rechaza.
3. **Función futura:** el inicio en Santiago es posterior a `now()`. Una
   función que empezó hoy nunca pasa al año siguiente.
4. **Sin identidades previas en conflicto:** no existe una función publicada
   o archivada con la misma identidad en otro año. Las protecciones
   históricas (`radarrisas_classify_candidate_history_v1`) devuelven
   revisión.
5. **Sin contradicciones:**
   - un día de la semana explícito incompatible con la fecha → revisión (ya
     está en `004`);
   - un año explícito contradictorio → revisión.
6. **Procedencia visible:** el evento guarda `date_status = inferred` y su
   evidencia. El panel lo muestra.

**Cómo retirarla [P]:**
- con una migración nueva, revisada por separado y con definición completa;
- sustituye la condición `date_status <> confirmed` por las condiciones
  1 a 6;
- incluye pruebas de:
  - próxima ocurrencia (31-12 → 01-01, función de hoy ya iniciada);
  - cambio de horario de Chile;
  - año explícito contradictorio;
  - función histórica del año anterior con la misma identidad;
  - concurrencia.
- Se aplica primero en staging y no se retira en producción sin la decisión
  documentada del propietario.

Mientras tanto, las funciones con año inferido pueden publicarse por
aprobación manual, como hoy.

## 5. Calendario propuesto [P]

| Semana | Trabajo | Autorización necesaria |
|---|---|---|
| 07–11 dic | Pruebas locales 2.1–2.13 en Docker; borrador de la migración consolidada y de la sustitución de `013` | Ninguna (local) |
| 11–15 dic | Ensayo en staging con respaldo, con el motor en MANUAL y una fuente sintética | Escrituras y migraciones en staging |
| 14–21 dic | Modo sombra en staging con descubrimiento real | Fuente en sombra y workflow de staging |
| ≥ 21 dic | Decisión de producción: migración consolidada, fuentes autorizadas y activación gradual (una fuente y luego todas) | Producción, por etapa |

Una contingencia lo bloquea todo: si algún criterio de §0 falla, el
lanzamiento usa aprobación manual.

## 6. Avance del 2026-12-07 (noche) [C local]

### 6.1 Migración productiva consolidada (borrador, no aplicada)

**Archivo:** `supabase/consolidated/202612080001_production_consolidation.sql`.
- Está fuera de `supabase/migrations/` para que ninguna cadena local la
  aplique por accidente.
- Lo genera `node scripts/dev/build-production-consolidation.mjs`, y
  `--check` verifica que es reproducible byte a byte.

**Contenido:**
- 39 migraciones posteriores a producción, verbatim y en una sola
  transacción.
- **Omitidas:**
  - los 4 parches por sustitución de texto (`002`, `003`, `004` y `013`),
    sustituidos por la **definición final completa** y la ACL exacta de las
    4 funciones afectadas: `radarrisas_informational_v1`,
    `radarrisas_evaluation_context_v1`,
    `radarrisas_diagnose_informational_v1` y
    `radarrisas_publish_verified_candidate_v1`;
  - el par de recuperación de C.2 (`005` y `006`), de efecto neto nulo.
- **Guardas finales:** el motor queda MANUAL, deshabilitado y sin fuentes, y
  la retención del año inferido se mantiene.

**Paridad [C]:** base productiva + consolidada ≡ base productiva + cadena de
staging, en PostgreSQL 17 sin red. Se comparan 462 líneas:
- funciones con su ACL;
- columnas;
- datos sin marcas de tiempo `now()`;
- disparadores, políticas y ACL de relaciones;
- restricciones e índices;
- tipos, ACL de esquemas y ACL por defecto.

El generador detecta por sí mismo qué funciones difieren si se omiten los
parches, y falla si la paridad no es exacta o si queda un parche por
sustitución.

**Pendiente antes de producción:**
- Revisión del propietario.
- `check-production-promotion`, que hoy marca el SQL dinámico de
  `202612070001` como bloqueante.
- Ensayo sobre un respaldo de producción restaurado en aislado.
- Registro en `supabase_migrations` dentro de la transacción de aplicación,
  como en staging.
- Autorización expresa.
- **No incluye** las guardas B.3 de staging, que viven en
  `supabase/tests/database/` y nunca van a producción.

### 6.2 Año inferido: hallazgos y recálculo en el servidor

**Corrección (2026-12-07) [C]:** una versión anterior de esta sección
afirmaba que el motor era más restrictivo que la regla incluso sin `013`.
Esa lectura correspondía al texto de `202612010001`. La **definición final**
en staging (cadena 001–014, idéntica a la consolidada) ya no contiene
`year_inferred` en HYBRID ni la exigencia de `event_verified_year_evidence`
en EXTENDED: los parches 002–004 delegan en el evaluador compartido, que
acepta el año inferido de próxima ocurrencia con evidencia de función
anunciada, sin corroboración, día de la semana ni horizonte de 180 días.
**El único bloqueo es `013`**, comprobado en un ensayo aislado.

**Recálculo en el servidor (condición 2 del §4):**
- `radarrisas_next_occurrence_date_v1(día, mes, t)`, con la misma regla que
  `hypothesizeDate`; paridad JS↔SQL **idéntica en 1050 casos**
  (`node scripts/dev/test-inferred-year-parity.mjs`); una función de hoy
  nunca pasa al año siguiente.

**Sustitución de `013` (borrador, solo staging):**
`supabase/drafts/inferred_year_publication_rule.sql`, con definición
completa del motor y nunca por sustitución de texto. Para
`date_status='inferred'` exige:
- `original_date` confirmada con día y mes, sin año, y `original_time`
  confirmada e igual a la hora de la ficha;
- `event_date` igual a la próxima ocurrencia en el instante observado y en
  el de publicación;
- verificación independiente vigente que confirme día, mes y hora (no el
  año);
- la protección histórica existente y una función futura.

Ensayo: `node scripts/dev/test-inferred-year-engine.mjs` (13 casos, ver
`STATUS.md`). Se aplica primero en staging con autorización y requiere una
decisión documentada antes de producción; la consolidada mantiene `013`.

**Límite real:** el verificador de Comedy Pass nunca confirma una fecha sin
año (`upcoming_performance_not_independently_established`); para esa fuente
el año inferido seguirá en revisión hasta definir qué evidencia
independiente establece una función anunciada (un botón de compra genérico
no basta).

### 6.3 Modo sombra (preparado)

- **Informe sin red ni base de datos:** `scripts/shadow-mode-report.mjs`,
  con 3 pruebas.
  - `predict` registra lo que HYBRID y EXTENDED **habrían** decidido, con
    el evaluador compartido.
  - `compare` cruza esas predicciones con la decisión editorial posterior
    (falsos positivos y negativos).
  - Las fichas sintéticas se excluyen de las métricas.
- **Ciclo diario del propietario** (solo lectura, motor comprobado en
  MANUAL y apagado): `bash ~/RadarRisas-backups/staging/shadow/shadow-day.sh`.
- **Ensayo con la copia de staging [C]:** 194 candidatas pendientes reales
  y **0** que se habrían publicado. Las únicas elegibles eran 10 fichas
  sintéticas, excluidas. Motivo: las candidatas reales de staging no tienen
  observaciones estructuradas ni verificación independiente vigente
  (`identidad_de_funcion`, `fuente_competente`…).

**Para empezar los 7 días con datos reales hacen falta dos piezas:**
1. **Escrituras en staging (autorización):**
   - `staging-discover-events.yml` con escritura en staging, para cargar
     las observaciones del descubrimiento real;
   - el verificador independiente (`verify-source-staging.yml`).
2. **Desarrollo:** un **verificador por lotes**. Hoy `verify-source-staging.yml`
   verifica **una** observación por ejecución, así que un día real
   necesitaría decenas de despachos. Es indispensable para el modo sombra y
   para la publicación automática del MVP.

### 6.4 Prioridad para el MVP

1. Verificador por lotes, con límites de dominio, tiempo y tamaño, y
   vigencia de 24 h.
2. Activar el modo sombra en staging (descubrimiento y verificación diarios)
   y empezar los 7 días.
3. Migración de sustitución de `013` y ajuste de HYBRID y EXTENDED, con
   ensayo en staging.
4. Consolidada productiva: revisión, ensayo con un respaldo de producción y
   autorización.
5. Activación gradual en producción (una fuente) solo si el modo sombra
   termina sin falsos positivos.
