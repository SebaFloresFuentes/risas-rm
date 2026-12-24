# Cierre de C.3 y plan de la etapa E

Documento de planificación (2026-12-06). No autoriza nada: el merge del PR
#3, V3, push, migraciones, despachos y escrituras requieren autorización
expresa del propietario.

## 1. Cierre de C.3

Estado [C]: PR https://github.com/SebaFloresFuentes/risas-rm/pull/3
(`feat/c3-monitoring`) en `e434562`, sin merge. Los ajustes de V2 (minutos
bajo una hora; sin promesa de avisos por correo) están en local en
`a3b9cb4` (y `79e0c02` en `codex/fase2-p0`), sin push. `main` = `3102229`
cambió desde la base del PR (`7f0a485`).

Pasos (cada uno con autorización):

1. **Comprobación local contra `main` actual [C]:** `main` avanzó a
   `3102229` (caricaturas, `next.config`), pero no toca ninguno de los 7
   archivos del PR; `git merge-tree 3102229 a3b9cb4` no da conflictos. No
   hace falta rebase. Antes del push: pruebas, lint, `tsc`, build sobre la
   combinación, actionlint, `git diff --check`,
   `check-production-promotion.mjs` (COMPATIBLE) y revisión de secretos.
2. **Push sin force de `a3b9cb4`** a `feat/c3-monitoring` (autorización):
   actualiza el PR #3 y genera una Preview protegida nueva. Ningún
   workflow se dispara.
3. **Validación visual en la Preview:**
   - escritorio: textos en minutos/horas, sin mención a correo ni
     Healthchecks;
   - **móvil (pendiente):** 375×812 y 768×1024; la tarjeta no desborda,
     los tres niveles (verde, retraso, crítico) son legibles y el contraste
     se conserva. Claude puede hacerlo en el panel del navegador si el
     propietario inicia sesión en la Preview; nunca escribe contraseñas.
4. **Pruebas de transición pendientes en staging** (monitores pausados):
   «new → up» y alerta/recuperación con los monitores de staging; el
   propietario confirma la recepción [I].
5. **Merge del PR #3** (autorización). Antes: `main` sin ejecuciones
   activas, `p0-f4-scheduled-check.mjs` de referencia reciente y, como el
   merge cambia `main`, actualizar `EXPECTED_MAIN` de `p0-f6-run-check.sh`.
6. **V3:** primer ciclo programado de cada workflow productivo tras el
   merge: resumen visible, ping recibido en los monitores de producción
   [I propietario], `p0-f6-run-check.sh <id> write` y
   `p0-f4-scheduled-check.mjs`.
7. Cierre en `STATUS.md`. Diferido: tabla `automation_runs` y sustitución
   del cron de GitHub.

Orden recomendado respecto a F6: cerrar primero F6 con los ciclos
programados sobre `3102229` y después hacer el merge, para no mezclar dos
cambios en la misma validación.

## 2. Etapa E — exactitud comercial y ciclo de vida

Prioridad: precios, disponibilidad, agotados, reposición y archivado. Base
existente [C]: `verify-published-commercial.mjs` y
`apply-commercial-sync.mjs` (cada 6 h), `availability-extractor.mjs`
(transiciones, incluido `restocked`), `price-extractor.mjs`, historial en
`event_commercial_observations` y archivado lógico
`radarrisas_archive_expired_events_v1` (`archived_at`, nunca borra). La
etapa E endurece y mide lo que existe; no reescribe.

### E0 — Medición (solo lectura, primero)

Informe sobre los artefactos comerciales recientes y el historial: eventos
publicados por estado (`available`/`limited`/`sold_out`/`unknown`), edad de
la última confirmación, motivos de `unknown` por proveedor, precios sin
cambio vs. con cambio, transiciones (agotado, reposición, últimas
entradas) y eventos pasados aún visibles. Fija la línea base y los
objetivos de E1–E5.

### E1 — Precios

- Precio mínimo solo desde opciones completas y con precio; cero solo con
  evidencia explícita de gratuidad; cargos de servicio separados si la
  fuente los distingue.
- Fixtures reales por proveedor (Comedy Pass, Ticketplus, PuntoTicket,
  Ticketéalo, Palermo, Club San Miguel) incluidos precios por tramos,
  preventa y opciones agotadas.
- Cambio de precio: nueva observación inmutable; nunca crea identidad
  nueva ni toca campos editoriales.
- Meta: 0 precios inventados en pruebas; precio confirmado en ≥ 80 % de
  las funciones con ficha accesible.

### E2 — Disponibilidad y agotados

- `sold_out` solo con agotado explícito de la función completa (todas las
  variantes agrupadas de Comedy Pass); un sector agotado no basta;
  `limited` solo con «últimas entradas» explícito.
- Errores, bloqueos y tiempo agotado → `unknown` sin sobrescribir el
  último estado confirmado (ya implementado: añadir pruebas de regresión
  por proveedor).
- Contradicciones entre fuentes: se conserva la incertidumbre salvo
  evidencia más fuerte de la misma función.
- Interfaz pública: etiqueta «Agotado» / «Últimas entradas» solo con
  confirmación reciente (umbral propuesto: 24 h); si es antigua, se
  muestra sin afirmar disponibilidad.

### E3 — Reposición de entradas

- Transición `sold_out → available|limited` solo con evidencia explícita
  en dos verificaciones consecutivas (evita oscilaciones), registrada en
  el historial y en el resumen del workflow.
- Aviso en `/admin` de reposiciones y agotados recientes (lectura).

### E4 — Archivado automático

- Hoy archiva por fecha (`event_date` anterior a hoy en
  `America/Santiago`). Propuesta: archivar tras la hora de término
  estimada (hora + margen, p. ej. 4 h) para retirar la función esa misma
  noche, con hora desconocida → al día siguiente (comportamiento actual).
- Requiere una migración nueva y no destructiva (RPC v2; la v1 se
  conserva), probada en PostgreSQL aislado y en staging con el patrón B1;
  no autorizada.
- Nunca borra; `events_archive` y el historial comercial se conservan;
  idempotente; prueba de que una función de hoy aún no iniciada no se
  archiva.

### E5 — Operación

- Resumen del workflow comercial con conteos de E0 y alerta (solo
  informa) si `unknown` sube más de un umbral respecto del ciclo anterior.
- Integración con la tarjeta de C.3.

### Validación y orden

Orden: E0 → E2 → E1 → E3 → E4 → E5. Cada entrega: `npm test`, lint,
`tsc`, build Webpack, actionlint si cambian workflows, pruebas con
fixtures reales y falsos positivos, simulación sobre artefactos reales y
comparación con E0. Las escrituras en producción siguen el procedimiento
de `AGENTS.md` (respaldo 0700, ensayo, verificación posterior).

Fuera de alcance: activar el motor, publicación automática y nuevas
fuentes.
