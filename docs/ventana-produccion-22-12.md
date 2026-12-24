# Ventana productiva provisional — martes 22-12-2026 (inicio 14:00 Santiago)

Estado: PLANIFICACIÓN. **No es una autorización**: cada fase `apply-*` exige tu frase `si-autorizado-por-el-propietario:<fase>:<hash7>` y nada se ejecuta sin ella.
Si no se puede garantizar una ejecución segura, la ventana se pospone. Horas en Santiago (UTC−3); los minutos coinciden con UTC.

## 1. Datos verificados del archivado (READ ONLY, 20-12) [C]
Evento: Luis Slimming, Patio Bulnes. Inicio 22-12 21:00 (= 23-12 00:00Z). Elegible con la regla inicio + 120 min (`<= now()`): **22-12 23:00** (= 23-12 02:00Z). Cron nuevo `*/15`:
primer cruce 23:00:00 (si se retrasa, 23:15). Con el cron heredado se archivaría el 23-12 a las 00:05. Siguientes eventos: 29-12 (elegible 23:00), 30-12 (22:30), 13-01 y 11-04.
Q2 exige archivado por el job nuevo ≤ 20 min después del umbral y **después** del postcheck (Q1).

## 2. Reglas del procedimiento que condicionan el horario [C]
- Fases `apply-consolidada|cerrojo|d5sync|revocacion`: **no** en los minutos :10–:20 ni :38–:46. `apply-archivado`: **solo** :06–:09.
- Cada fase exige un respaldo de ≤ 1 h (por la fecha del `production.dump`) cuyas huellas, **incluidas las observaciones comerciales**, coincidan con producción en ese instante, y que no haya ejecuciones de GitHub `in_progress|queued|waiting`.
- Control de escrituras concurrentes: lo hacen esas guardas y la elección de minutos (los ciclos comerciales corren a :13 cada hora y a :41 cada 3 h; GitHub los retrasa a veces, p. ej. hoy 16:06Z). No se pausa nada por defecto. **Opción adicional, solo con tu autorización expresa:** poner `RADARRISAS_WRITE_ENABLED=false` (y la variable de escritura externa) durante la ventana y restaurarlas al terminar; reduce los abortos por observaciones nuevas pero detiene la frescura comercial unas horas.
- Orden fijo: consolidada → archivado → cerrojo → D5-sync → revocación → postcheck. Una fase ya ejecutada se rechaza por su marca `.DONE`. Nunca se reintenta una fase fallida: se ejecuta `preflight` y se decide.

## 3. Variables y plantilla de comandos (misma terminal; `HASH` = hash congelado del ensayo)
```bash
cd ~/RadarRisas-work/integracion-con-main; P=supabase/drafts/production-application
export P0_PROD_BRANCH=local/integracion-con-main PROD_POOLER_HOST=aws-1-us-west-2.pooler.supabase.com
HASH=<hash congelado>; H7=${HASH:0:7}
bash $P/prod-phase.sh preflight $HASH                         # solo lectura
bash $P/prod-phase.sh backup $HASH                            # imprime respaldo|ok|<carpeta>; BK=<carpeta>
P0_PROD_AUTORIZADO=si-autorizado-por-el-propietario:apply-consolidada:$H7 P0_PROD_RESPALDO=$BK bash $P/prod-phase.sh apply-consolidada $HASH
# archivado: además P0_ELEGIBLES_N=0 P0_ELEGIBLES_MD5=d41d8cd98f00b204e9800998ecf8427e (los valores de «archive_eligible» del preflight inmediato, revisados)
bash $P/prod-phase.sh postcheck $HASH                         # solo lectura; deja postcheck.txt en la carpeta de evidencia que imprime
```
Éxito de cada fase: `fase|<fase>|ok|estado=P<n>` y huellas protegidas intactas. Fase fallida: no se reintenta.

## 4. Secuencia y horas (cada franja: respaldo nuevo + fase seguidos, ≤ 6 min)
| Franja | Hora local (UTC igual en minutos) | Acción | Entrada requerida | Salida esperada | Duración |
|---|---|---|---|---|---|
| T0 | 13:30 | Go/No-Go: HEAD = `HASH`, árbol limpio, 23/23 manifiesto, 0 ejecuciones en curso, `preflight` = P0, Healthchecks sin alertas, sin incidentes de Supabase/GitHub | — | `estado\|P0` y 0 elegibles | 15 min |
| 1 | 14:21 backup → 14:27 `apply-consolidada` | autorización de la fase | P0 | P1 (~20 tablas, ~55 funciones, motor MANUAL\|false\|{}) | 8 min (timeout 300 s) |
| 2 | 15:02 backup → 15:06–15:09 `apply-archivado` | autorización + N/MD5 de elegibles | P1; 0 elegibles | P2; job único `*/15`, `archived=24` | 8 min |
| 3 | 15:22 backup → 15:27 `apply-cerrojo` | autorización | P2 | P3; `lock released=false`, motor intacto | 8 min |
| 4 | 15:48 backup → 15:53 `apply-d5sync` | autorización | P3 | P4 (D5-sync instalada; identidad de origen) | 8 min |
| 5 | 16:22 backup → 16:27 `apply-revocacion` | autorización (**200003**) | P4 | P5; RPC directa sin `authenticated` | 6 min |
| Q1 | 16:35 `postcheck` (+ `preflight` final) | — | P5 | `postcheck\|ok`, `catalogue_parity\|true`, 11 migraciones registradas, huellas iguales | 10 min |
Fin previsto ≈ 16:50, 3 h antes de tu objetivo de las 20:00; el colchón absorbe dos desfases de una hora.
Entre franjas puedes ejecutar `preflight` (siempre permitido) para ver el estado.

