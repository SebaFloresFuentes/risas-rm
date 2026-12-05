# RadarRisas — estado vigente

Referencia única del estado actual. `AGENTS.md` (reglas permanentes),
`C2_TASKS.md` y `FASE2_PROGRESS.md` (bitácoras históricas) se conservan como
antecedentes; ante una discrepancia de estado prevalece este archivo.

Leyenda: **[C]** comprobado en el repositorio local · **[I]** informado por
Codex o documentos, pendiente de verificación en el entorno remoto.

Última actualización: 2026-12-05.

## Git

- [C] Rama de trabajo `codex/fase2-p0`; rama por defecto del remoto: `main`
  (`4f86624`, igual en local y remoto).
- [C] Antes de este bloque: HEAD `addf87f` (posterior al `65fbfc7` del último
  informe de Codex), 41 commits sin push respecto de `origin/codex/fase2-p0`
  (`7086ca3`) y 76 por delante de `main`.
- [C] Respaldos locales verificados en `~/RadarRisas-backups/git/<timestamp>/risas-rm.bundle`
  (el inicial, `20261205-194856`, previo a este bloque)
  (directorio 0700, archivo 0600, SHA-256 en `risas-rm.bundle.sha256`). Contiene
  todas las ramas y tags locales; verificado con `git bundle verify` y un clon de
  prueba. Escaneo previo del historial completo sin secretos reales (solo
  referencias `env(...)`, valores de prueba y la contraseña de un PostgreSQL
  Docker desechable); ningún archivo hoy ignorado fue versionado. Rutas y hashes
  exactos: informe del bloque 1.

## Entornos

| Entorno | Estado |
| --- | --- |
| Producción `jfvvawackvodlvhrcndl` | [I] Código de `main`; migraciones hasta `202611250005`; automatización activa desde 2026-11-26 (descubrimiento diario, verificación comercial 1–3 h) con `RADARRISAS_WRITE_ENABLED=true`; candidatos `pending` con aprobación manual. Ninguna publicación automática. |
| Staging `stckxqupsgcaifpwpshv` | [I] Migraciones 001–013 de diciembre aplicadas (009–013 el 2026-12-05 con `verify-full`); guardia sintética con allowlist vacía (también bloquea aprobaciones manuales en staging); motor MANUAL, apagado, sin fuentes; 240 candidatas, 39 eventos. Contraseña PostgreSQL rotada y verificada. |
| Fuente sintética | [I] `https://radarrisas-c2-synthetic.vercel.app/` (Vercel Drop, sin Git ni variables). |
| Local | [C] 151 pruebas unitarias, ESLint, `tsc --noEmit`, build Webpack y actionlint 1.7.12 sin errores (2026-12-05). |

## Workflows [C]

| Archivo | Entorno | Disparo |
| --- | --- | --- |
| `discover-events.yml` | Producción | cron `17 12 * * *` + manual; job limitado a `main` |
| `verify-commercial.yml` | Producción | cron `41 */3 * * *` y `13 * * * *` + manual; job limitado a `main` |
| `staging-discover-events.yml` | Staging | solo manual en `codex/fase2-p0`; bloqueos C.2 intactos |
| `staging-verify-commercial.yml` | Staging | solo manual en `codex/fase2-p0` |
| `verify-source-staging.yml`, `c2-isolated-local.yml` | Staging / local | solo `codex/fase2-p0` |

Los productivos son idénticos a `main` salvo el paso que falla cerrado si
`NEXT_PUBLIC_SUPABASE_URL` no es el proyecto de producción y la condición
`github.ref == 'refs/heads/main'` (el cron siempre usa la rama por defecto; la
condición impide ejecutar código de otra rama con secretos productivos).
`scripts/tests/workflow-separation.test.mjs` protege esta separación.

## Promoción a producción: BLOQUEADA [C]

`node scripts/check-production-promotion.mjs` (análisis estático local) informa
52 objetos que el código de la rama necesita y que no existen en las
migraciones productivas declaradas en `supabase/production-migrations.json`:
RPC de ingesta por identidad de origen e historial (`radarrisas_ingest_source_candidate_v1`,
`radarrisas_classify_candidate_history_v1..v3`, `radarrisas_ingest_incomplete_candidate_v1`,
`radarrisas_queue_weak_identity_v1`), publicación revisada
(`publish_event_candidate_reviewed_v1`), revisión de identidad débil, centro de
control y sus tablas/columnas. Control: el mismo análisis sobre `main` da
COMPATIBLE. Fusionar la rama sin promover antes esas migraciones rompería la
ingesta y el panel en producción.

