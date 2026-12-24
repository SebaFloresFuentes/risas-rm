# Comprobación posterior al despliegue y previa a cada ciclo del cerrojo del motor

Objetivo: tras cada despliegue o migración, y antes de cada ciclo, confirmar que el motor sigue en MANUAL|false|{} con el cerrojo íntegro. Solo lectura; no corrige nada.

## Automática (previa a cada ciclo)
Los cuatro workflows (`discover-events`, `verify-commercial`, `staging-discover-events`, `staging-verify-commercial`) ejecutan `node scripts/check-engine-locked.mjs` justo después de `npm ci` y antes de cualquier prueba, descubrimiento, ingesta o verificación. Código de salida: 0 correcto; 2 desviación; 3 indeterminado (sin red, credenciales, RPC ausente, respuesta inválida). Ante ≠0 el job falla, no corre ningún paso posterior y el aviso de Healthchecks existente envía `/fail`.

## Posterior a un despliegue o migración (procedimiento, ejecutado por quien despliega)
1. Con las credenciales técnicas ya existentes del entorno (nunca se imprimen): `npm run check:engine-lock` (equivale a `node scripts/check-engine-locked.mjs`).
2. Esperado: `Cerrojo del motor: OK` y salida 0. Cualquier otra salida detiene el despliegue: no se activan ciclos ni se reanuda la automatización hasta revisar el motivo impreso (`config_rows_not_one`, `config_not_manual_false_empty`, `lock_released`, `lock_record_missing`, `lock_triggers_missing_or_disabled`).
3. En `/admin/control` (administrador): debe verse el aviso «bloqueada en v1.0» y no el formulario de activación; la parada de emergencia sigue disponible.
4. Registrar fecha, entorno y resultado en `STATUS.md`.
Orden en producción: aplicar `202612200001` → fusionar código → ejecutar este procedimiento → permitir el siguiente ciclo. El próximo ciclo programado repite la comprobación de forma automática.

## Límite
No hay un disparador automático de GitHub por despliegue de Vercel: la comprobación posterior al despliegue es este procedimiento y, a continuación, la comprobación previa del siguiente ciclo. Un disparador `deployment_status` requeriría un workflow nuevo y su autorización.