## 5. Condiciones de aborto y recuperación
| Situación | Qué hacer |
|---|---|
| Compuerta fallida antes de escribir (HEAD, árbol, manifiesto, respaldo >1 h u obsoleto, minuto fuera de ventana, flujos en curso, elegibles ≠ revisados, motor ≠ MANUAL\|false\|{}) | No se escribe nada. Espera a que termine la ejecución en curso o la siguiente franja; repite **backup + fase** |
| Error dentro de una transacción | Se revierte sola. `preflight`; no reintentar sin entender la causa; el estado debe seguir en el anterior |
| Fase aplicada pero un chequeo posterior falla | Reversión en orden inverso con su autorización: `rollback-revocacion` → `rollback-d5sync` → `rollback-cerrojo` → `rollback-archivado` (restaura `5 * * * *`) |
| Consolidada aplicada y hay que deshacerla | **Sin reversión.** `delta-export` y restaurar el respaldo en un proyecto limpio; se pierde todo lo escrito tras ese respaldo salvo lo que recupere el delta; Auth se reconfigura a mano |
| Regresión crítica (ingesta, autorización, duplicados, datos editoriales, visual) | `RADARRISAS_WRITE_ENABLED=false` de inmediato y detener la ventana |
| Indicios de compromiso (incidente OAuth abierto) | Detener todo |

## 6. Procedimiento ante retrasos (puntos de decisión)
- **Slip ≤ 1 h**: repetir la franja con el mismo método (nuevo respaldo + fase).
- **17:30 sin P1 o 19:30 sin P3**: reevaluar con el objetivo del postcheck (20:00); si peligra, pasar a estado estable y posponer el resto.
- **22:09**: última ventana viable de `apply-archivado` (:06–:09 de las 22:00, antes del horizonte de 16 min del preflight a las ≈22:44). Sin tiempo para revocación y postcheck antes de las 23:00: Q2 fallaría.
- **Si a las 22:09 no se llegó a P2**: no forzar. El cron heredado archiva el evento el 23-12 a las 00:05; el resto de fases puede continuar otro día; Q2 pasa al evento del 29-12 (justo para un lanzamiento del 30-12) y se informa al propietario.
- **Si el estado es P1 (solo consolidada) o P2–P4 al final del día**: el motor sigue MANUAL|false|{}; no se promueve código; se documenta y se decide.

## 7. Validación del archivado natural (23:00)
Requisitos previos: P5 y postcheck Q1 hechos antes de las 23:00. Sin intervención manual en datos (no `UPDATE`, no ejecutar la función a mano: invalidaría el criterio (e)).
1. 22:30 `preflight`: job `*/15` con `radarrisas_archive_finished_v1`, `archived=24`, `archive_eligible|0`. 22:45: `archive_eligible|1|<md5>` (el evento del 22-12).
2. 23:00–23:05: `preflight`: `archived=25`, última ejecución `succeeded` hacia las 02:00Z (23-12), el evento ya no figura entre los vigentes; historial: ninguna otra fila archivada.
3. 23:10 `bash $P/prod-phase.sh archive-evidence $HASH` (solo lectura) → `archive-evidence.txt`: job nuevo, ejecuciones y el evento archivado ≤ 20 min tras el umbral.
4. Guarda postcheck y archive-evidence fuera del repositorio (0700). Cópialos a `supabase/production-evidence/` con `index.json` en un commit tuyo, tras la ventana, y ejecuta `check-production-promotion.mjs`.
5. Si no archivó a las 23:15: investiga `cron.job_run_details` (solo lectura), no lo fuerces; el siguiente cruce (23:30) ya quedaría fuera de los 20 min de Q2.
Entonces se acumulan: Q1 (72 h) y Q2 (168 h desde la generación); renovar P4/P5/Q1 el 28-12 según tu plan.

## 8. No incluido
Promover el código (PR, merge, despliegue), actualizar `production-migrations.json` y aprobar el lanzamiento son pasos posteriores con su propia autorización y con «Promoción: COMPATIBLE». Importante [I]: los workflows integrados
ejecutan `check-engine-locked.mjs`; llegarían a `main` solo después del cerrojo. Antes de cualquier merge, confirma que ninguna integración automática de Supabase con GitHub aplica `supabase/migrations/` al fusionar.
