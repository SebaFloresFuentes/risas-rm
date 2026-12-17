# Informe 03 (16-12-2026) — E0.1: compatibilidad R3b, B.3, possible_match, simulación ampliada, reversión y preparación de E1

Alcance: solo local (PostgreSQL 17 aislado en Docker, `--network none`) y consultas de **solo lectura** en staging. Sin commit, push, despacho, migración aplicada, integración de ramas ni cambios en extractores. Trabajo en `local/d5-identity-sync` (worktree `../risas-rm-d5sync`, sin commit). R3b usado en su worktree limpio, commit exacto `542e148`, sin modificarlo.

## Resultado global [C]
- `scripts/dev/test-d5-identity-sync-local.mjs`: **62/62** (E0, repetido tras los cambios de este informe).
- `scripts/dev/test-d5-identity-sync-e01-local.mjs` (nuevo): **37/37**.

## 1. Compatibilidad con R3b (código exacto de 542e148, `applySync` real con un adaptador RPC hacia el PostgreSQL local)
| Aspecto | Resultado |
|---|---|
| Clasificación de resultados | `existing_candidate` pertenece a «processed» en `classifyRpcResult`; R3b nunca lee `identity` (solo `status`/`reason`). Sin cambio de clase. |
| Contadores y artefactos | `outcome`, `exit`, `summary` (planned/completed/retained/errors), retenidas y errores **idénticos** antes y después de sincronizar. Cambia solo, por registro, `result.identity` (`linked`→`source_record`) y `historyClassification` (`shared_url`→`same_source_record`). |
| Retenciones preventivas | La retención R3 (clave de una candidata + URL de otra) sigue `ambiguous_legacy_candidates`; sin vínculo, sin columnas, sin registro de sincronización. |
| Idempotencia | 2.ª y 3.ª pasada posteriores idénticas; sin candidatas, vínculos ni decisiones nuevas. |
| Registro/asociación de observaciones y verificación independiente | Probado con datos reales copiados (apartado 4); sin asociación cruzada. |
| Evaluación del motor | No cambia (apartado 4). |
Conclusión: sin cambios requeridos en R3b. Aviso: cualquier análisis futuro que cuente `identity=linked` (p. ej. informes) debe aceptar también `source_record`; no se encontró ningún consumidor en el código de R3b.

## 2. Guardia B.3 y motor (staging, solo lectura) [C]
- Motor `MANUAL`, `enabled=false`, `authorized_sources={}`, revisión 54, política `a2-v1`; 29 decisiones históricas (sin cambio).
- B.3: `radarrisas_b3_guard_candidate_approval` es `BEFORE UPDATE OF review_status, published_event_id`; `radarrisas_b3_guard_event_insert` es `BEFORE INSERT` en `events`. Definiciones `SECURITY DEFINER`, `search_path=''`, md5 `257ed138…` / `7a07c77b…` (registradas como referencia del preflight). La aprobación solo se permite para el inventario sintético `qa-sandbox-*`.
- Compatibilidad: la sincronización actualiza únicamente `source_namespace/source_record_id/source_event_date/source_event_time` y solo en candidatas pendientes; **no** dispara B.3 (no toca `review_status` ni `published_event_id`) y no puede aprobar ni publicar. Sí dispara `event_candidates_guard_legacy_url` (`UPDATE OF … source_namespace, source_record_id`): probado localmente; el backfill pasa porque la guardia solo bloquea cuando la candidata queda sin identidad.
- Estado: 90 vínculos activos, 0 revocados, **90 elegibles para backfill**, 0 evidencias asociadas a esas candidatas, 316 pendientes, tabla de sincronización ausente. Últimas migraciones: `20261213013840, 202612080101, 202612070004` (la primera no está en el repositorio; no examinada, riesgo anotado).
- No se hizo ninguna escritura para probar la guardia.

## 3. `possible_match` para otra función del mismo producto
- **Causa**: `radarrisas_classify_candidate_history_v3` devuelve `possible_match` cuando existe una candidata con el mismo `(namespace, source_record_id)` pero otra fecha/hora y no hay coincidencia exacta. Antes de sincronizar la candidata heredada no tenía columnas, así que el mismo caso caía en `reused_url`. Es el mismo caso lógico con otra etiqueta; ambas están en `allowed` de `source-history-gate.mjs`.
- Pruebas de regresión (R3b real): antes `inserted/…/reused_url` ×3, después `inserted/…/possible_match` ×3; `outcome=ok`, 0 retenidas/errores. Se inserta **una candidata nueva por función** con su propia identidad; las originales no cambian (sin sobrescritura ni fusión); índice único sin duplicados; 0 aprobadas/eventos. Dos observaciones del mismo producto con fechas distintas se asocian cada una solo a la candidata de su función (0 asociaciones cruzadas).
- Resultado: no puede causar asociación incorrecta, fusión, sobrescritura, aprobación automática ni publicaciones duplicadas.

