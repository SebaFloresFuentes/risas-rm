# Addendum de preparación de producción v1.0 — verificación de 202612200003 y decisiones del 20-12

Complementa `docs/procedimiento-aplicacion-produccion-v1.md`. Todo es local o de solo lectura; **nada se ejecutó en producción ni en staging**.
Etiquetas: **[C]** comprobado en esta sesión; **[I]** informado, sin verificar aquí.

## 1. Migración de seguridad 202612200003

### 1.1 Aclaración: «dos» frente a «tres» funciones con `service_role` [C]
Mi informe anterior hablaba de tres funciones y el borrador de dos en un comentario. Lo que hay es esto:

| Función | ACL en producción hoy (lectura 20-12) | ACL tras la cadena v1.0 sin 200003 | Qué hace 200003 |
|---|---|---|---|
| `radarrisas_ingest_candidate_v1(jsonb)` | postgres, radarrisas_automation | **igual** | no-op |
| `radarrisas_apply_commercial_observation_v1(jsonb)` | postgres, radarrisas_automation | **igual** | no-op |
| `radarrisas_sync_event_sold_out_compatibility_v1()` | postgres | **igual** | no-op |
| `radarrisas_set_automatic_publishing_config_v1(...)` | (no existe aún) | postgres, **authenticated** | retira `authenticated` |

**Corrección de mi hallazgo anterior:** el supuesto «la consolidada deja `service_role` en tres funciones» era un **artefacto de mi restauración local**
(`pg_dump` solo escribe los GRANT/REVOKE que difieren del estado base; al restaurar bajo privilegios por defecto que conceden a `service_role`,
reaparecía un grant que producción ya había revocado con 202611250003). Corregido en `prod-restore-local.sh`: la copia local en P0 ya tiene exactamente
la ACL de producción (comprobado contra la lectura en vivo) y, con ella, la cadena **no** añade `service_role` a esas tres funciones. Verificado por las
comprobaciones H3 y H3a del ensayo.

Consecuencia: la única modificación real de 200003 es **una función** (la RPC directa). Las otras tres revocaciones quedan como refuerzo idempotente y su
reversión ya no las vuelve a conceder (hacerlo ampliaría permisos respecto de un estado que nunca existió en producción). Si prefiere una migración mínima,
puedo eliminarlas: **decisión suya** (no cambio el diseño sin su indicación).

**Lección para la recuperación:** restaurar un respaldo en un proyecto gestionado nuevo puede reintroducir grants a `service_role` por los privilegios por
defecto; tras cualquier restauración hay que comparar la ACL de funciones con el inventario de producción (ahora lo hace `postcheck`).

### 1.2 Inventario exacto de permisos [C]
Fuente: ensayo local sobre la copia restaurada del respaldo del 19-12 (inventario de las funciones de `public` y `private`; 8 antes de la consolidada,
63 después; la lectura en vivo de producción coincide en las 5 funciones consultadas).

Antes (producción / P0) → después de la cadena completa v1.0 con 200003:

| Función | Antes | Después |
|---|---|---|
| `archive_expired_events()` | postgres, service_role (INVOKER) | postgres, service_role (DEFINER) |
| `ingest_detected_candidate(jsonb)` | authenticated, postgres, service_role | igual |
| `publish_event_candidate(uuid)` | authenticated, postgres, service_role | authenticated, postgres (efecto de la consolidada) |
| `radarrisas_ingest_candidate_v1(jsonb)` | postgres, radarrisas_automation | igual |
| `radarrisas_apply_commercial_observation_v1(jsonb)` | postgres, radarrisas_automation | igual |
| `radarrisas_sync_event_sold_out_compatibility_v1()` | postgres | igual |
| `radarrisas_admin_update_config_v1(...)` | — | authenticated, postgres |
| `radarrisas_set_automatic_publishing_config_v1(...)` | — | **postgres** (antes de 200003: authenticated, postgres) |

