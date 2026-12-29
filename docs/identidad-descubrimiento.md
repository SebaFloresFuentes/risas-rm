# Identidad de funciones ante cambios de enlace

Sin migraciones ni cambios en la base: solo scripts.

## Qué hace
- Renombre: misma dirección base, ninguna palabra quitada y solo se añaden palabras que ya están en recinto, dirección o comuna.
- Plan de ingesta (datos completos e incompletos): omite solo ante una coincidencia única y segura con una función publicada; si hay duda, anota el candidato.
- Ingesta: antes de crear un candidato, pregunta (sin escribir) a `radarrisas_classify_candidate_history_v2` por el enlace anterior. Solo para enlaces que llevan día y hora. Un registro solo archivado no bloquea.
- Verificador comercial: infiere el año solo si el renombre se reconoce; fecha y hora del título se siguen exigiendo.

## Límites
- No detecta una reprogramación a otra fecha u hora.
- La comprobación previa no es transaccional: la base sigue sin comparar renombres contra pendientes.
- El historial de enlaces no se guarda; requiere una migración aún no diseñada en detalle en esta rama.
- El nombre del comediante no se busca en el título de la ficha.
