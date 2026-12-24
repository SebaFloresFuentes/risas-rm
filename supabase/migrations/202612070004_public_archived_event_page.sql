-- Etapa E (fase 2): conservación pública de las fichas archivadas.
--
-- La RLS de events sigue igual (anon/authenticated ven solo verified y no
-- archivados) y la cartelera no cambia. Esta RPC devuelve UNA ficha verificada
-- por slug, archivada o no, con columnas públicas limitadas (sin organizador,
-- fuentes, evidencia ni notas), para que la URL de una función finalizada siga
-- respondiendo con «Función finalizada» en lugar de 404.
--
-- Solo staging/local hasta su autorización; no figura en
-- supabase/production-migrations.json.

begin;

create function public.radarrisas_public_event_v1(p_slug text)
returns table (
  id uuid,
  slug text,
  comedian text,
  show text,
  event_date date,
  event_time time,
  venue text,
  venue_address text,
  comuna text,
  price_from integer,
  ticket_provider text,
  ticket_url text,
  image_url text,
  featured boolean,
  sold_out boolean,
  availability_status text,
  availability_verified_at timestamptz,
  verified boolean,
  archived_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.slug, e.comedian, e.show, e.event_date, e.event_time, e.venue, e.venue_address, e.comuna,
         e.price_from, e.ticket_provider, e.ticket_url, e.image_url, e.featured, e.sold_out,
         e.availability_status, e.availability_verified_at, e.verified, e.archived_at
  from public.events e
  where p_slug is not null
    and length(p_slug) between 1 and 200
    and e.slug = p_slug
    and e.verified is true
  order by e.id
  limit 1
$$;

revoke all on function public.radarrisas_public_event_v1(text)
  from public, anon, authenticated, service_role, radarrisas_automation;
grant execute on function public.radarrisas_public_event_v1(text)
  to anon, authenticated;

commit;
