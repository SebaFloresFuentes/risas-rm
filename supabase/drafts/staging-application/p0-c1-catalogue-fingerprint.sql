-- C.1: huella del CATÁLOGO de seguridad (solo lectura; ejecutable igual en staging y en la copia local).
-- Cada línea: clave|valor. Compara funciones (definición, propietario, SECURITY DEFINER, ACL), tablas (RLS, propietario, ACL,
-- ACL de columnas; una ACL NULL se normaliza a la ACL por defecto del propietario), políticas, disparadores, ACL por defecto y privilegios de esquema de los roles de aplicación.
select * from (select 'fn_count|' || count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f') q0(v)
union all
select * from (select 'fn_defs|' || md5(coalesce(string_agg(p.oid::regprocedure::text || pg_get_functiondef(p.oid) || coalesce(p.proacl::text,'-') || p.prosecdef::text || pg_get_userbyid(p.proowner) || coalesce(p.proconfig::text,'-'), E'\n' order by p.oid::regprocedure::text), ''))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f') q1(v)
union all
select * from (select 'tables_count|' || count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','v','m','p','f')) q2(v)
union all
select * from (select 'tables_acl|' || md5(coalesce(string_agg(n.nspname || '.' || c.relname || ':' || c.relkind::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':' || pg_get_userbyid(c.relowner) || ':' || coalesce(c.relacl, acldefault('r'::"char", c.relowner))::text, E'\n' order by n.nspname, c.relname), ''))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','v','m','p','f')) q3(v)
union all
select * from (select 'columns_acl|' || md5(coalesce(string_agg(n.nspname || '.' || c.relname || '.' || a.attname || ':' || a.attacl::text, E'\n' order by n.nspname, c.relname, a.attname), ''))
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and a.attacl is not null and not a.attisdropped) q4(v)
union all
select * from (select 'policies|' || count(*) || '|' || md5(coalesce(string_agg(schemaname || '.' || tablename || ':' || policyname || ':' || cmd || ':' || roles::text || ':' || coalesce(qual,'-') || ':' || coalesce(with_check,'-'), E'\n' order by schemaname, tablename, policyname), ''))
  from pg_policies where schemaname in ('public','private')) q5(v)
union all
select * from (select 'triggers|' || count(*) || '|' || md5(coalesce(string_agg(n.nspname || '.' || c.relname || ':' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), E'\n' order by n.nspname, c.relname, t.tgname), ''))
  from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and not t.tgisinternal) q6(v)
union all
select * from (select 'default_acl_postgres|' || md5(coalesce(string_agg(defaclobjtype::text || ':' || coalesce(defaclnamespace::regnamespace::text,'-') || ':' || defaclacl::text, E'\n' order by defaclobjtype::text, coalesce(defaclnamespace::regnamespace::text,'-')), ''))
  from pg_default_acl where pg_get_userbyid(defaclrole) = 'postgres') q7(v)
union all
select * from (select 'schema_privs|' || string_agg(r || ':' || s || ':usage=' || has_schema_privilege(r, s, 'usage')::text || ':create=' || has_schema_privilege(r, s, 'create')::text, ' ' order by r, s)
  from unnest(array['anon','authenticated']) r, unnest(array['public','private','auth','cron','supabase_migrations']) s where exists (select 1 from pg_namespace where nspname = s)) q8(v)
union all
select * from (select 'roles_attrs|' || string_agg(rolname || ':super=' || rolsuper::text || ':bypassrls=' || rolbypassrls::text || ':login=' || rolcanlogin::text || ':inherit=' || rolinherit::text, ' ' order by rolname)
  from pg_roles where rolname in ('anon','authenticated','radarrisas_automation','radarrisas_verifier')) q9(v);
