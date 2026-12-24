-- ESCRITURA de historial. Uso: psql -v ver=202612190001 -v nm=archive_finished_cron -f ... (una versión por ejecución).
-- Se ejecuta SOLO si la migración terminó bien; la clave primaria impide duplicados.
begin;
select set_config('p0.ver', :'ver', true);
do $$ begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = current_setting('p0.ver')) then raise exception 'La versión % ya está registrada', current_setting('p0.ver') using errcode = '55000'; end if;
end $$;
insert into supabase_migrations.schema_migrations (version, name) values (:'ver', :'nm');
commit;
