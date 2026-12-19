-- Inventario de esquema de SOLO LECTURA: una fila por clase con huella; con p_detail se listan los objetos.
select kind, count(*) n, md5(string_agg(item, '|' order by item)) h from (
  select 'func' kind, p.oid::regprocedure::text||':'||md5(pg_get_functiondef(p.oid))||':'||p.prosecdef::text||':'||coalesce(p.proconfig::text,'') item from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f'
  union all select 'facl', p.oid::regprocedure::text||':'||coalesce((select string_agg(a::text,',' order by a::text) from unnest(p.proacl) a),'') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f'
  union all select 'trigger', tgrelid::regclass::text||':'||tgname||':'||tgenabled::text||':'||pg_get_triggerdef(oid) from pg_trigger where not tgisinternal and tgrelid::regclass::text ~ '^(public|private)\.|^[a-z_]+$' and tgrelid in (select c.oid from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private'))
  union all select 'constraint', conrelid::regclass::text||':'||conname||':'||pg_get_constraintdef(oid) from pg_constraint where connamespace in ('public'::regnamespace,'private'::regnamespace)
  union all select 'index', schemaname||'.'||indexname||':'||indexdef from pg_indexes where schemaname in ('public','private')
  union all select 'policy', schemaname||'.'||tablename||'.'||policyname||':'||coalesce(roles::text,'')||':'||cmd||':'||coalesce(qual,'')||':'||coalesce(with_check,'') from pg_policies where schemaname in ('public','private')
  union all select 'column', table_schema||'.'||table_name||'.'||column_name||':'||data_type||':'||is_nullable||':'||coalesce(column_default,'') from information_schema.columns where table_schema in ('public','private')
  union all select 'rel', c.oid::regclass::text||':'||c.relkind::text||':'||c.relrowsecurity::text||':'||coalesce((select string_agg(a::text,',' order by a::text) from unnest(c.relacl) a),'') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','v','m','S')
) q group by kind order by kind;