## Clasificación de migraciones (propuesta; requiere decisión antes de promover)

Ninguna migración de la rama se asume aplicable a producción.

| Grupo | Migraciones | Propuesta |
| --- | --- | --- |
| Aplicadas en producción [I] | baseline `202611240000`, `202611250001`–`005` | — |
| Identidad, historial, revisión y publicación revisada | `202611260001`–`202611270018` | Candidatas a producción: las requiere el código actual de ingesta y del panel |
| Evidencia, controles y verificación | `202611300001`–`005` | Candidatas a producción si se promueve la publicación automática |
| Motor y evaluador | `202612010001`–`004` | Por decidir: AGENTS.md declara 001 no aprobada para producción |
| Recuperación de emergencia de staging | `202612010005`, `006` | Exclusivas de staging (no repetir); producción necesitaría una secuencia consolidada |
| Centro de control y conflictos | `202612010007`, `008` | Por decidir (necesarias para `/admin/control`) |
| C.2: asociación, publicación vinculada, reconciliación, bloqueo de inferidas | `202612010009`–`013` | Por decidir; 013 obligatoria si se habilita el motor |
| Borradores `supabase/drafts/*` y guardias `supabase/tests/database/staging-*` | — | Exclusivos de staging/local; nunca en producción |

## C.2 — publicación automática

| Componente | Estado |
| --- | --- |
| Observaciones, asociación, verificador independiente, motor, auditoría, reconciliación | [C] Código y pruebas unitarias; [I] RPC 009–013 instaladas en staging |
| Cadena sintética con HTTPS real | [C] Código de `addf87f`; [I] ejecutada en PostgreSQL local con autenticación y RPC simuladas (`--isolated-local`). **No es una prueba integral.** El informe de Codex de `65fbfc7` era anterior a ese commit |
| Workflow → Supabase staging → motor → auditoría | Pendiente: escrituras bloqueadas (`RADARRISAS_C2_REMOTE_WRITES_BLOCKED=true`, job verificador `&& false`, `throw` en el coordinador) |
| Recuperación entre runners | Pendiente: checkpoint local al runner; borradores `c2_recover_*` sin instalar |
| Año inferido | Bloqueado por `202612010013` (decisión vigente) |
| Aislamiento de Vercel Preview | Pendiente: [I] Preview comparte URL/anon key de producción |

## Contradicciones documentales resueltas

- `AGENTS.md` indica staging hasta 008; `C2_TASKS.md` (posterior) registra
  009–013 aplicadas el 2026-12-05 → vigente: 009–013 aplicadas [I].
- El último párrafo de `FASE2_PROGRESS.md` dice que 013 "NO está aplicada":
  la bitácora no está en orden cronológico; ese párrafo es anterior a la
  aplicación registrada en la misma bitácora y en `C2_TASKS.md`.
- `README.md` ("nunca se publican automáticamente") describe correctamente
  producción hoy; la publicación automática solo existe en staging, apagada.
- Último commit: `addf87f`, no `65fbfc7`.

## Seguridad

- Incidente OAuth **abierto**: posible exposición de un token GitHub de la
  aplicación OAuth Supabase y datos de sesión del dashboard (2026-12-04); no
  revocado por decisión del propietario; no usar credenciales asociadas.
- Primer respaldo de staging hecho sin `verify-full` [I]; riesgo documentado,
  contraseña posteriormente rotada.
- Pendientes heredados: actualizar acciones afectadas por la deprecación de
  Node 20 (producción usa `@v4`), evaluar protección de contraseñas filtradas,
  consolidar políticas de actualización de candidatos.

## Próximos bloques (no autorizados todavía)

1. Cierre de C.2 en staging: ruta sintética remota explícita, recuperación entre
   runners basada en la BD, una ejecución integral del workflow y restauración a
   MANUAL/apagado.
2. Aislamiento de Vercel Preview.
3. Promoción a producción: decidir la clasificación de migraciones, respaldo,
   verificación del historial real, aplicación por lotes, comprobador en verde,
   merge a `main` con workflows separados.
4. Activación de publicación automática (HYBRID) para fuentes con fecha
   explícita y lanzamiento público en diciembre; la aprobación manual queda solo
   como contingencia.
