-- ESCRITURA (habilita la extensión). Solo con autorización expresa. Una transacción; aborta si el esquema cron ya existe.
begin;
set local lock_timeout = '5s';
do $$ begin
  if to_regnamespace('cron') is not null or exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise exception 'pg_cron ya está instalada o existe el esquema cron: no se repite (revisar jobs existentes)' using errcode = '55000';
  end if;
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron' and default_version = '1.6.4') then
    raise exception 'pg_cron 1.6.4 no está disponible' using errcode = '55000';
  end if;
end $$;
create extension pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
do $$ begin
  if (select count(*) from cron.job) <> 0 then raise exception 'Se esperaba 0 jobs tras instalar' using errcode = '55000'; end if;
end $$;
commit;
