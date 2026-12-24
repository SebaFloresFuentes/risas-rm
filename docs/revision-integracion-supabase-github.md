# Revisión: ¿puede algo aplicar migraciones automáticamente al fusionar un PR?

Fecha: 20-12-2026. Solo lectura y local; no se reconectó OAuth, no se leyeron tokens ni se cambió configuración remota. [C] comprobado, [I] no verificable desde aquí.

## Evidencia
| # | Hallazgo | Estado |
|---|---|---|
| 1 | Revisión del propietario: el panel de Supabase de producción muestra «No repository connected» (integración GitHub de Supabase **no conectada**) | [I] informado por el propietario; no verificable aquí (el conector de Supabase por OAuth está revocado y no se reconecta) |
| 2 | Ningún workflow ejecuta `supabase`, `psql`, `pg_dump`, `db push`, `migration up` ni `apply_migration` (los 6 archivos de `.github/workflows` revisados con búsqueda textual) | [C] |
| 3 | `package.json` no tiene scripts de migración ni de despliegue de base de datos; los scripts `automation:*` solo usan la API con el usuario técnico (rol sin DDL) | [C] |
| 4 | `vercel.json` solo desactiva despliegues de la rama `codex/fase2-p0`; no hay `buildCommand`, hooks ni integración con Supabase. Las integraciones del equipo en Vercel (consultadas por API de solo lectura) están vacías | [C] |
| 5 | `supabase/config.jsonc` es configuración de la CLI local; `supabase/.temp` está ignorado por git. No existe `supabase/branches`, ni archivos de Branching, ni Renovate/Dependabot que apliquen SQL | [C] |
| 6 | Los runbooks (`PRODUCTION_RUNBOOK.md`, `README.md`) prohíben `db push` desde el árbol de trabajo; la única aplicación prevista es manual con `prod-phase.sh` | [C] |
| 7 | La rama protegida `main` exige PR y no permite push forzado ni borrado (ruleset 30050179) | [C] |
| 8 | `supabase/migrations/` ya existe en `main` (6 archivos). La integración nativa de Supabase, **si** estuviera conectada, aplicaría ese directorio al fusionar | [C] estructura; la conexión: ver 1 |

## Conclusión
- **Vía automática confirmada:** ninguna. No hay workflow, script, hook ni integración de Vercel que aplique migraciones.
- **Única vía teórica:** la integración nativa de Supabase con GitHub (Branching / «deploy to production»). El panel indica que **no** está conectada, y sin esa conexión no puede actuar. Es una evidencia visual del propietario, no verificada por mí; tampoco puedo descartar una conexión por otra cuenta/organización [I].
- **Residuo [I]:** una GitHub App de Supabase instalada en el repositorio sin proyecto vinculado. No es verificable sin tocar la configuración de GitHub.

## Condición para cualquier PR a `main` (control del propietario, no automatizable por mí)
1. Antes del merge, el propietario confirma en GitHub → Settings → GitHub Apps / Webhooks del repositorio que no hay una app o webhook de Supabase (solo lectura) y repite la mirada al panel de Supabase («Integrations → GitHub»).
2. El código llega a `main` **después** de las fases de base de datos (los workflows integrados exigen el cerrojo, ver `ventana-produccion-22-12.md`).
3. Si alguna vez se conectara, las migraciones del PR deben ser **solo** las 6 ya aplicadas; las demás viven en `supabase/migrations/` de esta rama y la integración las vería. Por eso conviene que el PR a `main` lleve primero un cambio que no incluya aún `supabase/migrations/2026120*`/`202612200003`, o que se confirme la desconexión antes.
