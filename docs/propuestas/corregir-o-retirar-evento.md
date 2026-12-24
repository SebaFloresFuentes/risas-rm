# Corregir o retirar un evento publicado (contingencia)

El panel no permite editar ni retirar un evento ya publicado. Hasta que exista esa función, se hace con SQL en el editor de Supabase. Es una **escritura en producción**: la ejecuta el propietario, o se ejecuta con su autorización expresa para ese caso.

**No usar** durante una ventana de promoción o entre un respaldo y su postcheck: cambia las huellas editoriales que se comparan.

Ensayado el 23-12 sobre una copia del respaldo del 21-12, sin red: retiro, corrección de hora y de fecha, y nuevos descubrimientos simulados (ver «Qué pasa en el siguiente descubrimiento»).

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

## Cambio de fecha (reprogramación)

Mismo método que 2b, con `event_date`. El `slug` conserva la fecha antigua: la dirección publicada no cambia.

### Qué pasa en el siguiente descubrimiento

Ensayado cambiando un evento del 11-01 al 18-01:

| La fuente muestra | Resultado |
|---|---|
| La fecha antigua, misma URL | No se crea nada. |
| La fecha nueva, misma URL | Una entrada en revisión de identidad (una sola aunque se repita). No se crea candidata ni evento. |
| La fecha nueva, otra URL | Una candidata pendiente con aviso de posible duplicado. |

El evento ya está publicado: **no aprobar** ni la entrada de revisión ni la candidata. La base impide publicar la candidata sin reconocer la coincidencia, y la bloquea si además el nombre del espectáculo es igual. **Si el nombre es distinto y se marca la coincidencia como revisada, se publica un segundo evento.** La entrada de revisión de identidad no se ensayó con los datos completados.

## 3. Comprobar

Abrir la ficha y la cartelera. Anotar en `STATUS.md` fecha, evento, dato anterior, dato nuevo y motivo.