Diferencia entre «antes de 200003» y «después»: **exactamente una línea** (la última). Archivos de inventario completos (63 funciones) generados por el
ensayo con `DUMP_INV=<prefijo>`. Ninguna función `radarrisas_*` concede EXECUTE a `anon` ni a `PUBLIC`.

### 1.3 Identidades de los flujos de producción [C]
- `discover-events.yml` y `verify-commercial.yml` inician sesión con el **usuario técnico** (secretos `SUPABASE_AUTOMATION_EMAIL/PASSWORD`) y
  **exigen** que el JWT traiga `role = radarrisas_automation`; abortan si es otro. Ninguno de los dos usa `service_role` (no figura ningún secreto de
  `service_role` en ellos; los scripts con `service_role` son comprobaciones manuales de staging).
- Superficie de RPC alcanzable desde los flujos productivos y el sitio en la rama (según `check-production-promotion.mjs`): `ingest_detected_candidate`,
  `radarrisas_ingest_candidate_v1`, `radarrisas_ingest_incomplete_candidate_v1`, `radarrisas_ingest_source_candidate_v1/v2`,
  `radarrisas_apply_commercial_observation_v1`, `radarrisas_classify_candidate_history_v2/v3`, `radarrisas_queue_weak_identity_v1`,
  `radarrisas_archive_expired_events_v1`, `radarrisas_archive_finished_performances_v2`, `radarrisas_engine_lock_status_v1` y las administrativas.
  Las de automatización conservan EXECUTE para `radarrisas_automation` antes y después de 200003 (inventario; H4, H9).
- La administración usa `authenticated` con la RPC administrativa (`radarrisas_admin_update_config_v1`, SECURITY DEFINER), que llama internamente a la RPC
  directa con los privilegios del propietario: **no necesita** EXECUTE de `authenticated` sobre la directa (comprobado: H7).
- El verificador independiente (`radarrisas_verifier`) y sus funciones no cambian.

### 1.4 Comprobaciones de 200003 (ensayo local) [C]
| Pedida | Resultado | Comprobación |
|---|---|---|
| No interrumpe operaciones legítimas | automatización conserva ingesta/observación (la llamada con carga vacía falla por validación, no por permisos); administrador conserva la RPC administrativa y la publicación | H4, H7, H9 |
| `authenticated` no elude PT409 | administrador, no administrador y `anon` reciben «permission denied» en la RPC directa; la administrativa rechaza una revisión obsoleta con PT409 | H0 (antes: la directa SÍ pasaba sin revisión), H6, H8 |
| Capacidades legítimas | inventario: solo se retira un grant | H1, H2, H4, H5 |
| `service_role` no ejecuta el motor | permission denied | H10 |
| Reversión | el inventario vuelve exacto al de antes de 200003 y los datos no cambian | H12 |
| Sin cambios de datos | huella (md5 por tabla de `public`) y configuración del motor idénticas antes/después | H11, H12 |

H0 es el control negativo del ensayo: demuestra que sin 200003 un administrador puede modificar la configuración **sin** la comprobación de revisión.

## 2. Registro de migraciones y control de promoción

**Convención aprobada:** en `supabase_migrations.schema_migrations` se registran solo cinco versiones: `202612080001` (la consolidada, como una unidad),
`202612190001`, `202612200001`, `202612200002`, `202612200003`. Las migraciones absorbidas **no** se registran.

Recuento real del repositorio [C]: `supabase/migrations/` contiene **54** archivos = 6 ya aplicadas en producción + **45 absorbidas** por la consolidada
(39 con efecto neto y 6 omitidas por ser parches por sustitución o recuperaciones de efecto nulo: 202612010002, 0003, 0004, 0005, 0006 y 0013) + 3
independientes (190001, 200001, 200002). **No reproduzco la cifra de 52** declarables que menciona: no la obtengo con este árbol (54 − 6 = 48 pendientes; 45 + 3).
200003 es un borrador fuera de `supabase/migrations/` (sería el archivo 55º si se promueve).

