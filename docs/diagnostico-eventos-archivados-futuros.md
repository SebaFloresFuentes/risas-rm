# Diagnóstico (solo lectura): eventos archivados con fecha futura — 2026-12-19

Alcance: consultas `SELECT` en staging (`stckxqupsgcaifpwpshv`) y en producción (`jfvvawackvodlvhrcndl`). No se desarchivó, editó ni eliminó nada. Etiquetas: **[C]** comprobado hoy; **[I]** inferencia no probada.

## Producción [C]
29 eventos; 24 archivados (rango de fechas 2026-11-25 a 2026-12-18); **0 archivados con fecha futura**; 0 sin archivar con fecha pasada o de hoy; `events_archive` 5 filas. **No hay eventos reales afectados: no se clasifica como P0 y no bloquea la promoción por este motivo.**

## Staging [C]
43 eventos; 27 archivados; **22 archivados con fecha futura** (15 filas distintas por prefijo de nombre; todas con `created_at` entre 2026-11-27 y 2026-12-06). Todos son datos sintéticos de pruebas anteriores; ninguno es un evento real:

| Grupo | n | Fechas | Evidencia (nombres/fuente) | Creado → archivado | Candidata / decisión |
|---|---|---|---|---|---|
| `QA<hex> Artista` «Espectáculo controlado», «Sala QA» | 4 | 2029-12-11 | `example.com/staging-source-identity/…`, candidata `staging qa` aprobada | 1,1–1,4 s | candidata aprobada; 0 decisiones |
| «RadarRisas Staging QA…» / «Control staging…» | 2 | 2027-05-28, 2027-12-31 | `example.com/staging/…`; el primero con 5 observaciones comerciales | 19 s / 21 s (ambos archivados en el mismo instante) | candidata aprobada; 0 decisiones |
| `B3b3trial…` «QA Sandbox HYBRID/EXTENDED» «Palermo Teatro Bar» | 10 | 2027-01-10 | `ticketplus.cl/events/qa-sandbox-<uuid>` (no oficial) | 6,8–30 s | candidata aprobada; decisión en 7 de 10 |
| `B3b3twins…`, `B3b3interrupt1203…` | 2 + 2 | 2027-01-12 | ídem | 8–21 s | candidata aprobada; decisión en 2 |
| `QA Sandbox HYBRID b3trial000001` (slug `b3-history-…`) | 1 | 2027-01-10 | ídem; **sin candidata** | 0 s (`created_at = archived_at`: insertado ya archivado) | ninguna |
| `PRUEBA SINTETICA NO PUBLICAR` «Club San Miguel» | 1 | 2027-12-20 | `radarrisas-c2-synthetic.vercel.app/valid.json` | 9 min 15 s | candidata aprobada; 1 decisión |

Evidencia sobre el origen del archivado:
- Los nombres («QA», «B3b3trial», «Control staging», «PRUEBA SINTETICA NO PUBLICAR»), las URL de fuente (`example.com`, `qa-sandbox-…`, el sitio sintético de C.2) y la fecha de creación coinciden con las pruebas documentadas de staging (QA, B3b/B3, C.2).
- Cada evento se archivó **segundos o pocos minutos después de crearse**, y `updated_at` no cambió al archivarse (en 21 de 22 `updated_at` coincide con la creación o con el momento del insert). Es compatible con un archivado directo de `archived_at` por el propio script de la prueba para sacar el fixture del listado público.
- **Descartado [C]:** que se archivaran por una regla de fecha y después se movieran las fechas: la fecha futura estaba en el evento desde su creación (creación y archivado ocurren con la fecha ya futura y `updated_at` ≈ creación).
- **No probado [I]:** qué script o actor ejecutó cada archivado. Las tablas no registran el autor; no se atribuye una causa más allá de lo anterior.

Efecto sobre el procedimiento: estos 22 eventos ya están archivados; la regla de 202612190001 solo archiva (nunca desarchiva) y no los toca. Quedan fuera del conjunto elegible por tener `archived_at` no nulo. No requieren acción antes del lanzamiento y **no se transferirán a producción** (los fixtures sintéticos de staging nunca se transfieren). Recomendación (sin ejecutar): documentarlos como fixtures; limpiar staging solo si el propietario lo decide más adelante.

## Cierre (decisión del propietario, 2026-12-19)
El propietario acepta este diagnóstico: los 22 eventos futuros archivados en staging son fixtures sintéticos de pruebas anteriores. Queda registrado que:
- **Producción [C]** no presenta eventos futuros archivados (0 de 29 eventos; 24 archivados, todos con fecha pasada).
- **No está identificado el script responsable** del archivado histórico de los fixtures [I]; no se atribuye causa.
- **No se desarchivará, modificará ni eliminará ningún fixture.**
- El hallazgo **no constituye un bloqueo P0** para v1.0.
