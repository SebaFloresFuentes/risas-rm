# Etapa E: validación funcional en staging con funciones sintéticas

Preparada el 2026-12-07 y ensayada en PostgreSQL 17 aislado (copia
restaurada de staging con E aplicada) [C].

- Parte 1: lista para ejecutar en staging; requiere autorización expresa.
- Parte 2: escribe en staging; requiere su propia autorización.

**No** se ejecuta `staging-verify-commercial.yml` con escritura y **no** se
archiva ninguna función preexistente.

Scripts en `~/RadarRisas-backups/staging/e-scripts/`; sumas en
`e-scripts.sha256`.

## Parte 1: funcional, en una transacción que siempre se revierte

```bash
RADARRISAS_E_SYNTH_AUTHORIZED=staging-e-synthetic-rollback bash ~/RadarRisas-backups/staging/e-scripts/e-synthetic-validate.sh
```

**Funcionamiento:**
- Las fichas entran por candidatas `qa-sandbox-e-*` y la allowlist de B.3.
  La guarda B.3 se respeta, no se desactiva.
- Se invoca la función **real** `radarrisas_archive_finished_performances_v2()`
  como `radarrisas_automation`.
- Todo se revierte, y la huella de staging antes y después debe ser
  idéntica.

| Caso | Hora de inicio (Santiago) | Esperado |
|---|---|---|
| Función futura | ahora + 3 días | activa |
| Recién iniciada | ahora − 5 min | activa |
| Dentro del margen | ahora − 118/119 min | activa |
| Debe archivarse | ahora − 121 min | archivada |
| Cruza la medianoche | ayer 23:59 | archivada desde las 01:59 de hoy |
| Hoy 23:59 | hoy 23:59 | activa |

**Además comprueba:**
- **Idempotencia:** la segunda llamada archiva 0.
- **URL histórica:** `radarrisas_public_event_v1` devuelve las archivadas a
  `anon`.
- **Cartelera activa:** excluye las archivadas por RLS y muestra las
  activas.
- **Reactivación:** denegada a `anon`, `authenticated` y
  `radarrisas_automation`.
- **Campos editoriales y comerciales:** no cambian.
- **Al terminar:** 0 sintéticas, 0 candidatas y allowlist vacía.

**Ensayo local [C]:** `e-synthetic-rehearsal-20261207-145322`, con los 6
casos correctos y la huella igual.

## Parte 2: fichas persistentes para la revisión visual y el panel

```bash
RADARRISAS_E_VISUAL_AUTHORIZED=staging-e-visual-fixtures bash ~/RadarRisas-backups/staging/e-scripts/e-synthetic-visual.sh apply
# … revisión visual y del panel …
RADARRISAS_E_VISUAL_AUTHORIZED=staging-e-visual-fixtures bash ~/RadarRisas-backups/staging/e-scripts/e-synthetic-visual.sh cleanup
```

**`apply`:**
- Hace antes un respaldo `pg_dump` con sha256.
- Guardas: 51 migraciones, motor MANUAL/apagado/sin fuentes, 013 activa y
  allowlist vacía.
- Aborta **si existe alguna función preexistente vencida**, porque la v2 la
  archivaría.
- Crea 3 fichas:
  - `proxima` (+5 días);
  - `en_margen` (−100 min: activa, y pasa a «Función finalizada» en la
    interfaz a los 20 min sin archivarse);
  - `archivada` (−180 min, archivada por la v2 real).
- Vacía la allowlist en la misma transacción.

**`cleanup`:**
- Oculta las 3 fichas (`verified=false`, archivadas).
- Rechaza sus candidatas con una nota.
- No borra nada, con el mismo criterio que el evento sintético de C.2.

**Comprobaciones de ambos modos:**
- las filas preexistentes de `events` y `event_candidates` son idénticas,
  por hash;
- en la huella solo cambian `events` y `event_candidates`.

**Ensayo local [C]:** `e-visual-rehearsal-20261207-145519` (`apply` y
`cleanup` correctos). Casos negativos:
- una segunda aplicación aborta;
- con una función preexistente vencida aborta sin archivar nada
  (`e-visual-rehearsal-negative-*`).

### Revisión visual (entre `apply` y `cleanup`)

El propietario arranca la aplicación local contra staging en su terminal,
con la URL y la clave publicable de **staging** exportadas desde su propia
fuente, nunca en el chat:

```bash
NEXT_PUBLIC_SUPABASE_URL=… NEXT_PUBLIC_SUPABASE_ANON_KEY=… npx next dev -p 3200
```

Claude revisa `http://localhost:3200` en escritorio y en móvil (375 px):

| Ficha | Esperado |
|---|---|
| `/eventos/published-e5e10000000040008000000000000001` (próxima) | En la cartelera; compra habilitada |
| `/eventos/published-e5e10000000040008000000000000002` (en margen) | Activa; a los 20 min, «Función finalizada», compra desactivada y fuera de la cartelera |
| `/eventos/published-e5e10000000040008000000000000003` (archivada) | Responde 200 con «Función finalizada», compra desactivada, `noindex, follow`; fuera de la cartelera y del sitemap |

### Panel administrativo (propietario, sesión de administrador de staging)

- Las 3 candidatas `qa-sandbox-ev-*` aparecen `pending` con la nota
  «SYNTHETIC STAGING FIXTURE E-visual». **No aprobarlas.**
- La ficha archivada no se puede reactivar desde el panel. Si el panel
  permite editar `archived_at`, se anota como hallazgo.
- Las demás vistas no muestran errores con fichas archivadas.

Después, `cleanup`. La verificación posterior de la cartelera debe mostrar
0 fichas sintéticas.