**Reconciliación propuesta (no implementada):**
1. `production-migrations.json` mantiene `applied` solo con lo realmente registrado. Se añade un bloque `consolidations` con: `registryVersion`, ruta y
   SHA-256 de la consolidada, lista de absorbidas y lista de omitidas con su motivo.
2. El control trata una absorbida como «cubierta» únicamente si (a) la consolidada figura en el registro real de producción y (b) existe evidencia
   del criterio (f) de que la consolidada y su postcheck se ejecutaron. Si no, sigue «faltante».
3. No se declara ninguna aplicación individual inexistente; la huella SHA-256 de la consolidada evita que cambie su contenido sin que el control lo note.
4. 202612080101 (año inferido) y 202612010013 siguen bloqueadas y fuera.

## 3. Postcheck de producción: política bloqueante
- Falla (y no sigue) ante cualquier divergencia de **seguridad, permisos, integridad, migraciones, cerrojo o funcionamiento**.
- Paridad de catálogo contra `prod-expected-catalogue.txt`: en producción se comparan **todas** las líneas, incluidas las `hosted|…`.
- **Diferencias propias del entorno gestionado:** la primera ejecución real puede mostrar diferencias en `hosted|tables_acl`, `hosted|default_acl_postgres`,
  `hosted|schema_privs` y `hosted|roles_attrs`. Cada una se **identifica y se justifica por separado** en un acta (qué línea, valor esperado/real, causa,
  quién decide). **El catálogo esperado nunca se regenera automáticamente** para aceptar una divergencia: cambiarlo exige una confirmación, revisada por el
  propietario, en un commit propio. El script no tiene ninguna orden de «actualizar esperado».
- Único descarte automático: la comprobación «A2b validada (marca)», propia de staging (ver el documento principal), porque no existe en producción.

## 4. Calendario del archivado real (lectura autorizada de solo lectura, 20-12 09:31 Santiago) [C]
Próximos eventos no archivados en producción y umbral de elegibilidad (inicio + 120 min, America/Santiago; la regla es `<= ahora`):

| Evento (Santiago) | Umbral de elegibilidad | Con cron nuevo `*/15` | Con cron heredado `5 * * * *` (regla `event_date < hoy`) |
|---|---|---|---|
| 22-12-2026 21:00 | 22-12 23:00 | 22-12 ≈ 23:00–23:15 | 23-12 00:05 |
| 29-12-2026 21:00 | 29-12 23:00 | 29-12 ≈ 23:00–23:15 | 30-12 00:05 |
| 30-12-2026 20:30 | 30-12 22:30 | 30-12 ≈ 22:30–22:45 | 31-12 00:05 |
| 13-01-2027 20:30 | 13-01 22:30 | ≈ 22:30–22:45 | 14-01 00:05 |

**No adelanto la migración para observar el 22-12.** Consecuencia para el calendario (para su decisión):
- El primer evento posible *después* de aplicar según el plan sería el **29-12 21:00**: el criterio (e) quedaría observado **la noche del 29-12**, es decir
  **después** del 28-12.
- Por tanto el lanzamiento del 28-12 solo es compatible con (e) si se acepta que (e) se complete tras el lanzamiento con v1.0 ya en producción, o si se
  mueve el lanzamiento a ≥ 30-12. Como (e) y (f) son obligatorios, **no estimo viable el 28-12 sin una de esas dos decisiones suyas**; sigue como objetivo condicionado.
- La migración del archivado debe estar aplicada **antes de las ≈ 22:30 del 29-12** (mejor con margen, p. ej. 27–28-12) para que el job `*/15` archive el evento.

## 5. Criterio (f): `production-promotion-gates.json` — propuesta revisada (no implementar)
Un SHA-256 de un informe no demuestra por sí solo que las condiciones se cumplan. La evidencia debe estar **vinculada** y **separada por momento**:

