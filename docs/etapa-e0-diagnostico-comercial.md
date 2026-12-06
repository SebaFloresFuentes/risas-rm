# Etapa E0 — diagnóstico comercial (solo lectura) y propuestas

Fecha: 2026-12-06. Documento de diagnóstico. No autoriza migraciones,
despachos ni escrituras. Etiquetas: **[C]** comprobado en esta sesión,
**[I]** informado o pendiente de verificar.

## 1. Fuentes de la medición

- Registros de GitHub Actions de `verify-commercial.yml` en producción
  (solo los resúmenes; sin leer secretos ni descargar artefactos):
  - 47684226752 (programada, 18:16Z);
  - 47690277462 (programada, 19:15Z);
  - 47637621772 (programada, 10:17Z);
  - 47712286060 (ensayo F6, 22:48Z).
- Código actual:
  - `scripts/lib/availability-extractor.mjs`;
  - `scripts/verify-published-commercial.mjs`;
  - `scripts/apply-commercial-sync.mjs`;
  - las migraciones `202611250001`, `202611250002` y `202611250005`;
  - las consultas públicas de `components/` y `app/`.
- `data/commercial-verification.json` local **no sirve como línea base**
  [C]. Es una ejecución de staging del 29-11 sobre 16 eventos QA de
  `example.com`: 16 respuestas HTTP 404 y 16 `unknown`.
- No se leyeron volcados ni respaldos productivos.

## 2. Línea base [C]

### Pasada completa (cron `41 */3`, ejecuciones 18:16Z y 22:48Z)

| Métrica | Valor |
|---|---|
| Eventos publicados leídos | 13 |
| Eventos con URL de entradas | 13 |
| Páginas descargadas | 13 |
| `available` confirmado | 7 |
| `limited` | 0 |
| `sold_out` | 0 |
| `unknown` | 6 |
| Precios observados | 12 |
| Reposiciones | 0 |
| Fallos | 0 |

### Pasada horaria (cron `13 *`, solo funciones en las próximas 36 h)

- 19:15Z: 1 página, 1 precio, 0 escrituras erróneas.
- 10:17Z: 0 páginas.

### Cadencia real de los ciclos programados

- Entre el 04-12 y el 06-12 hubo 15 ejecuciones programadas, unas 5 al
  día. Los dos cron deberían sumar unas 32 al día.
- Huecos de hasta ~8 h (10:17Z → 18:16Z).
- Desde F5 (22:42Z) no se había ejecutado ningún ciclo programado a las
  23:51Z.
- Consecuencia: el estado comercial publicado puede tener horas de
  antigüedad. Cualquier regla de «N confirmaciones consecutivas» se mide
  en ciclos reales, no teóricos.

### Pendiente de medir, sin escritura y con autorización

- Edad de la última confirmación por evento.
- Motivos de los 6 `unknown` por proveedor.
- Precios con o sin cambio en `event_commercial_observations`.

Puede hacerse con una consulta productiva de solo lectura (conteos, sin
datos personales) o con el artefacto de la próxima pasada completa.

## 3. Comportamiento actual [C]

### Precio

- Solo se toma un entero no negativo observado.
- Si no se observa precio, se conserva el anterior.
- No se inventan mínimos. Las opciones incompletas ya se rechazan en
  `price-extractor.mjs`.

### `sold_out`

Solo se marca en tres casos:
- con `comedypass:product_stock` de la función emparejada (fecha, hora y
  función única);
- con JSON-LD de la función;
- con un marcador explícito de evento completo (`evento agotado`,
  `función agotada`, …).

Un sector agotado no basta.

### `limited`

- Con «últimas entradas» explícito en el texto principal de la página.
- Con JSON-LD `LimitedAvailability`.

### Errores

Los errores, bloqueos y evidencia ausente producen `unknown`:
- no sobrescriben el último estado confirmado;
- marcan `availabilityStale`.

### Reposición (`restocked`)

Es inmediata. Cualquier observación confirmada `available`/`limited`
posterior a `sold_out` cambia el estado en el mismo ciclo, sea cual sea la
calidad de la evidencia.

### Archivado

- `archive_expired_events()` / `radarrisas_archive_expired_events_v1`
  marcan `archived_at` cuando `event_date < hoy` (America/Santiago).
- Nunca borran. Se ejecutan al final de cada ciclo comercial.

### Visibilidad pública

- RLS exige `verified` y `archived_at is null`.
- Las consultas filtran `event_date >= hoy`.
- Una función de las 19:00 sigue en cartelera hasta medianoche. La
  verificación horaria la sigue consultando ese día.

### Debilidad detectada

