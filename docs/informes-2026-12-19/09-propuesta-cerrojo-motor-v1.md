# Propuesta mínima: protección del motor para v1.0 (solo diseño; nada implementado)

Objetivo: que el motor no pueda salir de `MANUAL|false|{}` en v1.0 por error o abuso de un administrador, sin tocar la aprobación editorial manual. La restricción visual no basta: el cerrojo efectivo vive en la base de datos.

## Componentes
1. **Panel (`/admin/control`)**: controles de modo, activación y fuentes deshabilitados con aviso "bloqueado en v1.0"; se conservan diagnóstico y parada de emergencia. Solo capa de usabilidad.
2. **Cerrojo en base de datos** (migración nueva, incremental y no destructiva; NO se modifica la consolidada):
   - tabla `private.radarrisas_engine_lock_v1` (fila única, `released boolean default false`, `release_ref text`), sin privilegios para roles de API ni `radarrisas_automation`;
   - trigger BEFORE INSERT/UPDATE en `public.automatic_publishing_config` (SECURITY INVOKER, `search_path=''`) que, con el cerrojo cerrado, rechaza con `engine_locked_v1` cualquier fila con modo ≠ MANUAL, enabled = true o fuentes ≠ `{}`; también bloquea DELETE/TRUNCATE de la config y de su historial;
   - el RPC administrativo de configuración sigue permitiendo escrituras que dejen `MANUAL|false|{}` (p. ej. parada de emergencia), de modo que la aprobación editorial manual (`publish_event_candidate_reviewed_v1`) y la ingesta autorizada no cambian;
   - nadie con rol de API puede liberar el cerrojo: solo una migración autorizada.
3. **Comprobación automática**: script de solo lectura (`scripts/check-engine-locked.mjs`) que lee la config con el principal técnico existente y exige `MANUAL|false|{}`, cerrojo cerrado y revisión esperada. Se ejecuta (a) al final de cada despliegue y (b) como primer paso de `coordinate` en `discover-events.yml`/`verify-commercial.yml` y variantes staging.
4. **Alerta y detención segura**: ante desviación o falta de lectura, el paso falla cerrado, los jobs posteriores no corren, se envía fallo a Healthchecks y se registra el motivo; sin reintentos que escriban. No cambia secretos ni la variable `RADARRISAS_WRITE_ENABLED` (decisión del propietario).
5. **Desbloqueo versionado para v1.1**: documento `docs/desbloqueo-motor-v1_1.md` con checklist (aprobación expresa del propietario, paridad y pruebas transaccionales, respaldo previo, migración `…_engine_unlock_v1_1.sql` con `released=true` y `release_ref`, rollback que vuelve a cerrar, verificación posterior). Sin ese procedimiento el cerrojo no se abre.

## Pruebas previstas
- Administrador intenta activar (modo, enabled, fuentes), por RPC y por UPDATE directo: rechazo `engine_locked_v1`; no admin y anon: 42501; `radarrisas_automation`/verificador: sin acceso a config.
- Parada de emergencia y diagnóstico siguen funcionando; la aprobación manual de candidatas sigue idéntica (paridad con el comportamiento actual).
- Intento concurrente de activación mientras se aprueba una candidata: sin interbloqueo ni cambio.
- DELETE/TRUNCATE y alteración del historial rechazados; segunda aplicación rechazada; reversión devuelve el estado previo.
- Script de comprobación: pasa con MANUAL|false|{}; falla cerrado con modo distinto, cerrojo abierto, revisión inesperada y error de lectura; prueba de contrato en workflow-separation.
- Ensayo local sobre la copia restaurada y luego staging (autorizado aparte) antes de producción.

## Alcance, impacto y calendario
- Alcance: 1 migración, 1 script, cambios en 4 workflows (paso inicial), panel (deshabilitar controles), 2 documentos y pruebas. No toca consolidada, `production-migrations.json` ni el control de promoción real.
- Esfuerzo estimado: 1,5–2 días (diseño ya hecho; 0,5 d migración+pruebas SQL, 0,5 d script+workflows, 0,5 d panel, 0,5 d ensayo y revisión). Va tras la validación de C y antes de la promoción: entra en la ruta del 28-12 solo si D5 y la preparación de producción avanzan en paralelo; riesgo de calendario **medio**, sin afectar la fecha si se aprueba el 21-12.
- Se declara como dependencia de la promoción: aplicar el cerrojo en el mismo paquete que la consolidada (vía migración posterior a ella).
