# Línea B — archivado automático (migración 202612070003), análisis y pruebas locales (19-12-2026)

Solo local: PostgreSQL 17 aislado en Docker `--network none`; sin consultas a Supabase, sin escrituras remotas, sin tocar `production-migrations.json`. Las pruebas nuevas están **sin commit** en el worktree `~/Desktop/risas-rm-archivado` (rama `local/archivado-automatico`, base `7c7c6ca`). Etiquetas: [C] comprobado, [I] informado.

## 1. Qué hacen las migraciones [C]
- **202612070003**: crea `radarrisas_archive_finished_performances_v2()` (SECURITY DEFINER, `search_path=''`). Exige claim `role=radarrisas_automation` (42501 si no). Marca `archived_at=now(), updated_at=now()` donde `archived_at is null` y `(event_date+event_time) AT TIME ZONE 'America/Santiago' + 120 min <= now()`; con hora nula, 00:00 del día siguiente. Margen fijo (no parametrizable). EXECUTE solo para `radarrisas_automation`. Aditiva (`create function`, sin `or replace`: no se puede reaplicar).
- **202612070004**: crea `radarrisas_public_event_v1(slug)` (STABLE, SECURITY DEFINER): una ficha **verificada**, archivada o no, con columnas públicas limitadas; EXECUTE solo `anon`/`authenticated`. Es lo que permite que la URL de una función archivada muestre «Función finalizada» en vez de 404. Independiente de 0003 (solo necesita `events.archived_at`); sin ella el sitio devuelve 404 para archivadas (degradación segura: `loadPublicEventSummary` ya la tolera).
- Dependencias: `events.archived_at`, rol `radarrisas_automation`, `auth.jwt()`. Todas existen en la cadena productiva declarada (202611240000–202611250005). No requiere `pg_cron` ni extensiones.
- Diferencia staging/producción [C por cadena local, I por estado real]: producción tiene solo v1 (`radarrisas_archive_expired_events_v1`, `event_date < hoy` Santiago) y la heredada `archive_expired_events()` (migración 202611250005). v2/ficha pública: staging/local; ninguna en `production-migrations.json` (6/51 declaradas).

## 2. Hallazgo de seguridad operativa (decisión pendiente) [C + I]
El trabajo `pg_cron` `radarrisas-archive-expired-events` (horario, 5 * * * * según el fixture de respaldo; **existencia y comando reales en producción = [I]**, sin verificar por falta de autorización de consulta) llama a la **v1 heredada**, no a la v2. Aunque se promueva la v2:
- la v1 archiva toda función con `event_date < hoy`; una función de las 23:30 queda archivada a las 00:05, **a los 35 min de iniciar** (probado: v1=true, v2=false a las 00:05). La regla acordada (120 min) no se cumpliría en funciones nocturnas mientras el cron siga con v1;
- la v2 no puede invocarse desde `pg_cron` tal cual: exige el claim JWT, que en cron es nulo (fallaría con 42501).
Opciones: (a) migración productiva que reprograme el cron para llamar a una variante sin claim, no expuesta a roles de API (nueva función interna o `cron.alter_job`), versionando además el trabajo; (b) retirar el cron y dejar que el verificador comercial (`apply-commercial-sync`, cada 3 h; usa v2 con respaldo a v1) archive — pero entonces debe deshabilitarse el cron v1 y el archivado dependería de GitHub; (c) aceptar el desfase nocturno. Recomendación [I]: (a). Requiere decisión tuya y migración nueva (no se creó).

## 3. Interacción con el sitio [C]
- Cartelera, `/locales`, relacionados y sitemap ya filtran en la aplicación con `activePerformances` (120 min, Santiago), independiente de la base: una función finalizada desaparece aunque la base aún no la haya archivado; la ficha muestra «Función finalizada», sin botón de compra (`!finished`) y `noindex`.
- El archivado de base añade: RLS anónima deja de ver la fila, y la ficha pública pasa por la RPC 0004.
- Contraste base↔sitio: con el mismo instante, `isPerformanceFinished` coincide con la decisión de la base en 8 casos de precisión de minuto (futuro, 119, 120, 121, ahora…); los casos con segundos/microsegundos solo prueban la base (los datos reales tienen minutos).

