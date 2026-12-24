# ROADMAP-LANZAMIENTO-V1 — RadarRisas v1.0

> **Decisión del propietario (16-12-2026):** el **lanzamiento semiautomático es el escenario base aprobado** para el 28-12-2026. La aprobación manual es **transitoria**; la **publicación completamente automática sigue siendo el objetivo prioritario de v1.1**. No se debilita ninguna protección del motor.

Creado: 16-12-2026. **Fecha objetivo: lunes 28-12-2026.** Presupuesto operativo: **USD 0/mes** (sin el dominio, y respetando las condiciones vigentes de cada proveedor).
Leyenda: **[C]** comprobado en el repositorio o en consultas de solo lectura · **[I]** informado (STATUS.md, Codex, el propietario), sin verificar hoy · **[P]** propuesta mía, pendiente de decisión · **[NV]** no verificable ahora.
Este documento **no autoriza** nada: cada paso remoto (push, merge, despacho, migración, secretos, Cloudflare, Vercel, GitHub) sigue requiriendo autorización expresa del propietario (`CLAUDE.md`). Fuente de estado: `STATUS.md`. Los estados de abajo son los de **hoy, 16-12, ~16:00 Santiago**.

## 1. Qué significa «lanzar v1.0»
Sitio público estable con eventos de comedia de la RM descubiertos automáticamente, **con aprobación editorial** de las candidatas, disponibilidad comercial verificada, analítica con consentimiento y costo USD 0. La **publicación automática** es el objetivo prioritario de AGENTS.md pero hoy **no está implementada ni autorizada** (§5): v1.0 puede salir sin ella (§7).

