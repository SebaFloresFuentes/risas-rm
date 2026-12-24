-- SOLO LECTURA. Catálogo de PRODUCCIÓN tras la cadena v1.0 (estado P5), línea a línea. Las líneas «hosted|…» dependen del entorno gestionado
-- (ACL por defecto, privilegios de esquema, atributos de roles, ACL de tablas) y solo se comparan en producción; el resto es determinista y se
-- comparó, función por función, con staging (ver docs/procedimiento-aplicacion-produccion-v1.md §Paridad).
begin read only;
select 'fn|' || p.oid::regprocedure::text || '|' || md5(pg_get_functiondef(p.oid)) || '|' || p.prosecdef::text || '|' || coalesce(p.proconfig::text, '-') || '|' || coalesce((select string_agg(x::text, ',' order by x::text) from unnest(p.proacl) x), '-')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f'
union all
select 'tables_count|' || count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','v','m','p','f')
union all
select 'columns_acl|' || md5(coalesce(string_agg(n.nspname || '.' || c.relname || '.' || a.attname || ':' || a.attacl::text, E'\n' order by n.nspname, c.relname, a.attname), ''))
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and a.attacl is not null and not a.attisdropped
union all
select 'policies|' || count(*) || '|' || md5(coalesce(string_agg(schemaname || '.' || tablename || ':' || policyname || ':' || cmd || ':' || roles::text || ':' || coalesce(qual,'-') || ':' || coalesce(with_check,'-'), E'\n' order by schemaname, tablename, policyname), ''))
  from pg_policies where schemaname in ('public','private')
union all
select 'triggers|' || count(*) || '|' || md5(coalesce(string_agg(n.nspname || '.' || c.relname || ':' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), E'\n' order by n.nspname, c.relname, t.tgname), ''))
  from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and not t.tgisinternal
union all
select 'hosted|tables_acl|' || md5(coalesce(string_agg(n.nspname || '.' || c.relname || ':' || c.relkind::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':' || pg_get_userbyid(c.relowner) || ':' || coalesce((select string_agg(x::text, ',' order by x::text) from unnest(coalesce(c.relacl, acldefault('r'::"char", c.relowner))) x), '-'), E'\n' order by n.nspname, c.relname), ''))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','v','m','p','f')
union all
select 'hosted|default_acl_postgres|' || md5(coalesce(string_agg(defaclobjtype::text || ':' || coalesce(defaclnamespace::regnamespace::text,'-') || ':' || defaclacl::text, E'\n' order by defaclobjtype::text, coalesce(defaclnamespace::regnamespace::text,'-')), ''))
  from pg_default_acl where pg_get_userbyid(defaclrole) = 'postgres'
union all
select 'hosted|schema_privs|' || string_agg(r || ':' || s || ':usage=' || has_schema_privilege(r, s, 'usage')::text || ':create=' || has_schema_privilege(r, s, 'create')::text, ' ' order by r, s)
  from unnest(array['anon','authenticated']) r, unnest(array['public','private','auth','cron','supabase_migrations']) s where exists (select 1 from pg_namespace where nspname = s)
union all
select 'hosted|roles_attrs|' || string_agg(rolname || ':super=' || rolsuper::text || ':bypassrls=' || rolbypassrls::text || ':login=' || rolcanlogin::text || ':inherit=' || rolinherit::text, ' ' order by rolname)
  from pg_roles where rolname in ('anon','authenticated','radarrisas_automation','radarrisas_verifier');
rollback;