## 4. Pruebas locales [C]
Existentes (`scripts/test-archive-finished-local.mjs`, cadenas producción y staging): pasan (SQL, aditividad —las funciones previas no cambian—, 9 casos DST coinciden con el helper del sitio, reaplicación rechazada).
Nuevas (`supabase/tests/database/archive-finished-boundaries.sql` + `scripts/test-archive-boundaries-local.mjs`, 2 cadenas × TZ del servidor UTC y America/Santiago = 4 ejecuciones, todas OK):
| Caso | Resultado |
|---|---|
| futuro (+3 h) | no se archiva |
| recién iniciado | no |
| 119 min; 119 min 59 s; 120 min − 1 µs | no |
| 120 min exactos (`<=`); +1 µs; 121 min; 5 h; 3 días | se archivan |
| finalizada no verificada | se archiva (sigue oculta al público) |
| ya archivada | conserva su `archived_at` y `updated_at` |
| sin hora (defensivo; columna NOT NULL) | ayer: se archiva; hoy/mañana: no |
| ejecución repetida | 0 filas (idempotente) |
| 4 sesiones simultáneas, 400 funciones | cada una archivada una vez (suma 400), sin errores ni cambios ajenos |
| archivada que cambia de fecha al futuro | **no se reactiva** (el archivado es de un sentido) |
| finalizada reprogramada al futuro antes de archivarse | no se archiva |
| sin hora movida al pasado | se archiva en la siguiente pasada |
| borrado/copia | 0 borrados, `events_archive` sin cambios |
| campos ajenos | huella de todas las columnas salvo `archived_at/updated_at` idéntica; `updated_at` de no archivadas intacto |
| `ticket_url`, `sold_out`, editoriales | conservados (no se desactiva ni borra el enlace: se oculta por RLS/UI) |
| anon / authenticated / service_role | sin EXECUTE; sin reactivación; rol sin claim → 42501 |
| ficha pública | solo verificadas, columnas limitadas, slug nulo/largo/inexistente → vacío |
`npm test` en el worktree: 483/483 (base 7c7c6ca sin C). Lint de las pruebas nuevas: 0.
Pendiente de probar [I]: el comportamiento real de `pg_cron` y del cron actual de producción (no hay `pg_cron` en el contenedor `postgres:17-alpine`; el fixture de respaldo lo simula).

## 5. Promoción a producción (plan, NO ejecutado) [I]
Estado de `check-production-promotion.mjs`: BLOQUEADA (74 elementos faltan; 0003/0004 no los agravan ni los resuelven; no dependen de las demás migraciones pendientes, ni al revés). `production-migrations.json` no se modificó.
1. Decisión sobre el cron (§2) y, si es (a), migración nueva validada localmente.
2. Respaldo integral restaurable **actualizado** (procedimiento de `docs/respaldo-produccion.md`, `0700`, recuentos y huella editorial) y comprobación de restauración.
3. Ensayo: restaurar el respaldo en PostgreSQL aislado y aplicar 0003/0004 (+cron) con la batería de §4; ensayo en staging solo con tu autorización (0003/0004 ya están en staging según STATUS).
4. Ventana: aplicar 0004 y 0003 con `--project-ref jfvvawackvodlvhrcndl` explícito (nunca `db push`), una a una, con tu autorización; incorporar a `production-migrations.json` en el mismo commit.
5. Post-verificación: RPC anónima rechazada; v2 ejecutada una vez por la automatización con recuento previsto; 0 borrados; huella editorial intacta; cartelera y sitemap sin las finalizadas; ficha archivada responde 200 con «Función finalizada».
6. Reversión: sin borrados ni reactivaciones, el efecto es un `archived_at` que solo un administrador puede limpiar manualmente por SQL con respaldo; el sitio sigue ocultando por la regla de la aplicación. Retirar las funciones es `drop function` (aditivas) con autorización; el verificador comercial vuelve solo a v1 (PGRST202).
**Bloqueantes reales:** decisión del cron (§2). **Pendientes de decisión:** (1) opción a/b/c del cron; (2) autorizar consulta de solo lectura del cron real de producción; (3) cuándo respaldar/ensayar; (4) si commitear las pruebas nuevas (ahora sin commit).
