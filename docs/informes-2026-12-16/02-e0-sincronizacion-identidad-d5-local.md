# Informe 02 (16-12-2026) — E0 alternativa D: sincronización de identidad D5 (solo local)

Alcance: validación **solo local** (PostgreSQL 17 aislado en Docker, `--network none`, datos sintéticos). No se tocó staging ni producción, no hay commit, push, despacho ni migración activa. El borrador está en `supabase/drafts/d5-identity-sync/` (rama local `local/d5-identity-sync`, worktree `../risas-rm-d5sync`, base `542e148`), fuera de `supabase/migrations/`.

## Resultado [C]
`node scripts/dev/test-d5-identity-sync-local.mjs` → **62 comprobaciones, 0 fallos**. Línea base previa: el harness existente de `202612070002` sigue en "ok" sobre la cadena completa (46 migraciones base).

## Qué hace el borrador
- **Tabla `event_candidate_identity_syncs`** (append-only, RLS, lectura solo admin, sin escritura para ningún rol; ni el propietario puede borrar/reescribir): registra, por candidata, las cuatro columnas aplicadas, el vínculo, el origen (`backfill`/`trigger`) y la reversión.
- **Backfill atómico** (`private.radarrisas_backfill_identity_columns_v1`): completa solo candidatas `pending`, sin evento publicado y con las 4 columnas nulas, desde vínculos activos. Con `apply=false` solo informa. **Cualquier anomalía aborta todo sin aplicar nada** (otra identidad previa, varios vínculos activos, función distinta de la del vínculo, colisión).
- **Disparador AFTER INSERT** en los vínculos: misma transacción que el vínculo; si no puede sincronizar, la transacción completa (incluido el vínculo) se deshace. Candidata decidida: se vincula (comportamiento D5) y **no** se sincroniza.
- **Revocación de un vínculo**: retira la identidad solo si sigue intacta y la candidata sigue pendiente; si no, conserva y anota.
- **Reversión** (`rollback.sql`): detiene el disparador y devuelve a nulo solo lo intacto y pendiente; conserva decididas y ediciones posteriores; el registro se mantiene como evidencia.
- Seguridad: 5 funciones `SECURITY DEFINER`, `search_path=''`, `EXECUTE` revocado a public/anon/authenticated/service_role/automation/verifier; mismo cerrojo advisory que la ingesta v1/v2.
- **No modifica** RPC v2, resolutor, evaluador, publicación, reglas de categoría ni competencias de fuente.

## Pruebas obligatorias → resultado
| Prueba | Resultado |
|---|---|
| Estado de 90 vínculos (83 CP + 7 T+, sin columnas) + 2 decididas | Reproducido; backfill 90 sincronizadas, 2 omitidas, 0 anomalías |
| Identidades preexistentes / colisiones / función distinta / ambigüedad | Disparador y backfill rechazan; backfill aborta sin cambios |
| Candidatas decididas | Columnas y estado intactos (aprobada, rechazada) |
| Repetición idempotente | 0 sincronizadas, 90 ya sincronizadas; reaplicar la migración falla cerrada |
| Vínculos futuros | Columnas en la misma transacción; fallo posterior deshace todo (0/0/0) |
| Concurrencia | 2 ingestas del mismo vínculo → 1 vínculo/1 registro; backfill×2 + ingesta → sin duplicados ni bloqueos |
| Reversión | 91 retiradas, 1 conservada (decidida); edición posterior conservada; vínculos D5 intactos |
| Retenciones R3 | Análogo de Comedy Pass 1198088/1202948 sigue `ambiguous_legacy_candidates` antes y después; sin vínculo, sin columnas, sin registro |
| Protecciones D5 | `different_source_identity`, `revoked_link`, guardia de URL heredada, inmutabilidad: intactas |
| Sin decisiones/publicaciones nuevas | Decisiones y eventos idénticos; motor MANUAL/off/sin fuentes |
| Permisos/RLS/políticas/disparadores/restricciones/índices preexistentes | Huella idéntica antes/después |
| Compatibilidad con funciones que leen columnas | Resolutor asocia las sincronizadas (inserted), `unmatched` sin candidata, repetición `existing`; evaluador pasa de `unknown` a `source_record` **solo** con asociación + verificación; una no sincronizada con el mismo id no mejora |

## Antes / después (local)
- Vínculos: 92 → 92 (hash idéntico). Columnas de identidad: 0 → 90 pendientes (decididas 0). Campos no identitarios de todas las candidatas: hash idéntico.
- Resolutor (muestra sintética de 3 observaciones): 2 asociadas, 1 `unmatched`. Las cifras de staging (80 asociables / 45 sin candidata / 2 retenidas) vienen del informe 01 [C, staging] y **no** se reprodujeron aquí con volumen real; la correspondencia de mecanismo sí está probada.
- Elegibilidad: sin cambio por esta migración. Del informe 01: 0 elegibles hasta que haya evidencia de categoría (`categoria_comedia` falla 80/80); techo S4 ≈ 20 de 291 pendientes. Esta migración **no mejora confianza editorial ni autoriza publicación**.

## Cambios de comportamiento documentados
1. Repetir la ingesta v2 de un vínculo sincronizado devuelve `existing_candidate` con identidad `source_record` (antes `linked`). Revisar `apply-sync`/R3b antes de E1 (R3b clasifica por `status`/`reason`, no se espera efecto, pero hay que confirmarlo con su prueba).
2. Con columnas presentes, v2 paso 1 coincide por columnas y la retención `different_source_identity` es más estricta; el clasificador de historial v1 puede dar `possible_match` para otra función del mismo producto (1 caso hoy).
3. La guardia B.3 **no existe en la cadena local** (solo staging): no verificable aquí; en E1 se comprueba con consulta de solo lectura.

## Riesgos residuales
- Prueba con volumen sintético; el estado real de staging puede diferir (re-comprobar con solo lectura justo antes de E1).
- `auth.uid()` queda nulo en `applied_by` cuando el backfill se ejecuta por el propietario de la migración.
- Si se promueve a producción, debe reflejarse en `supabase/consolidated/…` solo en esa decisión; hoy producción no tiene D5.
- El resolutor asociará 80 observaciones, pero 49 de esas candidatas seguirán `ambiguous` por heurística editorial: el beneficio práctico es acotado.

## Criterios de aceptación para E1 (staging, requiere autorización y ejecución del propietario)
Respaldo + restauración aislada; `apply=false` con 0 anomalías y 90 elegibles exactos; aplicación única; verificación posterior (huella de campos no identitarios, 0 decididas modificadas, 0 colisiones, constraints iguales); ciclo R4 en modo sombra sin cambios en `ok_with_warnings`, retenciones R3 y `shadow-verify`.

Archivos: `supabase/drafts/d5-identity-sync/{migration,rollback}.sql`, `scripts/dev/test-d5-identity-sync-local.mjs`, parche `02-d5-identity-sync.patch`.
