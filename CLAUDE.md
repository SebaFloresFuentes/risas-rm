# RadarRisas — instrucciones permanentes para Claude

@AGENTS.md

Las reglas de dominio y seguridad de `AGENTS.md` siguen vigentes. Este archivo
añade reglas de trabajo; no las sustituye ni las relaja.

## Fuente de estado

- `STATUS.md` es la referencia única del estado actual (entornos, migraciones,
  bloqueos, C.2). Prevalece sobre las notas de estado de `AGENTS.md`,
  `C2_TASKS.md` y `FASE2_PROGRESS.md`, que se conservan como antecedentes
  históricos: no se borran ni se siguen ampliando.
- Al cambiar el estado real, actualizar `STATUS.md` en el mismo commit.
- Etiquetar afirmaciones: **[C]** comprobado en esta sesión/repositorio,
  **[I]** informado (por Codex, documentos o terceros) y pendiente de
  verificación. Una prueba local aislada nunca equivale a una ejecución
  integral en el entorno objetivo.

## Acciones que requieren autorización explícita del propietario

Push, merge, cualquier cambio en `main`, migraciones o escrituras en staging o
producción, ejecución de workflows remotos, cambios en Vercel o GitHub,
habilitar el motor de publicación o fuentes, y cualquier operación sobre
credenciales o secretos (lectura, rotación, revocación). Nunca leer ni mostrar
valores de `.env*`, secretos, tokens ni dumps.

## Supabase

- El directorio `supabase/` local está enlazado a **producción**
  (`jfvvawackvodlvhrcndl`). Staging es `stckxqupsgcaifpwpshv`. Usar siempre
  `--project-ref` explícito; nunca `supabase db push`.
- Migraciones incrementales y no destructivas, compatibles con `sold_out`.
- Separar migraciones productivas de las exclusivas de staging: el conjunto
  productivo está en `supabase/production-migrations.json`; ninguna migración
  de la rama se asume aplicable a producción sin decisión documentada.
- No usar parches DDL por sustitución de texto sobre definiciones de funciones
  en migraciones productivas. Los borradores de `supabase/drafts/` son solo
  para staging/local.
- La publicación automática con año inferido permanece bloqueada
  (`202612010013`) hasta su validación integral. No retirar protecciones de
  seguridad por considerarlas redundantes sin una decisión documentada.

## Workflows

- `discover-events.yml` y `verify-commercial.yml` son de **producción**:
  mismos cron, secretos y variable `RADARRISAS_WRITE_ENABLED` que `main`.
  Las variantes `staging-*.yml` son solo manuales, sin cron y fijadas a staging.
- Excepción autorizada (2026-12-05): `staging-discover-events.yml` tiene un
  disparador `push` limitado a `codex/fase2-p0` y a su propia ruta, solo para
  que GitHub registre el workflow y permita despacharlo sin estar en `main`.
  Todos sus jobs exigen `github.event_name == 'workflow_dispatch'`: el push no
  ejecuta pasos, no lee secretos, no solicita aprobaciones ni escribe. No
  extender esta excepción a otros workflows ni relajar esas condiciones; lo
  garantiza una prueba de `workflow-separation.test.mjs`.
- `scripts/tests/workflow-separation.test.mjs` debe pasar siempre.
- Antes de proponer cualquier promoción a `main`/producción, ejecutar
  `node scripts/check-production-promotion.mjs` y resolver lo que informe.

## Forma de trabajo

- Entregables funcionales completos antes que componentes parciales;
  reutilizar código existente; señalar sobreingeniería; no reescribir el
  proyecto sin justificación técnica imprescindible.
- Objetivo: lanzamiento público en diciembre de 2026 con publicación
  automática como funcionalidad prioritaria (aprobación manual solo como
  contingencia), priorizando seguridad, estabilidad y calidad visual.
- Validación mínima de cada cambio: `npm test`, `npm run lint`,
  `npx tsc --noEmit`, `npm run build` (Webpack) y `actionlint` si cambian
  workflows.
- El incidente OAuth permanece abierto hasta confirmación expresa del
  propietario.
- Responder en español.
