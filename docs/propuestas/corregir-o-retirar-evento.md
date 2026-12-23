# Corregir o retirar un evento publicado (contingencia)

El panel no permite editar ni retirar un evento ya publicado. Hasta que exista esa función, se hace con SQL en el editor de Supabase. Es una **escritura en producción**: la ejecuta el propietario, o se ejecuta con su autorización expresa para ese caso.

**No usar** durante una ventana de promoción o entre un respaldo y su postcheck: cambia las huellas editoriales que se comparan.

Ensayado el 23-12 sobre una copia del respaldo del 21-12, sin red: retiro, corrección de hora y nueva ingesta del mismo descubrimiento (no reapareció como candidata ni duplicó el evento). No se ensayó un cambio de fecha.

## 1. Identificar (solo lectura)

```sql
begin transaction read only;
select id, slug, comedian, show, event_date, event_time, venue, comuna, price_from, ticket_url, verified, archived_at
from public.events
where slug = 'EL-SLUG-DE-LA-URL';
rollback;
```

El slug es el final de la dirección `/eventos/…`. Debe salir una sola fila. Guardar el resultado: es la forma de revertir.

## 2a. Retirar de la web (reversible, no borra)

```sql
begin;
update public.events set verified = false
where id = 'ID-DEL-PASO-1' and verified
returning id, slug, verified;
-- Exactamente una fila: commit;  En cualquier otro caso: rollback;
commit;
```

Revertir: el mismo `update` con `verified = true` y `and not verified`.

El evento deja de verse en la cartelera, en Locales y en su ficha. No borrar filas: la historia impide que el espectáculo vuelva a entrar como nuevo.

## 2b. Corregir un dato

Indicar siempre el valor anterior, para no pisar un cambio hecho por otra persona:

```sql
begin;
update public.events set event_time = '22:00'
where id = 'ID-DEL-PASO-1' and event_time = '21:00'
returning id, event_date, event_time;
-- Exactamente una fila: commit;  En cualquier otro caso: rollback;
commit;
```

Columnas editoriales: `comedian`, `show`, `event_date`, `event_time`, `venue`, `venue_address`, `comuna`, `price_from`, `ticket_url`. La disponibilidad la mantiene la verificación comercial. El `slug` no se cambia: es la dirección ya publicada.

## 3. Comprobar

Abrir la ficha y la cartelera. Anotar en `STATUS.md` fecha, evento, dato anterior, dato nuevo y motivo.
