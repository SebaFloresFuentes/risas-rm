// Copia de ensayo de producción SIN contraseña de PostgreSQL ni escrituras:
// exportación de solo lectura (catálogo efectivo + datos + huellas) y
// reconstrucción en PostgreSQL 17 aislado (Docker --network none).
//
//   node scripts/dev/prod-copy.mjs export cli <ref> <dir>          # supabase db query --remote=<ref> --read-only
//   node scripts/dev/prod-copy.mjs export container <nombre> <dir> # ensayo: contenedor local restaurado
//   node scripts/dev/prod-copy.mjs rebuild <dir-export> <dir-trabajo> [--consolidated <sql>] [--versioned]
//
// No es un respaldo integral: no incluye Auth (salvo los id de auth.users para
// la integridad referencial), roles reales con sus atributos, configuración del
// proyecto, extensiones gestionadas, Storage, Realtime ni secretos.
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, chmodSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SCHEMAS = ['public', 'private'];
const sq = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sha = (t) => createHash('sha256').update(t).digest('hex');
const inSchemas = (col) => `${col} in (${SCHEMAS.map(sq).join(',')})`;

// Catálogo efectivo (solo lectura). Una fila JSON.
export const CATALOG_SQL = `select json_build_object(
 'server_version', current_setting('server_version_num'),
 'migrations', (select coalesce(json_agg(json_build_object('version',version,'name',name) order by version),'[]') from supabase_migrations.schema_migrations),
 'schemas', (select coalesce(json_agg(json_build_object('name',nspname,'acl',nspacl::text) order by nspname),'[]') from pg_namespace where ${inSchemas('nspname')}),
 'extensions', (select coalesce(json_agg(json_build_object('name',e.extname,'schema',n.nspname,'version',e.extversion) order by e.extname),'[]') from pg_extension e join pg_namespace n on n.oid=e.extnamespace),
 'enums', (select coalesce(json_agg(json_build_object('name',n.nspname||'.'||t.typname,'labels',(select json_agg(enumlabel order by enumsortorder) from pg_enum where enumtypid=t.oid)) order by 1),'[]') from pg_type t join pg_namespace n on n.oid=t.typnamespace where t.typtype='e' and ${inSchemas('n.nspname')}),
 'other_types', (select count(*) from pg_type t join pg_namespace n on n.oid=t.typnamespace where t.typtype in ('d','c') and ${inSchemas('n.nspname')} and not exists (select 1 from pg_class c where c.reltype=t.oid)),
 'sequences', (select coalesce(json_agg(json_build_object('name',n.nspname||'.'||c.relname,'acl',c.relacl::text) order by 1),'[]') from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='S' and ${inSchemas('n.nspname')}),
 'tables', (select coalesce(json_agg(json_build_object('name',n.nspname||'.'||c.relname,'kind',c.relkind,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'acl',c.relacl::text,
    'columns',(select json_agg(json_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid),'identity',a.attidentity,'generated',a.attgenerated) order by a.attnum) from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped)) order by 1),'[]')
   from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p') and ${inSchemas('n.nspname')}),
 'views', (select coalesce(json_agg(json_build_object('name',n.nspname||'.'||c.relname,'def',pg_get_viewdef(c.oid),'acl',c.relacl::text,'options',c.reloptions) order by 1),'[]') from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='v' and ${inSchemas('n.nspname')}),
 'constraints', (select coalesce(json_agg(json_build_object('table',conrelid::regclass::text,'name',conname,'type',contype,'def',pg_get_constraintdef(oid)) order by conrelid::regclass::text,conname),'[]') from pg_constraint where connamespace in (select oid from pg_namespace where ${inSchemas('nspname')}) and conrelid<>0),
 'indexes', (select coalesce(json_agg(json_build_object('name',i.indexrelid::regclass::text,'def',pg_get_indexdef(i.indexrelid)) order by 1),'[]') from pg_index i join pg_class c on c.oid=i.indrelid join pg_namespace n on n.oid=c.relnamespace where ${inSchemas('n.nspname')} and not exists (select 1 from pg_constraint k where k.conindid=i.indexrelid)),
 'functions', (select coalesce(json_agg(json_build_object('sig',p.oid::regprocedure::text,'def',pg_get_functiondef(p.oid),'md5',md5(pg_get_functiondef(p.oid)),'acl',p.proacl::text,'secdef',p.prosecdef,'owner',pg_get_userbyid(p.proowner)) order by p.oid::regprocedure::text),'[]') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where ${inSchemas('n.nspname')} and p.prokind in ('f','p') and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')),
 'triggers', (select coalesce(json_agg(json_build_object('table',t.tgrelid::regclass::text,'name',t.tgname,'enabled',t.tgenabled,'def',pg_get_triggerdef(t.oid)) order by 1,2),'[]') from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and ${inSchemas('n.nspname')}),
 'policies', (select coalesce(json_agg(json_build_object('table',schemaname||'.'||tablename,'name',policyname,'permissive',permissive,'roles',roles,'cmd',cmd,'qual',qual,'with_check',with_check) order by 1,2),'[]') from pg_policies where ${inSchemas('schemaname')}),
 'roles', (select coalesce(json_agg(rolname order by rolname),'[]') from pg_roles where rolname in ('anon','authenticated','service_role','authenticator','supabase_auth_admin','radarrisas_automation','radarrisas_verifier')),
 'auth_hook_functions', (select coalesce(json_agg(p.oid::regprocedure::text order by 1),'[]') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='auth'),
 'default_acl', (select count(*) from pg_default_acl)
)::text as catalog`;