**Estructura propuesta** (archivo versionado, una entrada por compuerta, con campos obligatorios): `projectRef` (`jfvvawackvodlvhrcndl`), `commit`
(SHA del árbol que se aplicó), `migrationSet` (versiones + SHA-256 de cada archivo, incluida la consolidada), `checks` (nombre → resultado), `evidence`
(SHA-256 del informe **y** de la salida del postcheck), `verifiedAt` (UTC) y `expiresAt`.

**Condiciones previas al despliegue** (las puede cumplir y comprobar el control *antes* de promover; no dependen de producción posterior):
1. el conjunto de migraciones y sus SHA-256 coinciden con el árbol; 2. el manifiesto de procedimiento y sus entradas coinciden; 3. ensayo local en verde
sobre un respaldo de producción de ≤ N días; 4. el postcheck esperado está fijado (catálogo esperado con hash); 5. respaldo verificado (estructura, hash,
restauración ensayada); 6. autorización del propietario por fase.

**Condiciones posteriores** (solo existen tras aplicar; **no** deben ser requisito para poder aplicar, para evitar la circularidad):
(e) archivado real observado, (f2) postcheck real de producción con paridad. Estas condiciones **no bloquean la aplicación de las migraciones** sino la
**declaración de «COMPATIBLE»** y el lanzamiento público; el control mostraría «aplicado, pendiente de verificación posterior».

**Anti-circularidad:** el control tendría dos salidas distintas — «apto para aplicar» (solo condiciones previas) y «apto para promover/lanzar»
(previas + posteriores). Así se puede desplegar para luego ejecutar la comprobación obligatoria. La evidencia posterior caduca (24 h iniciales, igual
que las verificaciones) y se invalida si cambia el commit, el conjunto de migraciones o el proyecto. **Límite honesto:** un archivo en el repositorio
sigue siendo una aserción del operador; solo la lectura directa de producción por el propietario la sostiene. El SHA-256 es una comprobación de
integridad, no una prueba de veracidad.

## 6. Respaldo no obsoleto por escrituras concurrentes (reforzado el 20-12, tarde) [C]
Riesgo: entre el respaldo y la migración, los flujos pueden escribir, y restaurar ese respaldo perdería datos posteriores (AGENTS.md prohíbe borrar
historial comercial). **Ya no se confía en la ventana horaria ni en la ausencia de flujos de GitHub** (siguen como defensa adicional, pero no como garantía;
tampoco ven el cron de la base de datos). La exclusión la dan el bloqueo y la comparación, **dentro de la transacción**:
1. `lock table events, event_candidates, event_commercial_observations, events_archive in share row exclusive mode` (bloquea a los escritores, permite leer)
   con `lock_timeout` de 5 s: si hay una escritura en curso, la fase **falla** sin cambios.
2. **Solo después** del bloqueo se recalculan 7 huellas de CONTENIDO (no recuentos): `fp_events_editorial`, `fp_events_commercial` (precio, sold_out,
   disponibilidad, fuente, evidencia, intentos y verificación de cada evento), `fp_events_archive_state`, `fp_candidates`, `fp_events_archive`,
   `fp_commercial_content` (las 14 columnas de cada observación) y `fp_commercial_rows`. Si alguna difiere de la del respaldo, la transacción aborta.