## 2. Estado real de cada componente
| Componente | Estado | Evidencia |
|---|---|---|
| Sitio público + `/admin` con aprobación manual | **Producción, operativo** | [I] STATUS (PR #6) |
| Descubrimiento diario y verificación comercial en producción (GitHub Actions) | **Producción, activo**; `RADARRISAS_WRITE_ENABLED=true` | [C] runs comerciales `schedule` correctos hoy (17:36Z) |
| Healthchecks: URLs de ping | **Decisión del propietario (16-12): se mantienen las URLs actuales; sin nuevas rotaciones** (Commercial ya rotada; Discovery, Staging y Scheduler no se rotan); riesgo residual aceptado. Monitoreo y notificaciones existentes intactos. Pendiente solo cerrar la verificación de Commercial | [C] informe 14, STATUS |
| Modo sombra en staging (R1–R4) y D5/E1 | **R4 VALIDADA CON SALVEDADES (17-12, decisión del propietario), solo staging**: ingesta con cobertura incompleta (Ticketplus), verificación pendiente completada por B sin repetir la ingesta (25 verificaciones dentro de límites y fuentes); motor MANUAL\|false\|{}; sin publicaciones ni cambios editoriales; 17 grupos duplicados aceptados solo para R4; elegibilidad informativa. No certifica publicación automática ni criterios de v1.1. Salvedades abiertas: Comedy Pass (9/10 no disponibles) y Ticketplus (ficha sin JSON-LD) | [C] STATUS 17-12 |
| recentRun (PR #9) | Integrado en `main` (`c91a68c`); Worker **no desplegado** | [C] |
| Ciclo 3 de C (cobertura por tolerancia) | **VALIDADO (19-12) para operación normal, criterio A**; B (cobertura parcial real) pendiente; no cuenta como día limpio v1.1 | [C] `docs/informes-2026-12-19/10-cierre-ciclo3-c.md` |
| **P0** Cerrojo del motor en MANUAL\|false\|{} (v1.0) | Autorizada la implementación local aislada; sin commit hasta revisión | [C] `09-propuesta-cerrojo-motor-v1.md` |
| Programador externo (Cloudflare Worker, Cron Triggers) | Preparado; **Fase 3 no autorizada** hasta cerrar R4 | [I] |
| **CATEG-01** categoría de comedia | Hecho en local: commit `94c3101` en rama local aislada; 422/422 pruebas; build correcto con variables ficticias; **no integrado** | [C] informes 16–17 |
| F1 cobertura (identificación de comediantes/espectáculos) | Rama aparte; **sin integrar** | [I] |
| E1 identidad | Rama aparte; **sin integrar** | [I] |
| Motor de publicación automática | Migración `202612010001` solo en **staging**, MANUAL y apagado; sin fuentes; `202612010013` bloqueada; **sin autoridad de publicación** | [I] AGENTS.md |
| Analítica GA4 + Search Console | Código preparado y desactivado (sin ID de medición); no existe aún medición en producción | [I] |
| Respaldo | Autorrespaldo cifrado preparado, **no ejecutado**; el respaldo parcial no es integral | [I] |
| PuntoTicket y unificación de Ticketéalo | **v1.1** | decisión del propietario |

## 3. Tareas imprescindibles para v1.0
| # | Tarea | Depende de | Criterio de aceptación |
|---|---|---|---|
| 1 | **R4** — **HECHA: validada con salvedades (17-12)**; ver STATUS | autorización del propietario, T-30 | Sin duplicados, campos editoriales intactos, motor MANUAL/apagado, sin publicaciones no autorizadas |
| 2 | Completar la verificación programada de Production Commercial (`verify-run`) y, con confirmación previa del propietario, eliminar el monitor OBSOLETO | ciclo programado (≥21:41Z) | `verify-run` correcto, monitor nuevo en «up», confirmación expresa antes de eliminar; **sin más rotaciones** |
| 3 | Revisión editorial de la muestra CATEG-01 (30 fichas) | revisor HTML listo | Decisiones exportadas; comparación motor vs. propietario sin falsos E1 |
| 4a | **CATEG-01, tercer commit local (fuente especializada)** — aprobado 16-12; R4 validada, pero **se mantiene pendiente hasta conocer el diagnóstico de Comedy Pass** (decisión 17-12) | diagnóstico Comedy Pass | `specialized_source_default` E3 solo para Comedy Pass; útil en el flujo editorial (visible al revisor); evaluador, SQL, AGENTS.md, verificaciones, identidad/duplicados y guardas intactos; pruebas y comparación 119/30 |
| 4 | **Integración de CATEG-01 condicionada a R4 + revisión editorial + pruebas**: PR independiente → rama de staging | 1 y 3 | `npm test`, lint, tsc y build en CI en verde; sin conflictos con F1/E1 |
| 5 | Integrar D5/E1/F1 según plan del propietario y validarlo en staging | 1 | Sin duplicados de identidad; parity tests; `check-production-promotion.mjs` en 0 |
| 6 | Ciclo sombra con CATEG-01 en staging (**autorización aparte**) | 4; R4 validada | Cobertura de Ticketplus medida; verificaciones independientes aceptables |
| 7 | Respaldo puntual de producción y migraciones productivas decididas | autorización | Respaldo verificado; solo migraciones listadas en `production-migrations.json` |
| 8 | Promoción a producción (PR a `main`) | 5, 7 | `check-production-promotion.mjs` en 0; despliegue Vercel correcto; página, API, admin y automatizaciones comprobadas |
| 9 | Activar medición (GA4/Search Console) con consentimiento, nunca en `/admin` | autorización | Eventos básicos visibles; sin carga antes del consentimiento |
| 10 | **Build real en CI pendiente**: job sin secretos con variables ficticias (informe 17); no aprobado hasta ejecutarse | 4 | Build, pruebas, lint y tsc en verde en CI |
| 11 | Medición de solo lectura del volumen real de producción (§7.1) y decisión sobre lote/triaje — **R4 validada; medición en curso/ver STATUS 17-12** | R4 (cumplida) | Carga prevista ≤ 15 min/día habitual, ≤ 30 promedio, 60 solo excepcional; si no, propuesta mínima |
| **P0** | **Retiro de espectáculos finalizados por hora: comprobar y promover con seguridad** | 7, 8 | Ver §5.1 |
| 12 | Confirmar elegibilidad de Vercel Hobby (uso comercial) y límites de planes gratuitos | propietario | Decisión documentada en `docs/control-economico.md` |

## 4. Dependencias críticas
`R4 → (5, 6)` · `3 → 4 → 6` · `5 + 7 → 8` · `Worker (Fase 3) → después de R4 y de la prueba de 48 h` (no es requisito de v1.0: los crons de GitHub siguen programando) · `Healthchecks: Commercial → Discovery`.

## 5. Impedimentos reales para publicar
1. **La publicación automática no existe**: AGENTS.md la declara sin implementar, fallo cerrado, y el motor solo está en staging (MANUAL, apagado). Habilitarla exige un límite de verificación controlado por el servidor, pruebas de paridad y pruebas transaccionales: **no es realista cerrarlo y validarlo antes del 28-12 sin reducir controles** [P].
2. **Cobertura limitada**: con CATEG-01 el techo de candidatas elegibles es del orden de 20 de 291 pendientes (informe 01, [I]) y la cobertura de verificación independiente ronda el 15 % [I]. Aun con categoría correcta, la mayoría exige revisión.
3. ~~R4 y la revisión editorial~~ **R4 validada con salvedades (17-12)**; la revisión editorial de R4 se cerró (17 grupos aceptados solo para R4). Quedan las salvedades de Comedy Pass y Ticketplus.
4. ~~Rama `codex/fase2-p0` divergente~~ **Resuelta el 16/17-12** de forma no destructiva: integrada en local y subida por fast-forward a `c30bfe4` (remoto), con respaldo y etiquetas `backup/*`. El checkout principal conserva sus cambios sin confirmar.
5. Elegibilidad de Vercel Hobby no confirmada; respaldo integral no existente.
6. Incidente OAuth abierto hasta confirmación del propietario. Incidente Healthchecks: **riesgo residual aceptado por el propietario (16-12)**; no se proponen rotaciones salvo evidencia de uso indebido.

### 5.1 P0 de lanzamiento: retiro de finalizados por hora
**Brecha [C/I]:** producción usa el respaldo v1 (`event_date < hoy`, no por hora: una función de las 21:00 sigue visible hasta el día siguiente); la v2 (`202612070003`: inicio + 120 min, America/Santiago; si la hora es nula, al terminar el día) existe solo en staging/local y no figura en `supabase/production-migrations.json`. **Sin aplicar migraciones todavía.**
**Dependencias:** decisión documentada para incluir `202612070003` en el conjunto productivo; respaldo puntual previo; autorización de migración; verificación de que el rol `radarrisas_automation` y los permisos de la RPC coinciden con el diseño; `apply-commercial-sync` ya prueba v2 y recurre a v1 solo ante RPC inexistente (PGRST202).
**Criterios de aceptación:** (a) ensayo en staging con eventos de prueba antes/en/después de los 120 min y con hora nula; (b) idempotente, nunca desarchiva ni borra, no toca campos editoriales/comerciales ni historial; (c) no retira funciones futuras ni de hoy aún no iniciadas; (d) plan de reversión (la v1 sigue como respaldo) y huella de campos editoriales antes/después; (e) tras promoción: una ejecución real con 0 errores y el recuento de archivadas coherente con el día; (f) incluido en `check-production-promotion.mjs` o en su lista de comprobaciones.
Sigue fuera de alcance de v1.0 cualquier otra migración no decidida.

## 6. Calendario de ejecución [P] — prioridades inmediatas (16-12): revisión de Production Commercial 16:05 · **rotaciones de Healthchecks canceladas por decisión del propietario** · validación editorial pendiente · preflight R4 20:45 · R4 21:20 **previa autorización expresa**; retiro por hora P0 en 20–23-12 condicionado a pruebas, respaldo y autorización

### Calendario (Santiago; todo paso remoto requiere autorización)
| Fecha | Trabajo |
|---|---|
| mié 16-12 | 20:45 T-30; 21:20 R4 (propietario). Cierre de la comprobación del ciclo comercial |
| jue 17-12 | Revisión editorial CATEG-01. Resultado R4; **tras R4, medición de solo lectura del volumen de producción (§7.1), con autorización** |
| vie 18-12 | PR CATEG-01 (staging). Decisión de integración D5/E1/F1 |
| sáb 19-12 | Cierre del modo sombra; ciclo sombra con CATEG-01 si se autoriza |
| dom 20 – mié 23-12 | Respaldo puntual, **ensayo y promoción segura del retiro por hora (P0, §5.1)**, migraciones productivas decididas, PR de promoción, `check-production-promotion.mjs`, despliegue |
| jue 24 – sáb 26-12 | Margen: corrección de incidencias, medición GA4, comprobación de planes gratuitos |
| dom 27-12 | Congelación: sin cambios de código; revisión final |
| **lun 28-12** | **Lanzamiento v1.0** |
Si R4 o la promoción se retrasan más de 2 días, el siguiente punto de decisión es el 24-12: pasar a la alternativa de §7 o mover la fecha.

## 7. Escenario base aprobado: lanzamiento semiautomático
**Alcance v1.0 (aprobado):** descubrimiento, extracción y clasificación automáticos; detección de duplicados; verificación comercial automática; programación estable mediante Cloudflare (Worker; Fase 3 tras R4 y su prueba de 48 h; mientras tanto los crons de GitHub); **aprobación editorial manual temporal**; actualizaciones automáticas de espectáculos publicados dentro de los controles validados; retiro automático de finalizados; edición administrativa; monitoreo y recuperación.
**Carga administrativa sostenible = criterio de aceptación de v1.0** (validado 16-12): objetivo habitual **15 min/día**; máximo temporal aceptable **30 min/día de promedio** (semanal); **60 min solo en días excepcionales**. En v1.1 la intervención humana se limita principalmente a excepciones. Hoy el panel aprueba una por una, sin filtros de confianza ni lotes (informe 18). **Aprobación por lote, filtros de confianza y visualización de evidencia son mejoras condicionales de v1.0: no autorizadas todavía.** Después de R4 se hace una **medición de solo lectura del volumen real de producción** (§7.1); solo si la carga prevista supera estos límites se presenta una propuesta mínima de lote y triaje. Cualquier aprobación por lote futura conservará todas las validaciones individuales, permisos, controles de duplicados, auditoría y manejo de errores parciales (misma RPC por candidata, sin atajos).
**Congelamiento:** sin funcionalidades nuevas hasta el lanzamiento, salvo defectos críticos o lo aprobado expresamente.

### 7.1 Medición de volumen real de producción — **autorizada (16-12) exclusivamente después de finalizar y validar R4**
Espectáculos activos · candidatas pendientes · candidatas nuevas por día en los últimos 7, 14 y 30 días (si hay historial; si no, se declara) · picos de incorporación · proporción que requiere revisión compleja (conflictos, identidad débil, coincidencia, datos faltantes) · carga inicial y recurrente estimadas **con tiempos reales de revisión del propietario**, no solo con el supuesto de 30 días de permanencia. **Alcance autorizado:** solo `SELECT` dentro de una transacción de solo lectura; espectáculos activos y finalizados; candidatas pendientes y su antigüedad; incorporaciones diarias de 7/14/30 días con promedio, mediana y máximos; distribución por fuente; posibles duplicados y casos de revisión compleja cuando los datos permitan identificarlos; carga inicial y recurrente. Se distinguen **datos medidos** de **estimaciones**; sin datos personales innecesarios ni credenciales; sin escrituras, migraciones, cambios de configuración ni funciones con efectos secundarios. Decisión: si la carga prevista supera 30 min/día promedio o 60 min en el pico → propuesta mínima de lote y triaje; si no, v1.0 sale sin ella. Si el panel actual no permite 15 min/día habituales de forma sostenible, se presenta la propuesta mínima (lote, filtros y evidencia visible); **no se implementa** sin autorización.

### 7.2 Criterios medibles para abandonar la aprobación manual (v1.1) — validados 16-12-2026
Todos deben cumplirse; **ninguno sustituye a otro** y ninguno autoriza por sí solo publicar:
1. **Evaluación:** 14 días consecutivos representativos con ejecuciones reales (no sintéticas), medidos en staging y luego en producción.
2. **Muestra editorial acumulada ≥ 100 candidatas distintas**, con casos positivos, negativos, ambiguos y duplicados; decisiones del propietario como referencia.
3. **Coincidencia editorial general ≥ 95 %** entre el motor y el propietario. **No tolera errores críticos.**
4. **Errores críticos = 0** en la muestra: publicación incorrecta de fecha, hora, recinto/comuna, categoría, identidad o disponibilidad que induzca a error; evento no cómico o inexistente publicado. **Errores menores** (p. ej. formato de texto, precio informativo ausente, campo opcional incompleto) cuentan para el 95 % pero no bloquean si no son críticos; la clasificación se fija antes de medir y se registra por caso.
5. **0 duplicados publicados incorrectamente.**
6. **Cobertura de verificación independiente ≥ 80 %**, sin denominador circular. **Universo = todas las candidatas distintas susceptibles de verificación** (reúnen las condiciones previas: fuente con verificador, identidad suficiente, fecha futura, enlace oficial), **hayan sido verificadas o no**; las pendientes de verificación **no se excluyen** del denominador. Se informan siempre por separado, por día y acumulado en los 14 días: (a) *susceptibles de verificación*; (b) *verificadas* (al menos una verificación satisfactoria); (c) *con verificación vigente* (≤ 24 h, ligada al hash de la observación); (d) *con contradicciones*; (e) *finalmente elegibles para publicación* (cumplen además todos los requisitos individuales). **Cobertura = (c) sin contradicciones ÷ (a).** Hoy ≈ 15 % [I]. La cobertura global no reemplaza los requisitos individuales de elegibilidad ni justifica publicar candidatas sin evidencia suficiente. Los criterios son **acumulativos**: deben cumplirse todos a la vez.
7. **0 incidentes críticos de seguridad** (publicación no autorizada, acceso indebido, exposición de secretos, evasión de guardas) en el período.
8. **Capacidad comprobada de detener la publicación automática y volver al modo manual** (parada de emergencia probada y reversible, cronometrada, sin pérdida de datos) más pruebas de paridad y transaccionales frente a la aprobación manual (AGENTS.md) y un límite de verificación controlado por el servidor.
9. Healthchecks y alertas estables durante el período.
10. Decisión expresa y documentada del propietario antes de habilitar cualquier fuente.
Hasta entonces el motor permanece **MANUAL, apagado y sin fuentes autorizadas**.

## 8. Aplazado a v1.1
**Prioridad 1: publicación completamente automática** (motor, verificación independiente al servidor, criterios de §7); aprobación por lote/triaje si no se hizo antes; PuntoTicket (diagnóstico y descripción); unificación de la regla de Ticketéalo y de las regex residuales (evaluador, SQL); Worker/Cron Triggers y Workers Logs si no llegan a tiempo; AdSense; excepciones persistentes; endurecimientos pendientes (acciones de GitHub con runtime Node 20, contraseñas filtradas, consolidación de políticas de candidatas).

## 9. Presupuesto USD 0
Costo actual: USD 0 en servicios, más el dominio [I, `docs/control-economico.md`]. Reglas: ninguna contratación, plan de pago ni dominio sin autorización; límites de gasto activos; sin ampliar el uso de Cloudflare/Workers Logs fuera del plan gratuito (0,5 GB/día; se detiene al llegar al límite [I, documentación]); Healthchecks sin claves de API; GA4 y Search Console gratuitos. Revisión mensual de ingresos frente a costos. Pendiente: confirmar elegibilidad de Vercel Hobby (§5.5).

## 10. Mantenimiento de este documento
Actualizar en el mismo commit que `STATUS.md` cuando cambie el estado real. No agrega etapas nuevas: solo ordena las existentes.

## 11. Cierre de R4 (17-12-2026) y mecanismo temporal B
R4 **validada con salvedades**, solo staging, para identidad, integridad, seguridad y recuperación de la verificación. No certifica publicación automática ni criterios de §7.2. Estimaciones originales de asociación y de mejora de `source_record` **no se registran como cumplidas**. Mecanismo B (`verify_only_run_id`) es temporal, atado a la corrida 49937563816: su retirada se propone como cambio independiente, conservando la evidencia histórica. C, D y Cloudflare Worker: orden en STATUS (17-12).

## 12. Ciclo sombra 2 (18-12-2026) y tolerancia por fuente (C)
Ciclo 2 de Comedy Pass **validado con salvedades** (solo staging): resultado técnico satisfactorio (25/25; 22 verified, 2 unavailable, 1 mismatch legítimo; 51 GET, CP 32; 0 infracciones de intervalo; 0 publicaciones; motor MANUAL|false|{}); resultado operativo **no limpio** (intento 1 fallido por cobertura incompleta de Comedy Pass). **No cuenta como ciclo limpio ni como día consecutivo para el criterio 1 de §7.2.** Mismatch de Iván Arenas aceptado como detección correcta; candidata pendiente hasta confirmar el horario. Criterio «0 mismatch» sin cumplir literalmente; se propone clasificarlos (legítimo, falso positivo, verificación incorrecta, contradicción ignorada) sin relajar controles. Hash de versión verificado sin inconsistencias. **P0 v1.0:** C (cobertura incompleta por fuente) lista localmente, pendiente de aprobación; objetivo 28-12 sin cambios. Detalle: `docs/informes-2026-12-18/fase2-ciclo2-cierre-y-hash.md`.

### 12.1 Estado de C (19-12-2026)
C (tolerancia a cobertura incompleta por fuente) **committeada solo en local** (`fb74f9b`, `local/c-source-coverage`); pendiente de integración, push y validación en staging con autorización. Ruta a 28-12: C → validación en staging (corrida satisfactoria vs. parcial aislada, sin provocar errores) → archivado automático y comediantes en paralelo → CATEG-01 4a (tras C) → promoción. Criterio de contradicciones aprobado para ciclos futuros. Detalle: `docs/informes-2026-12-18/c-commit-integracion-y-proximas-tareas.md`.

### 12.2 Líneas A y B (2026-12-19)
- A: integración local de C lista y verificada; falta autorización de push por hash exacto (`ec7762a`) y ventana de validación en staging.
- B: archivado por hora probado localmente; bloqueante de promoción = decisión sobre el cron productivo (v1) antes de aplicar 0003/0004. 28-12 se mantiene como objetivo.

### 12.3 Push de C y cron (2026-12-19)
- C está en `origin/codex/fase2-p0` (`ec7762a`). Siguiente: validación real en staging (propuesta 14:00 Chile, tras tu confirmación) → luego F1, D5 y CATEG-01.
- Archivado: migración `202612190001` (cron */15 + regla 120 min compartida) lista en local con reversión; falta tu aprobación para commitearla y planificar la ventana de producción. 28-12 se mantiene.