## 4. Simulación ampliada (copias locales autorizadas: instantánea de solo lectura del 15-12 y 237 observaciones R3b; sin filas sintéticas QA)
**Reproducido**: 316-pendientes del staging cargadas localmente; 90 vínculos; 237 observaciones registradas; **80 asociables, 45 sin candidata**, y las 80 son **49 ambiguas + 31 unknown** (idéntico a staging). Antes: Comedy Pass 121 y Ticketplus 6 `unmatched` (los 125 de staging + las 2 retenidas). Después: 80 observaciones asociadas (75 Comedy Pass + 5 Ticketplus); `unmatched` 47 (45 + 2 retenidas).
- Asociar sin verificar no cambia la identidad de ninguna de las 316 pendientes. Con verificación cambian solo 31 candidatas de las 80 (`unknown`→`source_record`); las 49 ambiguas siguen ambiguas; ninguna fuera de las 80.
- Evaluador informativo (HYBRID): sin asociación 79 review / 1 blocked; tras asociar+verificar con la evidencia observada 79 review / 1 blocked; **0 elegibles**. El contrafactual con categoría confirmada tampoco produce elegibles porque el fixture no incluye evidencia de año explícita (en el informe 01 el techo era 20 con año explícito y categoría confirmada, e independiente de esta migración: la sincronización solo habilita la asociación, no los requisitos).
- Campos no identitarios de candidatas, decisiones (0 nuevas) y eventos (0) sin cambio.
**Limitaciones**: observado en staging = cifras de 80/45/49/31, 90 vínculos y 125 unmatched; simulado = los 10 vínculos sin observación (elegidos arbitrariamente), las verificaciones (fixture, no del verificador real) y el evaluador sobre datos de la instantánea del 15-12 (no el estado vivo de hoy).

## 5. Reversión y trazabilidad
Hallazgo importante: la versión E0 del borrador **podía retirar la identidad de una candidata con evidencias ya asociadas**, dejando la asociación apoyada en una identidad inexistente. Corregido en el borrador:
- La reversión y la retirada por revocación **conservan** la identidad si existe cualquier `event_evidence_links` para la candidata (`kept_with_evidence`), nunca borran asociaciones ni verificaciones.
- Si la guardia de URL heredada impide retirar la identidad (otra candidata comparte URL/fecha/hora), se conserva e informa (`kept_legacy_guard`) en lugar de abortar la reversión.
- Probado con los datos reales: tras asociar+verificar 80, la reversión conserva las 80 (`kept_with_evidence: 80`), 1 decidida después de sincronizar se conserva (`kept: 1`), las 9 restantes sin evidencias se retiran (algunas pueden conservarse por la guardia de URL), 0 asociaciones/verificaciones borradas, 0 candidatas con evidencias sin identidad, identidades de las 80 sin cambio.
- Revocar un vínculo con evidencias asociadas: el vínculo queda revocado, la identidad se conserva y queda anotada (`link_revoked_at`) para revisión manual → **riesgo residual** (el resolutor aún asociaría por columnas).
- Candidata decidida después de sincronizar: se conserva su identidad y estado.

## 6. Preparación de E1 (no ejecutada)
`supabase/drafts/d5-identity-sync/e1/`: `PROCEDIMIENTO.md` (respaldo, restauración aislada, preflight, ensayo en copia, aplicación transaccional, comprobaciones, reversión, criterios R4), `preflight.sql` y `postcheck.sql` de solo lectura (probados localmente sobre la simulación: 90 elegibles/0 anomalías antes; huellas idénticas después).

## Cambios al borrador respecto a E0
`withdraw` y `rollback` no retiran identidad con evidencias asociadas; `rollback` tolera la guardia de URL heredada; nuevas claves de informe `kept_with_evidence`, `kept_legacy_guard`. Parche: `docs/informes-2026-12-16/03-d5-identity-sync-e01.patch` (todo el borrador, pruebas y procedimiento).

## Riesgos residuales
1. Revocación de vínculo con evidencias deja identidad activa (revisión manual).
2. La migración staging `20261213013840` no está en el repositorio ni se revisó: si toca candidatas o evidencias, el ensayo en copia restaurada (paso 3 de E1) es obligatorio.
3. `identity` `linked`→`source_record` y notas `Historia:` distintas en candidatas nuevas (cosmético, sin efecto lógico).
4. Beneficio acotado: 0 elegibles por categoría; 49 ambiguas permanecen; 1 caso `possible_match` ya existente cambia de etiqueta.
5. Datos simulados parcialmente (apartado 4); el preflight real de staging es el control definitivo.
6. `applied_by` nulo cuando el backfill corre como propietario.

## Recomendación
**Listos para solicitar E1**, sujeto a su autorización expresa y a ejecutarlo usted con los pasos 1-3 (respaldo, preflight, ensayo en copia restaurada) antes de tocar staging. No se recomienda promover a producción (D5 ni la sincronización existen allí). Siguiente decisión: ¿autoriza la preparación definitiva de E1 (pasos 1–3 de solo lectura/copia) o prefiere revisar antes la migración `20261213013840`?