`samePerformance()` acepta cualquier nodo JSON-LD cuando la función no
tiene `startDate`. En ese caso, la evidencia JSON-LD no es específica de
la función.

## 4. Propuesta: reposición según la fuerza de la evidencia

Se clasifica la evidencia de la observación que contradice un `sold_out`
previo.

### Nivel A — actualización inmediata (oficial, inequívoca y de la función)

- Comedy Pass: `comedypass:performance_matched` más
  `comedypass:product_stock:*`. Se exige:
  - el producto principal visible;
  - fecha y hora explícitas coincidentes;
  - una sola función en el título;
  - todas las variantes agrupadas consideradas.
- JSON-LD del proveedor con `startDate` igual a la fecha y hora de la
  función (solo si el evento tiene hora conocida) y `InStock` o
  `LimitedAvailability` explícitos en ese nodo o en sus ofertas.

### Nivel B — dos confirmaciones consecutivas

Las confirmaciones deben ser de la misma fuente, separadas por al menos
30 min y sin un `sold_out` intermedio.

Se aplica a:
- `html:woocommerce_in_stock`, el stock genérico de la página;
- `html:explicit_last_tickets` en el texto general de la página;
- JSON-LD evaluado sin `startDate` de la función.

### Nunca bastan

- Un botón de compra genérico.
- Productos relacionados.
- Una sola opción o sector disponible cuando la función está agotada.

### Mientras la reposición está pendiente

- Se mantiene `sold_out` público.
- La observación queda en el historial con la marca
  `restock_pending`.
- Una contradicción entre fuentes se conserva como incertidumbre para
  revisión editorial; no se resuelve automáticamente.

### Implementación sugerida (E2, sin migración)

- Función pura `restockDecision(previous, observation, recentHistory)` en
  `availability-extractor.mjs`, con fixtures por proveedor.
- El historial reciente sale de `event_commercial_observations`, que ya
  existe.
- [I] Falta comprobar que la automatización pueda leer ese historial con
  las RPC actuales. Si no puede, el estado pendiente se guardaría en la
  evidencia del evento. Esto se decide antes de implementar y no se
  añaden migraciones ahora.

### Riesgo

Con la cadencia real (unas 5 ejecuciones al día), el nivel B puede
retrasar entre 4 y 8 h una reposición débil. Es aceptable para el MVP:
mostrar «agotado» de más es preferible a enviar a comprar entradas que no
existen.

### Simetría

El paso a `sold_out` sigue siendo inmediato con evidencia explícita de la
función completa. No se propone relajarlo.

## 5. Propuesta: retiro oportuno de funciones finalizadas

Objetivo: que una función que ya terminó deje de aparecer en la cartelera
pública sin perder su historial.

### Fase 1 (MVP, sin migración)

- Helper compartido `isPerformanceOver({ event_date, event_time }, now,
  { marginMinutes: 120 })` en `lib/`, evaluado en America/Santiago.
  - Si la hora es desconocida, la función sigue visible hasta el final
    del día.
  - Nunca oculta funciones futuras.
- Se usa en `EventsGrid`, `FeaturedEvents`, `app/locales` y en las
  «próximas funciones» de `app/eventos/[slug]`.
- La ficha de una función finalizada sigue accesible con la marca
  «Función finalizada» y sin botón de compra, en lugar de dar 404.
- `verify-published-commercial.mjs` deja de consultar funciones ya
  finalizadas. Ahorra peticiones y evita observaciones sin sentido.
- Pruebas:
  - límites horarios;
  - medianoche;
  - cambios de horario de verano en Chile;
  - hora desconocida;
  - funciones simultáneas.

### Fase 2 (migración posterior, con autorización y ensayo como B1/D5)

- Nueva función `radarrisas_archive_finished_performances_v2`:
  - archiva cuando `inicio + margen < now()` en America/Santiago;
  - con hora nula, al día siguiente;
  - es idempotente y nunca desarchiva;
  - nunca borra;
  - conserva `event_commercial_observations` y los campos editoriales.
- La v1 se mantiene hasta validar la v2 (compatibilidad con `sold_out`).

### Decisión pendiente del propietario

El margen. Se sugieren 120 min (una función de comedia dura unos 90).

## 6. Objetivos propuestos para E1–E5

- 0 precios inventados en pruebas.
- Precio confirmado en al menos el 80 % de las funciones con ficha
  accesible (hoy 12 de 13 [C]).
- `unknown` explicado por motivo y proveedor en el 100 % de los casos.
- 0 funciones finalizadas visibles más de 2 h después de su inicio.
- Reposiciones de nivel A en el mismo ciclo y de nivel B en dos ciclos.
