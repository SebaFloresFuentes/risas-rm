# Informe 04 (16-12-2026) — Migración 20261213013840, riesgo de revocación y ensayo de E1 en copia local

Alcance: consultas de **solo lectura** en staging (Supabase MCP) y trabajo local en PostgreSQL aislado (Docker, `--network none`). Sin escrituras en staging/producción, sin commit/push/deploy/despachos, sin aplicar la migración D en staging. Rama `local/d5-identity-sync` (worktree `../risas-rm-d5sync`).

## Fase A — Migración `20261213013840` y diferencias de esquema
**Contenido original [C]** (leído de `supabase_migrations.schema_migrations.statements`; no es reconstrucción): una sola sentencia
`revoke execute on function public.radarrisas_set_automatic_publishing_config_v1(text, boolean, text, jsonb) from authenticated, anon, public;`
Nombre `revoke_direct_config_setter`, 2026-12-13 01:38:40 UTC, `created_by` = correo del propietario (aplicada por el propietario por una vía que registra versión por marca de tiempo, no desde un archivo del repositorio; por eso no existe en `supabase/migrations`). Copia local 0700: `~/RadarRisas-backups/staging/e1-rehearsal-20261216-120225/20261213013840_revoke_direct_config_setter.sql`. **No** se incorpora al repositorio ni se inventa equivalente.
- **Finalidad** (inferida del nombre y del contenido [I]): cerrar el acceso directo de roles de aplicación a la función que cambia la configuración del motor, dejando solo la ruta administrativa.
- **Efecto**: solo privilegios de EXECUTE de una función de configuración. No toca candidatas, vínculos, evidencias, B.3 ni D5. **Compatible** con R3b, B.3 y la alternativa D (D no usa esa función).
- `202612080101` (también fuera de la cadena): contenido **idéntico byte a byte** a `supabase/drafts/inferred_year_publication_rule.sql` (md5 coincide); es el motor con la regla de año inferido, aplicado en staging solo.
**Otras diferencias staging ↔ cadena local** (inventario por clase y por objeto, con huellas; cadena + 080101 + 20261213013840):
| Diferencia | Causa | Relevancia |
|---|---|---|
| Guardia B.3 (2 funciones, 2 disparadores, tabla `radarrisas_b3_synthetic_allowlist`, ACL) | Instalada por scripts `supabase/staging/c2_synthetic_*`, fuera del historial | Reconstruida para el ensayo; md5 de ambas funciones **idéntico** al de staging |
| Funciones `ingest_detected_candidate`, `radarrisas_publish_candidate_internal_v1` | La cadena local usa stubs de `production-base.sql`; staging tiene las reales | No tocan columnas de identidad (verificado en sus definiciones) |
| `radarrisas_queue_weak_identity_v1` | Solo un espacio final de línea | Ninguna |
| 5 políticas, 4 índices, 1 FK, ACL de `service_role` en 3 relaciones | Fixture `production-base.sql` incompleto | Ninguna para D; solo fidelidad del ensayo |
Se descartó comparar por md5 de `statements` (el CLI las parte por sentencia); la comparación válida fue por esquema efectivo. 51 migraciones registradas en staging = 49 del repositorio + 2 fuera de él.

**Veredicto A: sin incompatibilidades.**

## Fase B — Revocación de un vínculo tras sincronizar y asociar evidencias
Pruebas locales (`test-d5-identity-sync-revocation-local.mjs`, 13/13 fijan el comportamiento actual):
- **Sin evidencias asociadas**: la identidad se retira (columnas nulas), la ingesta v2 queda retenida (`revoked_link`) y una observación nueva queda `unmatched`. Correcto.
- **Con evidencias asociadas** (identidad conservada para no dejar la asociación huérfana): **riesgo confirmado** — la identidad revocada se sigue aceptando como vigente:
  | Uso | Resultado |
  |---|---|
  | Asociar observaciones nuevas | Sí (`inserted`) |
  | Clasificación `source_record` | Sí |
  | Ingesta v2 de esa identidad | `existing_candidate / source_record` (**evita** `revoked_link`: regresión de la protección D5 en este caso) |
  | Verificaciones | La verificación no mira el vínculo: pasa |
  | Elegibilidad / publicación | La identidad **no** es el obstáculo; con motor MANUAL/off la publicación queda `blocked` (`disabled`) y en el caso de prueba por otros requisitos editoriales |
- Distinción: **conservar evidencia histórica** (correcto, no se borra) frente a **aceptar una identidad revocada como vigente** (el defecto). Hoy el borrador no distingue: la fila de `event_candidate_identity_syncs` anota `link_revoked_at` pero ninguna función de lectura la consulta.
- **¿Bloquea E1?** No, si se mantiene aislado en modo sombra: hoy hay 0 vínculos revocados; revocar requiere acción administrativa explícita; el motor está MANUAL/off/sin fuentes, de modo que ninguna identidad puede publicar; la consulta de vigilancia (`syncs` con `link_revoked_at` no nulo y sin `rolled_back_at`) detecta el caso. Condiciones: (1) no revocar vínculos D5 durante E1/R4 sin revisión previa; (2) añadir la vigilancia a cada ciclo (esperado 0); (3) **corregir antes** de cualquier habilitación del motor o promoción: opciones, sin implementar: (a) bloquear la revocación mientras la identidad sincronizada tenga evidencias; (b) neutralizar la identidad revocada en resolutor/v2/evaluador. Requiere autorización y pruebas.

