# Fase 2 — ciclo sombra 2 de Comedy Pass: resultado (18-12-2026)

**Resultado: el ciclo NO llegó a la verificación independiente.** El job `discover` terminó en `failure` en su último paso (cobertura de fuentes) y `shadow-verify` quedó omitido (`skipped`). No se pidió aprobación de `staging-verifier`. Corrida: https://github.com/SebaFloresFuentes/risas-rm/actions/runs/50344303004 (`workflow_dispatch`, headSha `7c7c6caa964e92932792ca38930420c3919ee0b4`, despachada 14:00:03 Santiago, una sola vez).

## Controles previos [C] (13:40–14:00 Santiago)
- Remoto `codex/fase2-p0` = `7c7c6ca…`; `main` = `1cff3d3…` (sin cambios); origin correcto; 0 ejecuciones `in_progress/queued/waiting`; entornos `production`, `staging`, `staging-verifier` presentes (rechequeo de remoto y ejecuciones en el último segundo: igual).
- Staging: motor `MANUAL|false|{}` rev54; 43 eventos `98c9c5b1e4353c5646510912108bf0aa`; decididas 40 `364833ad2bf2e50149f4c0d1ccfb9445`; approved 37 / pending 338 / rejected 3; observaciones 1583; verificaciones 180; 0 identidades duplicadas; 90 vínculos D5. Línea base guardada (0700/0600) en `~/RadarRisas-backups/staging/fase2-ciclo2/`.

## `discover` [C]
- Sincronización: 170 planeados, 168 completados, **2 retenciones** de identidad (≤ 10, motivo permitido), 0 errores, **0 violaciones**; modo write, `ok_with_warnings`. Evidencia: 101 observaciones procesadas, 0 errores.
- Fuentes: Ticketplus, PuntoTicket, Club San Miguel, Ticketealo, Palermo = `success`; **Comedy Pass = `incomplete`** (1 error, 135 encontradas, 112 futuras, 136 URL).
- Causa del fallo [C]: en Comedy Pass, la URL 83/136 (`…/tienda/tirotallas-18-diciembre-2000-hrs-happy-people-santiago/`) devolvió **HTTP 404**; el paso final del job («Una o más fuentes no tienen cobertura verificada») trata `incomplete` como fallo y sale con código 1. Causa del 404 en origen (ficha retirada/no publicada) [I]: no investigada. Es un control de seguridad funcionando como se diseñó; no se flexibilizó nada.
- Efecto sobre la corrida [C]: la ingesta ya había escrito antes del paso fallido (no es transaccional con ese chequeo): +1 candidata, +101 observaciones.

## Estado de staging tras la corrida [C] (SELECT)
Motor `MANUAL|false|{}` rev54 · 43 eventos, huella idéntica · decididas 40, huella idéntica · approved 37 / **pending 339 (+1)** / rejected 3 · observaciones **1684 (+101)** · verificaciones 180 (+0) · 0 identidades duplicadas · 90 vínculos D5 activos · decisiones automáticas 29 (12 `published` históricas, sin cambio). `main` y `codex/fase2-p0` sin cambios; ninguna ejecución inesperada.

## Métricas del plan (§5)
No evaluables: no hubo verificación (0 GET del verificador, 0 verified/mismatch, sin repetibilidad). 0 publicaciones; huellas y motor sin cambios.

## Qué NO se hizo
No se reintentó ni se volvió a despachar (la autorización cubría un único despacho); no se descargó ningún artefacto; no se tocó el código, el workflow ni `main`; no se pidió aprobación del verificador.

## Decisión pendiente del propietario
El ciclo 2 sigue sin ejecutarse. Opciones (ninguna asumida): (1) autorizar otro despacho idéntico en nueva ventana, esperando que la ficha 404 ya no figure en la cartelera; (2) decidir antes si una ficha 404 aislada debe tratarse como hueco puntual y no como fuente `incomplete` (cambio de workflow/ingesta, con tests y autorización; toca el criterio de cobertura, por lo que no se propone relajarlo sin decisión documentada).
