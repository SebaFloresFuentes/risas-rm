import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyControlError } from '../../lib/admin-control-errors.mjs';

test('distingue conflicto administrativo de serialización real',()=>{
 const conflict=classifyControlError({code:'PT409'},false),serialization=classifyControlError({code:'40001'},true);
 assert.equal(conflict.conflict,true);assert.match(conflict.message,/cambió/);
 assert.equal(serialization.conflict,undefined);assert.match(serialization.message,/serialización/);
});
test('explica permisos, validación y comunicación incierta sin informar éxito',()=>{
 assert.match(classifyControlError({code:'42501'},false).message,/permisos/);
 assert.match(classifyControlError({code:'22023'},false).message,/inválidos/);
 const timeout=classifyControlError({message:'AbortError'},true);
 assert.equal(timeout.ok,false);assert.match(timeout.message,/resultado es desconocido/);
 assert.match(classifyControlError({message:'network failure'},false).message,/estado actual es desconocido/);
});
