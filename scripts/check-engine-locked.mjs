// Comprobación manual / posterior al despliegue / previa al ciclo del cerrojo del motor.
//   node scripts/check-engine-locked.mjs
// Solo lectura. Sale 0 únicamente con MANUAL|false|{} y cerrojo íntegro; 2 ante desviación; 3 si es indeterminado.
// No corrige la configuración ni emite señales de éxito ante un fallo.
import { appendFileSync } from 'node:fs';
import { runLockCheck, EXIT_OK } from '../lib/engine-lock-check.mjs';

const { code, result } = await runLockCheck();
const line = `Cerrojo del motor: ${result.state.toUpperCase()}${result.reasons.length ? ` (${result.reasons.join(', ')})` : ''}`;
console.log(line);
if (code !== EXIT_OK) {
  console.log(`::error::${line}. Se detienen las operaciones dependientes del motor; no se corrige automáticamente.`);
}
if (process.env.GITHUB_STEP_SUMMARY) {
  try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Cerrojo del motor\n- Estado: **${result.state}**${result.reasons.length ? `\n- Motivos: ${result.reasons.join(', ')}` : ''}\n`); } catch { /* el resumen es accesorio */ }
}
process.exit(code);
