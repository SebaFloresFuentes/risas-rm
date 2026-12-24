# Informe 4 — Estado de Healthchecks y regularidad de GitHub

## Lo que pude verificar [C]
- Sin acceso al panel de Healthchecks (no hay credencial en esta sesión y no corresponde buscarla). No puedo afirmar el estado del check `radarrisas-scheduler`.
- Worker `radarrisas-scheduler` existe (id `e068e59b…`); la herramienta no expone triggers ni versión. Último estado conocido [I, sesión anterior]: `crons=[]`, versión `f5eac5c6`.
- Variables del repositorio: solo `RADARRISAS_WRITE_ENABLED`; `RADARRISAS_EXTERNAL_WRITE_ENABLED` ausente.
- Último ping esperado: el despacho de prueba del 13-12 21:41Z. Con el cron retirado, un check de periodo 1 h y gracia 30 min debería figurar **caído/tarde** desde entonces si no está pausado.

## Regularidad del cron de GitHub (F6) [C]
Desde 14-12 12:00Z solo hay 5 ejecuciones programadas (14-12 13:57 y 14:55; 15-12 10:00, 11:24, 12:13), frente a ~34 esperadas (`13 * * * *`, `41 */3 * * *`, `17 12 * * *`). Todas con éxito, pero con huecos de horas. Refuerza la necesidad del programador externo.

## Pendiente del propietario
Revisar en el panel: ¿está pausado el check `radarrisas-scheduler`? ¿envía alertas por correo desde el 13-12? Si está activo sin pings, puede haber alertas falsas; pausarlo es un cambio remoto que solo haría usted.
