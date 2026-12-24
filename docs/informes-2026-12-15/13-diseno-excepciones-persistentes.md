# Diseño técnico: excepciones editoriales persistentes (SOLO DISEÑO; sin código ni migraciones)

## 1. Problema
Una excepción documentada (p. ej. EX-001, EX-002) no tiene efecto técnico: el 26-11 nueve candidatas se aprobaron en 85 s sin ninguna barrera. Se necesita un mecanismo en la base de datos, auditable, que bloquee la publicación mientras la excepción esté activa, sin frenar a las funciones sin excepción.

## 2. Modelo de datos (staging primero; borrador en `supabase/drafts/`)
**`editorial_exceptions`** (una fila por excepción)
- `id uuid pk`, `status` (`active | resolved | revoked`), `kind` (`url_date_conflict | url_time_conflict | identity_doubt | other`), `reason text not null`.
- Identidad de la función afectada (no solo la candidata): `provider`, `canonical_url` (normalizada con el helper compartido), `source_record_id` (nullable), `event_date`/`event_time` (nullable), `candidate_id` (nullable, FK blanda), `match_mode` (`record | url_and_date | url`).
- `created_by uuid`, `created_at`, `created_evidence jsonb not null` (URL, captura de texto, fecha de consulta).
- `resolved_by`, `resolved_at`, `resolution_evidence jsonb`, `resolution_note` — obligatorios al pasar a `resolved`.
**`editorial_exception_events`** (historial append-only)
- `id`, `exception_id`, `action` (`created | evidence_added | resolved | revoked | reopened | match_detected | approval_blocked`), `actor_id` (de `auth.uid()`), `actor_kind` (`admin | system`), `at timestamptz default now()`, `payload jsonb`.
- Trigger que prohíbe `UPDATE`/`DELETE`/`TRUNCATE`: el historial no se edita.
Índices: único parcial `(provider, canonical_url, coalesce(source_record_id,''), coalesce(event_date,'0001-01-01')) where status='active'`; consulta de bloqueo O(1).

## 3. Bloqueo de publicación (fail-closed, misma transacción)
- Función `radarrisas_exception_active_for(candidate)` (STABLE, SECURITY DEFINER, `search_path` fijo): coincide por `source_record_id` si existe; si no, por `provider + URL canónica + fecha` (`url_and_date`); `url` solo si el administrador lo elige al crear. Devuelve ids de excepciones activas.
- Se invoca desde las **mismas guardas que ya existen** (`radarrisas_b3_guard_candidate_approval`, `radarrisas_b3_guard_event_insert`, y las RPC de aprobación/publicación): si hay coincidencia → error con código propio (`PT42x`), `approval_blocked` en el historial y nada se publica. Con el motor automático, la misma función es condición dura (fail-closed ante cualquier error).
- Serialización: el mismo `pg_advisory_xact_lock` que usa el control de duplicados, para que una excepción creada y una aprobación concurrente no se crucen.
- Ninguna acción automática borra, despublica o fusiona. Un evento ya publicado que coincida con una excepción nueva solo se marca para revisión.
- Sin excepciones activas, el camino es idéntico al actual: **no se exige aprobación manual adicional** (una consulta indexada vacía).

## 4. Nueva detección de la misma función
- La coincidencia se evalúa **al aprobar/publicar**, no solo al crearla: una candidata nueva, reinsertada, con otra hora o con título cambiado que comparta registro de fuente (o URL canónica + fecha) sigue bloqueada.
- Al ingerir, un hook registra `match_detected` y marca la candidata para el panel (observación, sin cambiar su estado).
- Los vínculos de identidad por función de D5 (`source_record_id`) refuerzan la coincidencia; la URL sola nunca prueba identidad, pero para **bloquear** se usa de forma conservadora y el administrador resuelve falsos positivos con evidencia.

## 5. Panel administrativo
- Nueva sección en `/admin`: lista (activas / resueltas), botón «Marcar excepción» desde una candidata, formulario de resolución con evidencia obligatoria (URL y texto) y confirmación.
- Solo mediante RPC (`radarrisas_admin_create_exception_v1`, `…resolve_…`, `…revoke_…`, `…reopen_…`) que exigen `admin_users` (patrón de las RPC actuales), rechazadas para `anon`; la revisión de stale/`PT409` igual que la edición administrativa.
- Rol técnico (`radarrisas_automation`/verificador): solo puede **leer** coincidencias y escribir `match_detected`; nunca crear, resolver ni revocar.

## 6. Auditoría
- Cada acción guarda quién (`auth.uid()` + `actor_kind`), cuándo (`now()` del servidor), qué y la evidencia. La fila principal se actualiza con el estado vigente; el historial es la fuente de verdad.
- Retroactivo: las aprobaciones anteriores no tienen actor y no se reescriben; EX-001/EX-002 se sembrarían con `created_by = null`, `kind = 'documentary_import'` y referencia a `docs/excepciones-editoriales.md`.

## 7. Compatibilidad y despliegue
- Migraciones incrementales y no destructivas; no toca `sold_out`; añade tablas y funciones, no altera columnas existentes. Primero staging/local; producción solo con decisión documentada, `check-production-promotion.mjs` y respaldo previo.
- Costo USD 0 (SQL puro, sin servicios nuevos).

## 8. Pruebas previstas (en Docker local y luego staging)
Bloqueo de aprobación manual y de inserción en `events`; aprobaciones concurrentes con creación de excepción; nueva detección con otra hora/título; resolución con y sin evidencia; historial inmutable; permisos (anon, authenticated no admin, técnico); candidatas sin excepción no cambian de comportamiento (paridad con el flujo actual); fail-closed ante error de la función; paridad con el motor automático y apagado.

## 9. Riesgos y alternativas
- Falsos positivos por URL reutilizada (caso San Ignacio): mitigado con `url_and_date` y resolución con evidencia.
- Exceso de bloqueo si el administrador crea excepciones amplias: `match_mode = url` solo bajo confirmación explícita.
- Alternativas descartadas: nota en `editorial_notes` (sin efecto técnico), lista en código (se salta con SQL/otro canal).

## 10. Pendiente de decisión
Aprobar este diseño y el orden: (1) borrador en `supabase/drafts/` y pruebas locales; (2) staging; (3) panel; (4) decisión de producción. No se ha escrito ningún código.
