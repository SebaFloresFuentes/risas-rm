import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const script=new URL('../verify-independent-source-staging.mjs',import.meta.url).pathname;
const id='333fbf77-6087-4f67-89e3-609e0fda6598';
const base={PATH:process.env.PATH,NEXT_PUBLIC_SUPABASE_URL:'https://stckxqupsgcaifpwpshv.supabase.co',RADARRISAS_EXPECTED_SUPABASE_PROJECT:'stckxqupsgcaifpwpshv',RADARRISAS_VERIFIER_EXPECTED_SUB:'d0c13514-ed46-4c6d-bd33-4432271e2c75',SUPABASE_PUBLISHABLE_KEY:'dummy',SUPABASE_VERIFIER_EMAIL:'verifier@example.invalid',SUPABASE_VERIFIER_PASSWORD:'dummy'};
function run(env){return spawnSync(process.execPath,[script,id],{env,encoding:'utf8',timeout:3000});}
test('el verificador rechaza otro proyecto antes de autenticarse',()=>{
 const r=run({...base,NEXT_PUBLIC_SUPABASE_URL:'https://jfvvawackvodlvhrcndl.supabase.co'});assert.notEqual(r.status,0);assert.match(r.stderr,/Solo staging/);
});
test('rechaza credenciales de ingesta o service-role en su entorno',()=>{
 for(const key of ['SUPABASE_AUTOMATION_EMAIL','SUPABASE_AUTOMATION_PASSWORD','SUPABASE_SERVICE_ROLE_KEY']){const r=run({...base,[key]:'dummy'});assert.notEqual(r.status,0);assert.match(r.stderr,/credenciales de otra identidad/);}
});
test('sin identidad y credenciales exclusivas no hay fallback',()=>{
 const r=run({...base,SUPABASE_VERIFIER_PASSWORD:''});assert.notEqual(r.status,0);assert.match(r.stderr,/Faltan credenciales/);
});
test('prueba transaccional de staging exige habilitación explícita',()=>{
 const target=new URL('../test-automatic-draft-transaction-staging.mjs',import.meta.url).pathname;
 const r=spawnSync(process.execPath,[target],{env:{PATH:process.env.PATH},encoding:'utf8',timeout:3000});
 assert.notEqual(r.status,0);assert.match(r.stderr,/habilitar explícitamente/);
});
