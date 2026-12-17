import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import http from 'node:http';
import { once } from 'node:events';
import { lookup } from 'node:dns/promises';
import { fetchOfficialSource } from '../lib/independent-source-fetch.mjs';

// Direcciones de documentación (RFC 5737) y dominio .invalid: aunque la
// guarda fallara, no existe ningún servidor real al otro lado.
test('la guarda de red está precargada en npm test', () => {
  assert.equal(globalThis.__radarrisasNoNetwork, true);
});
test('bloquea fetch, https y DNS externos aunque falte la interceptación', async () => {
  await assert.rejects(fetch('http://192.0.2.1/'), e => /bloqueada/.test(String(e.cause?.message ?? e.message)));
  const req = https.request({ host: 'radarrisas.invalid', lookup: (_h, _o, cb) => cb(null, '192.0.2.1', 4) });
  const [error] = await once(req, 'error'); assert.equal(error.code, 'ERR_TEST_NETWORK_BLOCKED');
  await assert.rejects(lookup('radarrisas.invalid'), { code: 'ERR_TEST_NETWORK_BLOCKED' });
  // El cliente de fuentes oficiales, con su resolver por defecto, tampoco sale.
  await assert.rejects(fetchOfficialSource('Ticketealo', 'https://ticketealo.cl/calendario'), { code: 'ERR_TEST_NETWORK_BLOCKED' });
});
test('el bucle local sigue disponible para servidores de prueba', async () => {
  const server = http.createServer((_q, r) => r.end('ok')); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { assert.equal(await (await fetch(`http://127.0.0.1:${server.address().port}/`)).text(), 'ok'); }
  finally { server.close(); }
});
