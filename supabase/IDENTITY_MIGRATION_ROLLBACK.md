# Recuperación: preparación de identidad de origen

La migración `202611270004` es únicamente preparatoria: conserva el índice de
URL existente, las claves de descubrimiento, los registros y las RPC. Antes de
aplicarla hay que verificar el proyecto, respaldar el esquema y los candidatos,
comprobar la restauración y registrar recuentos y huellas. No ejecutar estas
instrucciones contra producción sin autorización específica.

Mientras las dos columnas nuevas estén completamente vacías, se puede revertir
la preparación en una transacción mediante el SQL siguiente. La comprobación
aborta si ya hay identificadores; en ese caso primero se requiere un respaldo
verificado y un procedimiento que conserve explícitamente esos datos. El estado
de `supabase_migrations.schema_migrations` se reconcilia después de confirmar el
resultado, utilizando la CLI dirigida explícitamente al proyecto correcto.

```sql
begin;
do $$ begin
  if exists (select 1 from public.event_candidates
             where source_namespace is not null or source_record_id is not null) then
    raise exception 'Hay identidades de origen: no borrar columnas';
  end if;
end $$;
drop index public.event_candidates_source_record_performance_idx;
alter table public.event_candidates
  drop constraint event_candidates_source_identity_pair_check,
  drop column source_namespace,
  drop column source_record_id;
commit;
```

Esta recuperación no sirve para una futura sustitución del índice de URL: si
ya existen funciones legítimamente distintas con la misma URL y horario, el
índice anterior no puede recrearse sin perder o alterar información. En ese
escenario se debe desactivar la ingesta y conservar los datos, no borrar ni
fusionar candidatos para forzar el rollback. La estrategia definitiva debe
probarse antes de reemplazar dicho índice.

## Después de sustituir el índice de URL

Primero desactivar la nueva ingesta y conservar la guarda serializada y el
índice único de origen. Verificar respaldo y recuentos. La recreación del
índice anterior solo es posible si esta consulta no devuelve filas:

```sql
select lower(rtrim(split_part(btrim(ticket_url), '?', 1), '/')) as url,
       event_date, event_time, count(*)
from public.event_candidates
where ticket_url is not null and btrim(ticket_url) <> ''
  and event_date is not null and event_time is not null
group by 1, 2, 3 having count(*) > 1;
```

Si hay resultados, **no eliminar ni modificar candidatas para forzar el
rollback**. Mantener la guarda y la bandeja de revisión, desactivar las nuevas
escrituras y resolver con el administrador una recuperación que preserve todos
los registros. Si no hay resultados, puede recrearse la definición original del
índice registrada en la baseline dentro de una transacción y verificarla antes
de reconciliar el historial de migraciones. Las columnas de identidad con
datos y las observaciones de revisión no deben descartarse.

Las migraciones posteriores incorporan `source_event_date` y
`source_event_time`, que conservan los valores originales incluso si un
administrador corrige la fecha editorial. El índice de origen se reemplazó
creando primero el nuevo índice único y validándolo en la misma transacción.
La revisión sin ID puede producir candidatas con namespace `revision manual`:
su identificador corresponde a una revisión administrativa, no a una
ticketera. Las columnas y la bandeja no deben eliminarse mientras contengan
datos; el respaldo debe incluirlas y verificarse antes de cualquier recuperación.
