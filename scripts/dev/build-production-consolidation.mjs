// Genera y valida por PARIDAD la migración productiva consolidada (BORRADOR,
// no aplicada). Solo PostgreSQL 17 en Docker SIN RED; nunca conecta con
// Supabase.
//
//   node scripts/dev/build-production-consolidation.mjs [--check]
//
// Por qué: las migraciones 202612010002–006 y 013 parchean funciones por
// sustitución de texto, algo que CLAUDE.md prohíbe en producción. La
// consolidada incluye, en UNA transacción:
//   1. las migraciones posteriores a producción que no parchean por
//      sustitución, verbatim y en orden (sin su begin/commit);
//   2. la definición FINAL completa (pg_get_functiondef) y la ACL exacta de las
//      funciones que esos parches modifican, obtenidas de la cadena de
//      staging reproducida en local;
//   (el registro en supabase_migrations lo añade el procedimiento de aplicación,
//   como en staging; el archivo no se registra a sí mismo).
// Validación: base productiva + consolidada ≡ base productiva + cadena de
// staging (funciones con ACL, tablas y datos sin marcas de tiempo now(), disparadores, políticas, ACL de
// relaciones, restricciones e índices), salvo el registro de migraciones.
// --check: no reescribe el archivo; falla si el generado difiere del versionado.
import { spawnSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
// CONSOLIDATION_OUT / CONSOLIDATION_PRODUCTION_MIGRATIONS: solo para ensayar
// variantes (p. ej. E promovida antes) en un archivo aparte; nunca en --check.
const OUT = process.env.CONSOLIDATION_OUT ? new URL(`file://${process.env.CONSOLIDATION_OUT}`) : new URL('supabase/consolidated/202612080001_production_consolidation.sql', root);
const VERSION = '202612080001';
const NAME = 'production_consolidation';
// Parches por sustitución de texto (prohibidos en producción).
const SUBSTITUTION = new Set([
  '202612010002_shared_informational_evaluator.sql',
  '202612010003_require_confirmed_original_date.sql',
  '202612010004_support_verified_explicit_year.sql',
  '202612010013_hold_inferred_publication.sql',
]);
// Par de recuperación de C.2 (bloqueo de emergencia y restauración): efecto
// neto nulo sobre el motor; no procede en una instalación nueva.
const RECOVERY = new Set([
  '202612010005_emergency_publish_lockdown.sql',
  '202612010006_restore_validated_publish_engine.sql',
]);
const OMITTED = new Set([...SUBSTITUTION, ...RECOVERY]);
const ROLES = ['public', 'anon', 'authenticated', 'service_role', 'radarrisas_automation', 'radarrisas_verifier'];

const read = (p) => readFileSync(new URL(p, root), 'utf8');
const productionList = process.env.CONSOLIDATION_PRODUCTION_MIGRATIONS
  ? JSON.parse(readFileSync(process.env.CONSOLIDATION_PRODUCTION_MIGRATIONS, 'utf8'))
  : JSON.parse(read('supabase/production-migrations.json'));
const production = productionList.applied.filter((f) => f !== '202611240000_production_public_schema.sql');
// Ancla: última migración de la cadena productiva original. Las posteriores ya
// aplicadas en producción (p. ej. E: 202612070003/004 promovidas aparte) se
// excluyen por nombre, no por orden: la consolidada nunca las repite.
const ANCHOR = '202611250005_fix_legacy_archive_rpc.sql';
if (!production.includes(ANCHOR)) throw new Error('la lista productiva no contiene la cadena base');
const appliedSet = new Set(production);
const branch = readdirSync(new URL('supabase/migrations/', root)).filter((f) => f.endsWith('.sql') && f > ANCHOR && !appliedSet.has(f)).sort();

// Detección independiente: ninguna migración incluida puede parchear por sustitución.
for (const f of branch) {
  const text = read(`supabase/migrations/${f}`);
  const patches = /(definition|updated)\s*:=\s*replace\(|execute\s+(replace\(\s*definition|updated\s*;|definition\s*;)/i.test(text);
  if (patches !== SUBSTITUTION.has(f)) throw new Error(`${f}: clasificación de sustitución inesperada`);
}

function withDb(fn) {
  const name = `radarrisas-consolidation-${randomUUID().slice(0, 8)}`;
  const run = (args, input, allowFailure = false) => {
    const r = spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0 && !allowFailure) throw new Error(`docker ${args[0]}: ${(r.stderr || r.stdout).slice(0, 2000)}`);
    return r;
  };
  run(['run', '--detach', '--name', name, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-e', 'TZ=UTC', 'postgres:17-alpine']);
  try {
    for (let i = 0, ok = 0; ok < 3; i++) {
      if (i > 60) throw new Error('PostgreSQL local no disponible');
      ok = run(['exec', name, 'pg_isready', '-U', 'postgres'], undefined, true).status === 0 ? ok + 1 : 0;
      spawnSync('sleep', ['0.5']);
    }
    const sql = (text) => run(['exec', '-i', name, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres'], text).stdout.trim();
    sql(read('supabase/tests/fixtures/production-base.sql'));
    for (const f of production) sql(read(`supabase/migrations/${f}`));
    return fn(sql);
  } finally {
    run(['rm', '-f', name], undefined, true);
  }
}

const FINGERPRINT = `
select 'function|'||p.oid::regprocedure::text||'|'||md5(pg_get_functiondef(p.oid))||'|'||coalesce(p.proacl::text,'') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind in ('f','p') order by 1;
select 'table|'||c.oid::regclass::text||'|'||(xpath('/row/h/text()',query_to_xml(format('select count(*)||'':''||md5(coalesce(string_agg((to_jsonb(t) - %L::text[])::text,chr(10) order by (to_jsonb(t) - %L::text[])::text),'''')) as h from %s t', ts.cols, ts.cols, c.oid::regclass),false,true,'')))[1]::text from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join lateral (select coalesce(array_agg(a.attname::text),'{}') cols from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped and a.atttypid in ('timestamptz'::regtype,'timestamp'::regtype)) ts where c.relkind in ('r','p') and n.nspname in ('public','private') order by 1;
select 'column|'||table_schema||'.'||table_name||'|'||column_name||'|'||data_type||'|'||is_nullable||'|'||coalesce(column_default,'') from information_schema.columns where table_schema in ('public','private') order by 1;
select 'trigger|'||t.tgrelid::regclass::text||'|'||t.tgname||'|'||t.tgenabled::text||'|'||md5(pg_get_triggerdef(t.oid)) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','private') order by 1;
select 'policy|'||schemaname||'.'||tablename||'|'||policyname||'|'||md5(coalesce(qual,'')||'/'||coalesce(with_check,'')||'/'||array_to_string(roles,',')||'/'||cmd||'/'||permissive) from pg_policies where schemaname in ('public','private') order by 1;
select 'relacl|'||c.oid::regclass::text||'|'||coalesce(c.relacl::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','p','v','m','S') order by 1;
select 'constraint|'||conrelid::regclass::text||'|'||conname||'|'||md5(pg_get_constraintdef(oid)) from pg_constraint where connamespace in ('public'::regnamespace,'private'::regnamespace) order by 1;
select 'index|'||schemaname||'.'||indexname||'|'||md5(indexdef) from pg_indexes where schemaname in ('public','private') order by 1;
select 'type|'||t.oid::regtype::text from pg_type t join pg_namespace n on n.oid=t.typnamespace where n.nspname in ('public','private') and t.typtype in ('e','c','d') and not exists(select 1 from pg_class c where c.reltype=t.oid) order by 1;
select 'nspacl|'||nspname||'|'||coalesce(nspacl::text,'') from pg_namespace where nspname in ('public','private') order by 1;
select 'default_acl|'||defaclrole::regrole::text||'|'||defaclnamespace::regnamespace::text||'|'||defaclobjtype::text||'|'||defaclacl::text from pg_default_acl order by 1;
`;
const strip = (text, f) => {
  const lines = text.split('\n');
  const b = lines.findIndex((l) => /^\s*begin;\s*$/i.test(l));
  const c = lines.findLastIndex((l) => /^\s*commit;\s*$/i.test(l));
  if (b < 0 || c < b || lines.filter((l) => /^\s*(begin|commit);\s*$/i.test(l)).length !== 2) throw new Error(`${f}: begin/commit inesperados`);
  return [...lines.slice(0, b), ...lines.slice(b + 1, c), ...lines.slice(c + 1)].join('\n');
};

// 1. Cadena de staging en local: definiciones finales y huella de referencia.
const reference = withDb((sql) => {
  for (const f of branch) sql(read(`supabase/migrations/${f}`));
  const json = sql(`select json_object_agg(p.oid::regprocedure::text, json_build_object('def', pg_get_functiondef(p.oid), 'grants',
      coalesce((select string_agg(case when a.grantee=0 then 'public' else a.grantee::regrole::text end, ',' order by 1)
                from aclexplode(p.proacl) a where a.privilege_type='EXECUTE' and a.grantee <> p.proowner),'')))
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind in ('f','p')`);
  const defs = new Map(Object.entries(JSON.parse(json)).map(([sig, v]) => [sig, { sig, ...v }]));
  return { defs, fingerprint: sql(FINGERPRINT) };
});

// 2. Archivo consolidado.
function build(finals, guard = true) {
const parts = [
  `-- ${VERSION}_${NAME}: BORRADOR de migración productiva consolidada (NO APLICADA).`,
  '-- Generado por scripts/dev/build-production-consolidation.mjs; no editar a mano.',
  `-- Base: producción hasta ${ANCHOR}${production.length > production.indexOf(ANCHOR) + 1 ? ` + ${production.slice(production.indexOf(ANCHOR) + 1).join(", ")}` : ""}. Incluye ${branch.length - OMITTED.size} migraciones verbatim y la definición`,
  '-- final completa de las funciones que en staging se crearon o parchearon por',
  `-- sustitución de texto (${[...SUBSTITUTION].map((f) => f.slice(0, 12)).join(', ')}), sin parches de texto. Omite`,
  `-- el par de recuperación de C.2 (${[...RECOVERY].map((f) => f.slice(0, 12)).join(', ')}), de efecto neto nulo.`,
  '-- Paridad validada contra la cadena de staging en PostgreSQL aislado. Requiere',
  '-- revisión, ensayo con respaldo de producción y autorización expresa.',
  '-- Estado resultante del motor: MANUAL, deshabilitado y sin fuentes (falla cerrada).',
  'begin;',
  "set local lock_timeout = '5s';",
  "set local statement_timeout = '300s';",
];
for (const f of branch) {
  if (OMITTED.has(f)) { parts.push(`\n-- ===== ${f}: omitida (${SUBSTITUTION.has(f) ? 'parche por sustitución; ver definiciones finales' : 'recuperación de C.2, efecto neto nulo'}) =====`); continue; }
  parts.push(`\n-- ===== ${f} =====`, strip(read(`supabase/migrations/${f}`), f));
}
parts.push('\n-- ===== Definiciones finales de funciones parcheadas en staging por sustitución =====');
for (const { sig: rawSig, def, grants } of finals) {
  const sig = rawSig.includes('.') && rawSig.indexOf('.') < rawSig.indexOf('(') ? rawSig : `public.${rawSig}`;
  parts.push(`${def};`, `revoke all on function ${sig} from ${ROLES.join(', ')};`);
  if (grants) parts.push(`grant execute on function ${sig} to ${grants};`);
}
parts.push(
  ...(guard ? ['\n-- ===== Comprobaciones finales (cualquier desviación revierte todo) =====',
  `do $guard$ begin
  if (select count(*) from public.automatic_publishing_config where mode = 'MANUAL' and enabled = false and authorized_sources = '{}') <> 1
     or (select count(*) from public.automatic_publishing_config) <> 1 then raise exception 'consolidada: el motor no queda MANUAL, deshabilitado y sin fuentes'; end if;
  if position('mvp_date_not_confirmed' in pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure)) = 0 then raise exception 'consolidada: falta la retención del año inferido'; end if;
end $guard$;`] : []),
  'commit;',
  '',
);
return parts.join('\n');
}
// Pasada 1: sin definiciones finales; las funciones que difieren son las que
// tocaron las migraciones omitidas.
const fnLines = (fp) => new Map(fp.split('\n').filter((l) => l.startsWith('function|')).map((l) => [l.split('|')[1], l]));
const firstPass = withDb((sql) => { sql(build([], false)); return sql(FINGERPRINT); });
const refFns = fnLines(reference.fingerprint), firstFns = fnLines(firstPass);
const patched = [...refFns.keys()].filter((sig) => firstFns.get(sig) !== refFns.get(sig)).sort();
const finals = patched.map((sig) => reference.defs.get(sig));
if (finals.some((d) => !d)) throw new Error('definición final no encontrada: ' + patched.filter((s) => !reference.defs.get(s)).join(', ') + ' | claves: ' + [...reference.defs.keys()].slice(0, 3).join(', '));
const content = build(finals);

// 3. Paridad: producción + consolidada ≡ producción + cadena de staging.
const candidate = withDb((sql) => { sql(content); return sql(FINGERPRINT); });
const A = new Set(reference.fingerprint.split('\n')), B = new Set(candidate.split('\n'));
const diff = [...[...A].filter((l) => !B.has(l)).map((l) => `solo staging: ${l}`), ...[...B].filter((l) => !A.has(l)).map((l) => `solo consolidada: ${l}`)];
if (diff.length) { console.error(diff.slice(0, 30).join('\n')); throw new Error(`paridad: ${diff.length} diferencias`); }
if (/pg_get_functiondef[\s\S]{0,400}replace\(/i.test(content.replace(/do \$guard\$[\s\S]*?\$guard\$;/, ''))) throw new Error('la consolidada contiene un parche por sustitución');

const digest = createHash('sha256').update(content).digest('hex');
if (process.argv.includes('--check')) {
  if (process.env.CONSOLIDATION_OUT || process.env.CONSOLIDATION_PRODUCTION_MIGRATIONS) throw new Error('--check solo con la configuración versionada');
  if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== content) throw new Error('el archivo versionado difiere del generado');
} else {
  writeFileSync(OUT, content);
}
console.log(JSON.stringify({ network: 'none', output: OUT.pathname.replace(root.pathname, ''), sha256: digest,
  verbatim: branch.length - OMITTED.size, omittedSubstitution: SUBSTITUTION.size, omittedRecovery: RECOVERY.size, finalDefinitions: patched,
  parityLines: A.size, parity: 'identical' }, null, 2));