## Fase C — Ensayo de E1
**Respaldo.** Un `pg_dump` completo exige leer la contraseña del Llavero del propietario (`security find-generic-password`), operación sobre credenciales que no me corresponde sin autorización expresa; el último volcado completo es del 15-12 22:56 (anterior a D5) y no sirve. Alternativa por solo lectura: **exportación lógica parcial** (NO es un respaldo completo: sin roles globales, auth ni servicios gestionados) con las 12 tablas relevantes, en `~/RadarRisas-backups/staging/e1-rehearsal-20261216-120225/staging-readonly-export.json` (0700, sha256). Conteos iguales a staging: 356 candidatas, 1096 observaciones, 90 vínculos, 377 enlaces, 130 verificaciones, 43 eventos, 29 decisiones, 10 revisiones, 28 comerciales. El respaldo completo sigue pendiente (`d5-activation-check.sh before`, a ejecutar por el propietario).
**Preflight real en staging (solo lectura)** [C]: motor `MANUAL|false|{}`; B.3 `:O` ambos, md5 `257ed138…`/`7a07c77b…`; **90 elegibles, 0 anomalías**; 90 vínculos, 0 revocados, 0 con evidencias; 0 gemelas de URL heredada; pendientes 316, aprobadas 37, rechazadas 3; identidad en 177 candidatas; 29 decisiones, 43 eventos; sin tabla de sincronización. Huellas: no identitarios `757f3405…`, vínculos `807acb20…`, columnas de identidad `d0a0a777…`.
**Fidelidad de la copia**: las tres huellas de la copia restaurada son **idénticas** a las de staging.
**Ensayo sobre la copia** (`test-d5-identity-sync-e1-rehearsal-local.mjs`, 20/20):
- Migración: 90 sincronizadas, 0 anomalías; postcheck: 90 = vínculo, 0 decididas con identidad nueva, 0 duplicadas, 0 EXECUTE, 5 SECURITY DEFINER con search_path vacío, motor MANUAL, B.3 igual, decisiones 29 / eventos 43; huellas no identitarias y de vínculos iguales al preflight; esquema/seguridad igual; identidad en 267 (177 + 90).
- Reversión sin evidencias: 90 retiradas; identidad, no identitarios y vínculos vuelven exactamente a las huellas originales.
- Asociación con datos reales de la última ejecución (R3b, 237 observaciones): sin sincronizar `unmatched` 133 / con sincronización 53; **80 asociaciones nuevas** (las 80 esperadas); la migración sola no cambia la identidad de ninguna de las 316 pendientes; asociar sin verificar tampoco.
- Reversión con esas evidencias: `kept_with_evidence 80`, `rolled_back 10`, 0 asociaciones borradas, 0 candidatas con evidencias sin identidad.
- 0 decisiones/eventos nuevos; decididas idénticas.
**Repetición de las 99 comprobaciones**: 62/62 (E0) + 37/37 (E0.1) = **99/99**, más 13/13 (revocación) y 20/20 (ensayo): **132/132**.

## Criterios de aceptación
| Criterio | Estado |
|---|---|
| Sin incompatibilidades con `20261213013840` | Cumplido (A) |
| Sin colisiones de identidad | Cumplido (0 anomalías, 0 duplicadas) |
| Sin cambios en decididas | Cumplido |
| Sin modificar campos no identitarios | Cumplido (huella idéntica) |
| Sin nuevas decisiones/publicaciones | Cumplido |
| Permisos y protecciones intactos | Cumplido (huella de esquema; B.3; 0 EXECUTE) |
| Compatibilidad con R3b y B.3 | Cumplido (informe 03 + B.3 reconstruida y ensayada) |
| Reversión segura | Cumplido, con la salvedad de evidencias asociadas |
| Motor MANUAL/off/sin fuentes | Cumplido (staging real y copia) |
| Riesgo de revocación evaluado | Evaluado; no bloquea E1 en modo sombra bajo condiciones |

## Riesgos residuales
1. Revocación con evidencias (arriba): requiere condiciones operativas ahora y corrección antes de habilitar el motor.
2. Respaldo completo pendiente (credencial del Llavero); la exportación parcial no lo sustituye. Se mantiene el volcado del 15-12 solo como referencia anterior a D5.
3. El ensayo usa el fixture de producción-base y una reconstrucción de B.3 (md5 verificado); no replica roles globales ni servicios gestionados.
4. `applied_by` nulo si el backfill corre como propietario; sin efecto de seguridad.
5. Beneficio acotado (0 elegibles por categoría; 49 ambiguas).

## Recomendación final
**Apta para solicitar E1**, sin aplicarla: preflight real 90/0 coincide con el ensayo, la copia es fiel y la reversión es segura. Antes de E1: (1) el propietario ejecuta el respaldo completo y la restauración aislada (`d5-activation-check.sh before`); (2) repetir el preflight en el momento de aplicar y exigir las mismas huellas; (3) aceptar las condiciones operativas sobre revocación; (4) decidir si se implementa antes de E1 la protección de revocación (recomendada, pequeña, con pruebas) o se difiere hasta antes de habilitar el motor. No se recomienda ninguna promoción a producción.

Archivos: `supabase/drafts/d5-identity-sync/` (migración, reversión, `e1/`), pruebas en `scripts/dev/`, parche `docs/informes-2026-12-16/04-d5-identity-sync-e1-prep.patch`.
