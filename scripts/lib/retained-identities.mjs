import { readFile } from 'node:fs/promises';

// Claves origin|performance de los registros que la ingesta retuvo por identidad.
// Sin archivo (ejecuciones anteriores) o sin campo `retained` no hay retenidas.
// Un archivo ilegible es un error: no se asocia a ciegas.
export async function retainedIdentityKeys(url) {
  let text;
  try { text = await readFile(url, 'utf8'); } catch (error) { if (error?.code === 'ENOENT') return new Set(); throw error; }
  const data = JSON.parse(text);
  if (data.retained === undefined) return new Set();
  if (!Array.isArray(data.retained)) throw new Error('El campo retained de la ingesta no es una lista');
  return new Set(data.retained.map((item) => item?.key).filter((key) => typeof key === 'string'));
}

export function isRetainedObservation(item, retainedKeys) {
  return Boolean(item?.origin_key && item?.performance_key && retainedKeys.has(`${item.origin_key}|${item.performance_key}`));
}
