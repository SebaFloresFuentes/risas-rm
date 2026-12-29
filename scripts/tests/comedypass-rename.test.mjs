import test from 'node:test';
import assert from 'node:assert/strict';
import { isSameComedyPassProduct as same } from '../lib/comedypass-rename.mjs';

const base = 'https://comedypass.online/tienda/';
const old = `${base}alex-ortiz-23-de-enero-2230-hrs-comedy-restobar-segunda-funcion`;

test('solo el renombre «-seminario» conserva la identidad de la función', () => {
  assert.equal(same(old, old), true);
  assert.equal(same(old, `${base}alex-ortiz-23-de-enero-2230-hrs-comedy-restobar-seminario-segunda-funcion/`), true);
  assert.equal(same(`${base}x-1-enero-2000-hrs-comedy-restobar`, `${base}x-1-enero-2000-hrs-comedy-restobar-seminario/`), true);
  for (const other of [
    'https://comedypass.online/',
    `${base}alex-ortiz-23-de-enero-2230-hrs-comedy-restobar`,
    `${base}alex-ortiz-23-de-enero-2230-hrs-comedy-restobar-seminario`,
    `${base}alex-ortiz-23-de-enero-2230-hrs-comedy-restobar-segunda-funcion-2028`,
    'https://otro.cl/tienda/alex-ortiz-23-de-enero-2230-hrs-comedy-restobar-seminario-segunda-funcion',
  ]) assert.equal(same(old, other), false, other);
});
