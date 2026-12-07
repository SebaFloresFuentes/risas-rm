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
