import test from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG_SQL, compareCatalogs, postDataSql, schemaSql } from '../dev/prod-copy.mjs';

const cat = {
  schemas: [{ name: 'private', acl: null }],
  enums: [],
  sequences: [],
  tables: [
    { name: 'public.events', acl: '{postgres=arwdDxtm/postgres,anon=r/postgres}', rls: true, force_rls: false, columns: [{ name: 'id', type: 'uuid', not_null: true, default: 'gen_random_uuid()', identity: '', generated: '' }] },
    { name: 'private.p', acl: null, rls: false, force_rls: false, columns: [{ name: 'id', type: 'uuid', not_null: true, default: null, identity: '', generated: '' }] },
  ],
  functions: [{ sig: 'f()', def: 'create function public.f() returns int language sql as $$ select 1 $$', acl: null }],
  constraints: [{ table: 'public.events', name: 'events_pkey', type: 'p', def: 'PRIMARY KEY (id)' }],
  indexes: [],
  views: [],
  triggers: [],
  policies: [],
};

test('el catálogo exportado es de solo lectura y no incluye valores de credenciales', () => {
  assert.doesNotMatch(CATALOG_SQL, /\b(insert|update|delete|create|alter|drop|grant|revoke)\b/i);
  assert.doesNotMatch(CATALOG_SQL, /rolpassword|pg_authid|vault\.decrypted/i);
});

test('el esquema crea tablas antes que funciones y los defaults después de las funciones', () => {
  const sql = schemaSql(cat);
  const table = sql.indexOf('create table "public"."events"');
  const fn = sql.indexOf('create function public.f()');
  const def = sql.indexOf('alter column "id" set default gen_random_uuid()');
  const pk = sql.indexOf('add constraint "events_pkey"');
  assert.ok(table >= 0 && table < fn && fn < def && def < pk);
  assert.equal(sql.match(/add constraint "events_pkey"/g).length, 1);
});

test('una ACL nula no se materializa y MAINTAIN se reproduce', () => {
  const sql = postDataSql({ ...cat, tables: [...cat.tables, { ...cat.tables[1], name: 'public.m', acl: '{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}' }] });
  assert.doesNotMatch(sql, /revoke all on "private"\."p"/);
  assert.doesNotMatch(sql, /revoke all on schema "private"/);
  assert.match(sql, /grant insert, select, update, delete, truncate, references, trigger, maintain on "public"\."m" to "service_role"/);
});

test('las diferencias solo de paréntesis se informan aparte y no se cuentan como iguales', () => {
  const base = { functions: [], tables: [], indexes: [], triggers: [], policies: [], views: [], migrations: [] };
  const a = { ...base, constraints: [{ name: 'c1', table: 't', def: 'CHECK (((a > 1) AND (b > 1)) AND (c > 1))' }, { name: 'c2', table: 't', def: 'CHECK (a > 1)' }] };
  const b = { ...base, constraints: [{ name: 'c1', table: 't', def: 'CHECK ((a > 1) AND (b > 1) AND (c > 1))' }, { name: 'c2', table: 't', def: 'CHECK (a > 2)' }] };
  const d = compareCatalogs(a, b).constraints;
  assert.deepEqual(d.deparseOnly, ['c1']);
  assert.deepEqual(d.different, ['c2']);
});
