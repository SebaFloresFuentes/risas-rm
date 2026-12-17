# Propuestas posteriores a R4 (borradores locales; R4 sigue NO validada)
| | Documento | Qué es | Requiere para implementarse |
|---|---|---|---|
| A | [A-revision-editorial-r4.html](A-revision-editorial-r4.html) | Revisor HTML estático (sin red) de los 3 grupos y las 13 candidatas nuevas; registra decisiones en el navegador y las exporta (JSON/CSV) sin tocar la base | Nada: ya utilizable. Aplicar las decisiones es un paso posterior autorizado |
| B | [B-recuperacion-shadow-verify-r4.md](B-recuperacion-shadow-verify-r4.md) | Ejecutar solo `shadow-verify` sobre la corrida 49937563816 sin nueva ingesta | Cambio del flujo + commit/push + divergencia de rama + aprobación del despacho y de `staging-verifier` |
| C | [C-tolerancia-fallos-por-fuente.md](C-tolerancia-fallos-por-fuente.md) | Verificar fuentes completas aunque otra falle, manteniendo el resultado global rojo | Cambio del flujo y scripts + pruebas + commit/push |
| D | [D-ticketplus-retirada-vs-error.md](D-ticketplus-retirada-vs-error.md) | Diagnóstico de fichas retiradas vs. errores de extracción, sin relajar la cobertura | Script de diagnóstico + pruebas; fase 1 solo informativa |
No se modificó código ejecutable ni datos; sin commits, push, deploy, migraciones ni despachos; las verificaciones vigentes se dejan expirar (~23:10 del 16-12).