3. Las sentencias de la guarda son **textualmente** las del preflight (la prueba A10 lo exige): no puede divergir lo que se respalda de lo que se compara.
4. Antes de la transacción, el respaldo debe tener ≤ 1 h y huellas **estrictas** idénticas a producción (incluye contenido comercial).
**Pruebas negativas (todas rechazan, sin cambiar ningún recuento):** modificar un campo comercial de `events` (precio, `sold_out`, evidencia de
disponibilidad); modificar una observación existente (error, precio); modificar una candidata; alterar el archivado; insertar una observación; un escritor
con una fila bloqueada durante la guarda y durante una fase real (falla por `lock_timeout`).
**Recuperación sin perder lo posterior al respaldo** (fase de solo lectura `delta-export` + SQL generado, probada en local): (1) congelar escritores,
(2) exportar el delta de la producción dañada, (3) restaurar el respaldo, (4) aplicar el delta: inserta las observaciones nuevas (`on conflict do nothing`,
nunca sobrescribe historial), repone las columnas comerciales de `events` por id y reajusta la secuencia; informa con `review|…` las observaciones existentes
con contenido distinto y los eventos o candidatas que no existen tras restaurar (cambios editoriales posteriores: reingreso manual, no se recrean solos),
(5) comparar las huellas. Verificado: tras reaplicar, las huellas comerciales coinciden con las de antes de restaurar. Nada se borra en ningún paso.
**Protección de tablas de fases posteriores:** la guarda ya no usa una lista fija. Bloquea **todas** las tablas base de `public` y `private` presentes en ese
momento y compara `fp_all_tables` (contenido completo de cada una); una tabla creada o modificada tras el respaldo aborta (probado con una tabla nueva). Las 4 tablas
críticas además tienen huella propia por columnas.
**Cierre de la recuperación (fase `delta-verify`, solo lectura, antes de reanudar escrituras):** declara `recuperacion|COMPLETA` únicamente si el delta se aplicó
entero, no quedan líneas `review|…` y las 5 huellas coinciden con las anotadas por `delta-export`. Si no, `recuperacion|INCOMPLETA|<motivos>` con salida ≠ 0 y el aviso
de no reanudar `RADARRISAS_WRITE_ENABLED` sin decisión escrita del propietario sobre cada pendiente. Una discrepancia editorial pendiente **impide declarar recuperación completa**.
El procedimiento no borra ni sobrescribe: observaciones solo se insertan (`on conflict do nothing`) y las alteradas/ausentes se listan.
**Limitaciones residuales:** (1) ediciones editoriales posteriores al respaldo no se recrean (reingreso manual); (2) las filas de tablas ajenas a las 4 críticas
solo se detectan por la huella global, no se reponen por delta; (3) durante la transacción los escritores esperan o fallan por `lock_timeout` (diseño); (4) las
huellas son de integridad, no de autenticidad.

## 7. Roles frente a credenciales en los respaldos [C]
- El respaldo de roles se hace con `pg_dumpall --roles-only --no-role-passwords`: guarda **definiciones** (atributos, pertenencias, configuración) y
  **no** contraseñas ni hashes de roles de base de datos.
- **Pero** el volcado del esquema `auth` incluye `auth.users`, con **hashes de contraseña** (incluido el del usuario técnico) y otros datos personales.
  Por eso los respaldos son material sensible: directorio `0700` en disco externo, nunca en el repositorio, ni en la nube, ni en el chat.
- No contienen: claves JWT/API, secretos de GitHub/Vercel/Cloudflare, configuración del panel de Auth, SMTP, Storage ni Edge Functions (ver §2 del
  documento principal). Una restauración en un proyecto nuevo exige recrear esas credenciales a mano y rotar las contraseñas.

## 8. Decisiones que siguen requiriendo su autorización
1. 200003: ¿se conservan las tres revocaciones idempotentes o se reduce a una función?
2. Fecha de aplicación y qué hacer con el criterio (e) dado el calendario (§4): lanzar el 28-12 con (e) pendiente tras el lanzamiento, o mover.
3. Quién aprueba el acta de diferencias gestionadas del primer postcheck (§3).
4. Cada fase de escritura remota, el respaldo nuevo, y la modificación de `production-migrations.json`, del control de promoción (f), de AGENTS.md y del ROADMAP.
5. Push, PR, merge, dispatch, despliegues, Cloudflare: sin autorizar.
