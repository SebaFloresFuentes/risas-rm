// Guarda de red de las pruebas automatizadas (se precarga con --import desde
// `npm test`). Toda conexión TCP/TLS y toda resolución DNS fuera del bucle
// local falla de inmediato, aunque una prueba olvide inyectar su resolver o
// su interceptación falle. No hay variable para desactivarla: una prueba que
// necesite red externa no es una prueba automatizada de este repositorio.
import net from 'node:net';
import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';

const local = host => {
  const h = String(host ?? 'localhost').replace(/^\[|\]$/g, '').toLowerCase();
  return h === 'localhost' || h === '::1' || h === '::ffff:127.0.0.1' || /^127\.\d+\.\d+\.\d+$/.test(h);
};
const blocked = target => Object.assign(new Error(`Red externa bloqueada en pruebas: ${target}`), { code: 'ERR_TEST_NETWORK_BLOCKED' });

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function guardedConnect(...args) {
  // net.connect() entrega los argumentos ya normalizados como [opciones, cb].
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  let host, path;
  if (first && typeof first === 'object') ({ host, path } = first);
  else if (typeof first === 'string' && Number.isNaN(Number(first))) path = first;
  else host = typeof args[1] === 'string' ? args[1] : 'localhost';
  if (!path && !local(host)) {
    const error = blocked(host);
    process.nextTick(() => this.destroy(error));
    return this;
  }
  return connect.apply(this, args);
};

const lookup = dns.lookup;
dns.lookup = function guardedLookup(hostname, ...rest) {
  if (local(hostname)) return lookup.call(this, hostname, ...rest);
  const callback = rest.find(x => typeof x === 'function');
  const error = blocked(hostname);
  if (callback) process.nextTick(() => callback(error));
  else throw error;
};
const lookupPromise = dns.promises.lookup;
dns.promises.lookup = async function guardedLookupPromise(hostname, ...rest) {
  if (local(hostname)) return lookupPromise.call(this, hostname, ...rest);
  throw blocked(hostname);
};
for (const name of ['resolve', 'resolve4', 'resolve6', 'resolveAny']) {
  dns[name] = (hostname, ...rest) => { const cb = rest.find(x => typeof x === 'function'); const e = blocked(hostname); if (cb) process.nextTick(() => cb(e)); else throw e; };
  dns.promises[name] = async hostname => { throw blocked(hostname); };
}
// Los `import { lookup } from 'node:dns/promises'` deben ver la versión guardada.
syncBuiltinESMExports();
globalThis.__radarrisasNoNetwork = true;