// Huella de datos (también sirve para detectar escrituras concurrentes).
export const DATA_FP_SQL = `select coalesce(json_agg(json_build_object('table',t,'count',(xpath('/row/c/text()',query_to_xml(format('select count(*) as c from %s',t),false,true,'')))[1]::text,
 'md5',(xpath('/row/h/text()',query_to_xml(format('select md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) order by to_jsonb(x)::text),'''')) as h from %s x',t),false,true,'')))[1]::text) order by t),'[]')::text as fp
 from (select (n.nspname||'.'||c.relname) as t from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p') and ${inSchemas('n.nspname')}) s`;

const tableDataSql = (t) => `select coalesce(json_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]')::text as rows from ${t} x`;
const AUTH_IDS_SQL = `select coalesce(json_agg(id order by id),'[]')::text as ids from auth.users`;

function cliQuery(ref, sql) {
  const r = spawnSync('supabase', ['db', 'query', `--remote=${ref}`, '--read-only', '--output-format', 'json', sql], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('la consulta de solo lectura falló (sin detalle para no exponer datos)');
  const t = r.stdout; const i = Math.min(...['{', '['].map((c) => t.indexOf(c)).filter((n) => n >= 0));
  const v = JSON.parse(t.slice(i)); const rows = Array.isArray(v) ? v : v.rows;
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error('salida de la CLI no reconocida');
  return Object.values(rows[0])[0];
}
const docker = (args, input, allowFailure = false) => {
  const r = spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 512 * 1024 * 1024 });
  if (r.status !== 0 && !allowFailure) throw new Error(`docker ${args[0]}: ${(r.stderr || r.stdout).slice(0, 1500)}`);
  return r;
};
const containerQuery = (name, sql) => docker(['exec', '-i', name, 'psql', '-U', 'postgres', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1'], `begin transaction read only;\n${sql};\nrollback;\n`).stdout.trim();

function writeSecure(dir, file, text) {
  writeFileSync(join(dir, file), text, { mode: 0o600 });
  return { file, sha256: sha(text), bytes: Buffer.byteLength(text) };
}

export function exportCopy(kind, target, dir) {
  if (existsSync(dir) && readdirSync(dir).length) throw new Error('el directorio de exportación debe estar vacío');
  mkdirSync(dir, { recursive: true, mode: 0o700 }); chmodSync(dir, 0o700);
  const q = kind === 'cli' ? (sql) => cliQuery(target, sql) : (sql) => containerQuery(target, sql);
  const before = q(DATA_FP_SQL);
  const catalogBefore = q(CATALOG_SQL);
  const tables = JSON.parse(before).map((x) => x.table);
  const files = [writeSecure(dir, 'catalog.json', catalogBefore)];
  for (const t of tables) files.push(writeSecure(dir, `data-${t}.json`, q(tableDataSql(t))));
  files.push(writeSecure(dir, 'auth-user-ids.json', q(AUTH_IDS_SQL)));
  const after = q(DATA_FP_SQL);
  const catalogAfter = q(CATALOG_SQL);
  const consistent = before === after && sha(catalogBefore) === sha(catalogAfter);
  files.push(writeSecure(dir, 'data-fingerprint.json', after));
  const manifest = { kind: 'radarrisas-readonly-copy-export', source: kind === 'cli' ? `supabase:${target}` : 'container-rehearsal', exportedAt: new Date().toISOString(),
    consistent, tables: tables.length, files, limitations: ['sin Auth salvo id de auth.users', 'sin atributos reales de roles', 'sin configuración del proyecto ni extensiones gestionadas', 'sin Storage/Realtime/secretos', 'propietario local postgres'] };
  writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
  writeFileSync(join(dir, 'SHA256SUMS'), files.map((f) => `${f.sha256}  ${f.file}`).join('\n') + '\n', { mode: 0o600 });
  if (!consistent) throw new Error('exportación descartada: los datos o el catálogo cambiaron durante la exportación');
  return manifest;
}

// --- Reconstrucción ---------------------------------------------------------
const ident = (qualified) => qualified.split('.').map((p) => `"${p.replace(/^"|"$/g, '')}"`).join('.');
function aclGrants(acl, objectSql, kind) {
  if (!acl) return [];
  const out = [];
  for (const item of acl.replace(/^\{|\}$/g, '').split(',').filter(Boolean)) {
    const m = item.replace(/^"|"$/g, '').match(/^(.*)=([a-zA-Z*]*)\/.*$/); if (!m) continue;
    const grantee = m[1] === '' ? 'public' : `"${m[1]}"`;
    const map = kind === 'function' ? { X: 'execute' } : kind === 'schema' ? { U: 'usage', C: 'create' } : kind === 'sequence' ? { r: 'select', w: 'update', U: 'usage' } : { r: 'select', a: 'insert', w: 'update', d: 'delete', D: 'truncate', x: 'references', t: 'trigger', m: 'maintain' };
    const privs = [...m[2].replace(/\*/g, '')].map((c) => map[c]).filter(Boolean);
    if (privs.length) out.push(`grant ${privs.join(', ')} on ${objectSql} to ${grantee};`);
  }
  return out;
}

// Sustitutos mínimos de lo que gestiona Supabase (roles sin login y auth.users solo con id). No son Auth real.
export function stubSql() {
  const out = [];
  for (const r of ['anon', 'authenticated', 'service_role', 'authenticator', 'supabase_auth_admin', 'radarrisas_automation', 'radarrisas_verifier', 'supabase_admin'])
    out.push(`do $r$ begin if not exists (select 1 from pg_roles where rolname='${r}') then create role "${r}" nologin; end if; end $r$;`);
  out.push('create schema if not exists auth;', 'create table if not exists auth.users (id uuid primary key);',
    `create or replace function auth.jwt() returns jsonb language sql stable set search_path='' as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;`,
    `create or replace function auth.uid() returns uuid language sql stable set search_path='' as $$ select nullif(auth.jwt()->>'sub', '')::uuid $$;`,
    `create or replace function auth.role() returns text language sql stable set search_path='' as $$ select auth.jwt()->>'role' $$;`,
    `create or replace function auth.email() returns text language sql stable set search_path='' as $$ select auth.jwt()->>'email' $$;`,
    'create schema if not exists extensions;', 'create extension if not exists pgcrypto with schema extensions;', 'create extension if not exists "uuid-ossp" with schema extensions;');
  return out.join('\n');
}

export function schemaSql(cat) {
  const out = ['set check_function_bodies = off;', stubSql()];
  for (const s of cat.schemas) out.push(`create schema if not exists "${s.name}";`);
  for (const e of cat.enums) out.push(`create type ${ident(e.name)} as enum (${e.labels.map(sq).join(', ')});`);
  for (const s of cat.sequences) out.push(`create sequence if not exists ${ident(s.name)};`);
  for (const t of cat.tables) {
    const cols = t.columns.map((c) => `"${c.name}" ${c.type}${c.generated === 's' ? ` generated always as (${c.default}) stored` : ''}${c.identity === 'a' ? ' generated always as identity' : c.identity === 'd' ? ' generated by default as identity' : ''}${c.not_null ? ' not null' : ''}`);
    out.push(`create table ${ident(t.name)} (${cols.join(', ')});`);
  }
  // Funciones después de las tablas (tipos de fila) y defaults después de las funciones.
  for (const f of cat.functions) out.push(`${f.def};`);
  for (const t of cat.tables) for (const c of t.columns) if (c.default && !c.generated && !c.identity) out.push(`alter table ${ident(t.name)} alter column "${c.name}" set default ${c.default};`);
  for (const k of cat.constraints.filter((k) => ['p', 'u', 'c', 'x'].includes(k.type))) out.push(`alter table ${k.table} add constraint "${k.name}" ${k.def};`);
  for (const i of cat.indexes) out.push(`${i.def};`);
  return out.join('\n');
}

export function postDataSql(cat) {
  const out = [];
  for (const k of cat.constraints.filter((k) => k.type === 'f')) out.push(`alter table ${k.table} add constraint "${k.name}" ${k.def} not valid;`, `alter table ${k.table} validate constraint "${k.name}";`);
  for (const v of cat.views) out.push(`create view ${ident(v.name)}${v.options ? ` with (${v.options.join(', ')})` : ''} as ${v.def}`);
  for (const t of cat.triggers) out.push(`${t.def};`, ...(t.enabled === 'D' ? [`alter table ${t.table} disable trigger "${t.name}";`] : []));
  for (const t of cat.tables) {
    if (t.rls) out.push(`alter table ${ident(t.name)} enable row level security;`);
    if (t.force_rls) out.push(`alter table ${ident(t.name)} force row level security;`);
  }
  for (const p of cat.policies) {
    const roles = p.roles.map((r) => (r === 'public' ? 'public' : `"${r}"`)).join(', ');
    out.push(`create policy "${p.name}" on ${p.table} as ${p.permissive.toLowerCase()} for ${p.cmd.toLowerCase()} to ${roles}${p.qual ? ` using (${p.qual})` : ''}${p.with_check ? ` with check (${p.with_check})` : ''};`);
  }
  for (const s of cat.schemas) if (s.acl) out.push(`revoke all on schema "${s.name}" from public;`, ...aclGrants(s.acl, `schema "${s.name}"`, 'schema'));
  for (const t of [...cat.tables, ...cat.views]) if (t.acl) out.push(`revoke all on ${ident(t.name)} from public, anon, authenticated, service_role;`, ...aclGrants(t.acl, ident(t.name), 'table'));
  for (const s of cat.sequences) out.push(...aclGrants(s.acl, `sequence ${ident(s.name)}`, 'sequence'));
  for (const f of cat.functions) if (f.acl) out.push(`revoke all on function ${f.sig} from public;`, ...aclGrants(f.acl, `function ${f.sig}`, 'function'));
  return out.join('\n');
}

function withContainer(fn) {
  const name = `radarrisas-prodcopy-${randomUUID().slice(0, 8)}`;
  docker(['run', '-d', '--rm', '--network', 'none', '--name', name, '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-e', 'TZ=UTC', '-e', 'PGTZ=UTC', 'postgres:17-alpine']);
  const remove = () => { docker(['rm', '-f', name], undefined, true); };
  let removeNow = true;
  try {
    for (let i = 0, ok = 0; ok < 3; i++) { if (i > 80) throw new Error('PostgreSQL no disponible'); ok = docker(['exec', name, 'pg_isready', '-U', 'postgres'], undefined, true).status === 0 ? ok + 1 : 0; spawnSync('sleep', ['0.5']); }
    const sql = (text) => docker(['exec', '-i', name, 'psql', '-U', 'postgres', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1'], `set timezone='UTC';\n${text}`).stdout.trim();
    const sqlTry = (text) => { const r = docker(['exec', '-i', name, 'psql', '-U', 'postgres', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1'], text, true); return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr.trim().slice(0, 800) }; };
    const result = fn({ name, sql, sqlTry });
    // Una función asíncrona conserva el contenedor hasta que termina.
    if (result && typeof result.then === 'function') { removeNow = false; return result.finally(remove); }
    return result;
  } finally { if (removeNow) remove(); }
}

function loadData(sql, dir, cat) {
  sql(`insert into auth.users(id) select (jsonb_array_elements_text($j$${readFileSync(join(dir, 'auth-user-ids.json'), 'utf8')}$j$::jsonb))::uuid;`);
  const parts = ['set session_replication_role = replica;'];
  for (const t of cat.tables) {
    const text = readFileSync(join(dir, `data-${t.name}.json`), 'utf8');
    if (text.includes('$d$')) throw new Error(`delimitador presente en los datos de ${t.name}`);
    const cols = t.columns.filter((c) => !c.generated).map((c) => `"${c.name}"`).join(', ');
    parts.push(`insert into ${ident(t.name)} (${cols}) overriding system value select ${cols} from jsonb_populate_recordset(null::${ident(t.name)}, $d$${text}$d$::jsonb);`);
  }
  parts.push('set session_replication_role = origin;');
  sql(parts.join('\n'));
}

// Restaura una exportación verificada en un PostgreSQL sin red y entrega sql/sqlTry al llamador.
export function withRestoredCopy(exportDir, fn) {
  const sums = readFileSync(join(exportDir, 'SHA256SUMS'), 'utf8').trim().split('\n');
  for (const line of sums) { const [h, f] = line.split(/\s+/); if (sha(readFileSync(join(exportDir, f), 'utf8')) !== h) throw new Error(`suma alterada: ${f}`); }
  const cat = JSON.parse(readFileSync(join(exportDir, 'catalog.json'), 'utf8'));
  return withContainer(({ sql, sqlTry }) => {
    sql(schemaSql(cat));
    sql('create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations(version text primary key, name text, statements text[]);');
    loadData(sql, exportDir, cat);
    const post = sqlTry(postDataSql(cat));
    if (!post.ok) throw new Error(`restauración: ${post.err}`);
    if (sql(DATA_FP_SQL) !== readFileSync(join(exportDir, 'data-fingerprint.json'), 'utf8')) throw new Error('la copia restaurada no coincide con la exportación');
    return fn({ sql, sqlTry, cat });
  });
}

const diffKeys = (a, b, key, val) => {
  const A = new Map(a.map((x) => [x[key], val(x)])), B = new Map(b.map((x) => [x[key], val(x)]));
  // Solo paréntesis/espacios distintos (deparse entre versiones de servidor): se informa aparte, nunca se oculta.
  const bare = (x) => String(x).replace(/[()\s]/g, '');
  const changed = [...A.keys()].filter((k) => B.has(k) && A.get(k) !== B.get(k));
  const deparseOnly = changed.filter((k) => bare(A.get(k)) === bare(B.get(k)));
  const different = changed.filter((k) => !deparseOnly.includes(k));
  const firstDiff = (x, y) => { let i = 0; while (i < x.length && x[i] === y[i]) i++; return { export: x.slice(Math.max(0, i - 80), i + 160), local: y.slice(Math.max(0, i - 80), i + 160) }; };
  return { onlyExport: [...A.keys()].filter((k) => !B.has(k)), onlyLocal: [...B.keys()].filter((k) => !A.has(k)), different, deparseOnly, details: Object.fromEntries(changed.slice(0, 40).map((k) => [k, firstDiff(String(A.get(k)), String(B.get(k)))])) };
};
export function compareCatalogs(exp, loc) {
  return {
    functions: diffKeys(exp.functions, loc.functions, 'sig', (f) => `${f.md5}|${f.acl}|${f.secdef}`),
    tables: diffKeys(exp.tables, loc.tables, 'name', (t) => JSON.stringify([t.columns, t.rls, t.force_rls, t.acl])),
    constraints: diffKeys(exp.constraints, loc.constraints, 'name', (k) => `${k.table}|${k.def}`),
    indexes: diffKeys(exp.indexes, loc.indexes, 'name', (i) => i.def),
    triggers: diffKeys(exp.triggers, loc.triggers, 'name', (t) => `${t.def}|${t.enabled}`),
    policies: diffKeys(exp.policies, loc.policies, 'name', (p) => JSON.stringify(p)),
    views: diffKeys(exp.views, loc.views, 'name', (v) => `${v.def}|${v.acl}`),
    migrations: diffKeys(exp.migrations, loc.migrations ?? [], 'version', (m) => m.name),
  };
}
const countDiffs = (c) => Object.values(c).reduce((a, d) => a + d.onlyExport.length + d.onlyLocal.length + d.different.length, 0);

const CHECKS_SQL = `select json_build_object(
 'engine',(select string_agg(mode||'|'||enabled||'|'||authorized_sources::text, ';') from public.automatic_publishing_config),
 'hold013',(select position('mvp_date_not_confirmed' in pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure))>0),
 'anon_publish',(select has_function_privilege('anon','public.radarrisas_publish_verified_candidate_v1(uuid,uuid)','execute')),
 'dup_events',(select count(*) from (select comedian,show,event_date,event_time,venue from public.events where archived_at is null group by 1,2,3,4,5 having count(*)>1) d),
 'dup_pending',(select count(*) from (select discovery_key from public.event_candidates where review_status='pending' and discovery_key is not null group by 1 having count(*)>1) d)
)::text`;

export function rebuild(exportDir, workDir, { consolidated = null, versioned = false } = {}) {
  const sums = readFileSync(join(exportDir, 'SHA256SUMS'), 'utf8').trim().split('\n');
  for (const line of sums) { const [h, f] = line.split(/\s+/); if (sha(readFileSync(join(exportDir, f), 'utf8')) !== h) throw new Error(`suma alterada: ${f}`); }
  const cat = JSON.parse(readFileSync(join(exportDir, 'catalog.json'), 'utf8'));
  const exportedFp = readFileSync(join(exportDir, 'data-fingerprint.json'), 'utf8');
  mkdirSync(workDir, { recursive: true, mode: 0o700 });
  const report = { kind: 'radarrisas-readonly-copy-rebuild', at: new Date().toISOString(), exportDir, sourceServerVersion: cat.server_version, migrations: cat.migrations.length, nonReproducible: [] };
  if (cat.other_types > 0) report.nonReproducible.push(`${cat.other_types} tipos de dominio o compuestos no reconstruidos`);
  if (cat.sequences.length) report.nonReproducible.push(`${cat.sequences.length} secuencias sin su valor actual (no exportado)`);
  if (cat.default_acl > 0) report.nonReproducible.push(`${cat.default_acl} privilegios por defecto (pg_default_acl) no reconstruidos`);
  const nonCore = cat.extensions.filter((e) => !['plpgsql', 'pgcrypto', 'uuid-ossp'].includes(e.name)).map((e) => e.name);
  if (nonCore.length) report.nonReproducible.push(`extensiones gestionadas no instaladas en la copia: ${nonCore.join(', ')}`);
  const once = (applyConsolidated) => withContainer(({ sql, sqlTry }) => {
    sql(schemaSql(cat));
    sql('create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations(version text primary key, name text, statements text[]);');
    sql(`insert into supabase_migrations.schema_migrations(version,name) select x->>'version', x->>'name' from jsonb_array_elements($m$${JSON.stringify(cat.migrations)}$m$::jsonb) x;`);
    loadData(sql, exportDir, cat);
    const fk = sqlTry(postDataSql(cat));
    if (!fk.ok) throw new Error(`integridad, restricciones o permisos: ${fk.err}`);
    const fp = sql(DATA_FP_SQL);
    const local = JSON.parse(sql(CATALOG_SQL.replace("'auth_hook_functions'", "'auth_hook_functions_local'")));
    const out = { dataIdentical: fp === exportedFp, catalogDiff: compareCatalogs(cat, local), fpSha: sha(fp) };
    out.catalogDiffCount = countDiffs(out.catalogDiff);
    if (applyConsolidated) {
      const pre = sql(CHECKS_SQL.replace(/'engine'[\s\S]*?'dup_events'/, "'dup_events'"));
      const preOriginal = Object.fromEntries(cat.tables.map((t) => [t.name, sql(`select count(*)||':'||md5(coalesce(string_agg(r::text, chr(10) order by r::text), '')) from (select to_jsonb(x) r from (select ${t.columns.map((c) => `"${c.name}"`).join(', ')} from ${ident(t.name)}) x) y`)]));
      const r = sqlTry(readFileSync(applyConsolidated, 'utf8'));
      out.consolidated = { applied: r.ok, error: r.ok ? null : r.err };
      if (r.ok) {
        const after = sql(DATA_FP_SQL);
        const before = new Map(JSON.parse(fp).map((x) => [x.table, x]));
        out.consolidated.checks = JSON.parse(sql(CHECKS_SQL));
        out.consolidated.preDuplicates = JSON.parse(pre);
        out.consolidated.dataChangedTables = JSON.parse(after).filter((x) => before.has(x.table) && (before.get(x.table).md5 !== x.md5 || before.get(x.table).count !== x.count)).map((x) => x.table);
        out.consolidated.newTables = JSON.parse(after).filter((x) => !before.has(x.table)).map((x) => `${x.table}:${x.count}`);
        const rpcs = ['radarrisas_ingest_candidate_v1', 'radarrisas_ingest_incomplete_candidate_v1', 'radarrisas_classify_candidate_history_v2', 'radarrisas_apply_commercial_observation_v1', 'radarrisas_queue_weak_identity_v1', 'radarrisas_ingest_source_candidate_v1', 'radarrisas_archive_expired_events_v1'];
        out.consolidated.productionRpcs = JSON.parse(sql(`select coalesce(json_object_agg(n, coalesce((select bool_or(has_function_privilege('radarrisas_automation', p.oid, 'execute')) from pg_proc p where p.proname=n and p.pronamespace='public'::regnamespace), false)),'{}')::text from unnest(array[${rpcs.map(sq).join(',')}]) n`));
        out.consolidated.anonAdminRpcs = JSON.parse(sql(`select coalesce(json_agg(p.oid::regprocedure::text),'[]')::text from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'radarrisas_admin_%' and has_function_privilege('anon', p.oid, 'execute')`));
        // Conservación por columnas originales: las columnas nuevas cambian to_jsonb aunque los datos no cambien.
        out.consolidated.originalColumnsPreserved = Object.fromEntries(out.consolidated.dataChangedTables.map((tn) => {
          const t = cat.tables.find((x) => x.name === tn);
          const cols = t.columns.map((c) => `"${c.name}"`).join(', ');
          const h = (src) => sql(`select count(*)||':'||md5(coalesce(string_agg(r::text, chr(10) order by r::text), '')) from (select to_jsonb(x) r from (select ${cols} from ${src}) x) y`);
          return [tn, h(ident(tn)) === preOriginal[tn]];
        }));
        // Compatibilidad con el trabajo pg_cron productivo (SELECT public.archive_expired_events()), sin confirmar.
        const cron = sqlTry('begin; select public.archive_expired_events(); rollback;');
        out.consolidated.pgCronArchiveCompatible = cron.ok ? true : cron.err;
        const second = sqlTry(readFileSync(applyConsolidated, 'utf8'));
        out.consolidated.secondApplication = second.ok ? 'aceptada' : `rechazada: ${second.err.split('\n')[0]}`;
      }
    }
    return out;
  });
  report.first = once(consolidated);
  report.second = once(null); // recuperación / reproducibilidad: copia nueva desde la misma exportación
  report.reproducible = report.first.fpSha === report.second.fpSha && report.second.dataIdentical;
  report.recoveryIdenticalToExport = report.second.dataIdentical;
  if (versioned) report.versioned = withContainer(({ sql }) => {
    sql(stubSql());
    const missing = [];
    for (const m of cat.migrations) {
      const f = readdirSync(new URL('../../supabase/migrations/', import.meta.url)).find((x) => x.startsWith(`${m.version}_`));
      if (!f) { missing.push(m.version); continue; }
      sql(readFileSync(new URL(`../../supabase/migrations/${f}`, import.meta.url), 'utf8'));
    }
    sql('create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations(version text primary key, name text, statements text[]);');
    const local = JSON.parse(sql(CATALOG_SQL));
    const diff = compareCatalogs({ ...cat, migrations: [] }, { ...local, migrations: [] });
    return { missingMigrationFiles: missing, diffCount: countDiffs(diff), diff };
  });
  writeFileSync(join(workDir, 'rebuild-report.json'), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  return report;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, a, b, c, ...rest] = process.argv.slice(2);
  try {
    if (cmd === 'export' && ['cli', 'container'].includes(a) && b && c) {
      const m = exportCopy(a, b, c);
      console.log(JSON.stringify({ consistent: m.consistent, tables: m.tables, files: m.files.length }));
    } else if (cmd === 'rebuild' && a && b) {
      const i = [c, ...rest].indexOf('--consolidated');
      const r = rebuild(a, b, { consolidated: i >= 0 ? [c, ...rest][i + 1] : null, versioned: [c, ...rest].includes('--versioned') });
      const s = (x) => x && { dataIdentical: x.dataIdentical, catalogDiffCount: x.catalogDiffCount, consolidated: x.consolidated && { applied: x.consolidated.applied, checks: x.consolidated.checks, dataChangedTables: x.consolidated.dataChangedTables, second: x.consolidated.secondApplication, error: x.consolidated.error } };
      console.log(JSON.stringify({ first: s(r.first), reproducible: r.reproducible, recovery: r.recoveryIdenticalToExport, versionedDiffs: r.versioned?.diffCount ?? null, missingMigrationFiles: r.versioned?.missingMigrationFiles ?? null, nonReproducible: r.nonReproducible }, null, 1));
    } else { console.error('uso: ver cabecera'); process.exit(2); }
  } catch (e) { console.error(`ABORTADO: ${e.message}`); process.exit(1); }
}
