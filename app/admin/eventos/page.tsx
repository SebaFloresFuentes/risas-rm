import { Suspense } from "react";
import { requireAdmin } from "../require-admin";
import PublishedEventForm, { type PublishedEvent } from "@/components/admin/PublishedEventForm";
import { sanitizeSearch } from "@/lib/admin-search.mjs";

type Filters = { q?: string; filtro?: string; page?: string };
const FILTERS = [["active", "Vigentes"], ["sold_out", "Agotadas"], ["cancelled", "Canceladas"], ["hidden", "Retiradas"], ["archived", "Archivadas"]] as const;
const PAGE_SIZE = 20;

async function PublishedEvents({ searchParams }: { searchParams: Promise<Filters> }) {
  const params = await searchParams;
  const supabase = await requireAdmin();
  const search = sanitizeSearch(params.q);
  const filter = FILTERS.some(([value]) => value === params.filtro) ? params.filtro! : "active";
  const page = Math.min(Math.max(Number.parseInt(params.page ?? "1", 10) || 1, 1), 1000);
  const { data, error } = await supabase.rpc("radarrisas_admin_list_events_v1", {
    p_search: search || null, p_filter: filter, p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE,
  });
  const rows = (data ?? []) as { total: number; event: PublishedEvent }[];
  const total = Number(rows[0]?.total ?? 0);
  const link = (target: number) => `/admin/eventos?${new URLSearchParams({ q: search, filtro: filter, page: String(target) })}`;

  return (
    <main className="mx-auto max-w-5xl px-6 py-14">
      <a href="/admin" className="text-sm font-bold text-brand-soft">← Panel</a>
      <h1 className="mt-3 text-3xl font-black text-foreground">Espectáculos publicados</h1>
      <form action="/admin/eventos" method="GET" className="mt-6 flex flex-wrap gap-3">
        <input name="q" type="search" maxLength={80} defaultValue={search} placeholder="Comediante, show o recinto" className="flex-1 rounded-xl border border-line bg-canvas px-4 py-3 text-foreground" />
        <select name="filtro" defaultValue={filter} className="rounded-xl border border-line bg-canvas px-4 py-3 text-foreground">
          {FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <button type="submit" className="rounded-xl bg-brand-strong px-6 py-3 font-bold text-white hover:bg-brand-deep">Buscar</button>
      </form>
      {error ? (
        <p className="mt-6 text-danger">No se pudo consultar. Verifica que la migración v1.0.1 esté aplicada.</p>
      ) : (
        <>
          <p className="mt-4 text-sm text-muted">{total} resultados · página {page}</p>
          <ul className="mt-4 space-y-3">
            {rows.map(({ event }) => (
              <li key={event.id} className="rounded-2xl border border-line bg-card p-4">
                <details>
                  <summary className="cursor-pointer text-sm text-soft">
                    <strong className="text-foreground">{event.comedian}</strong> · {event.event_date} {event.event_time.slice(0, 5)} · {event.venue}
                    {event.availability_status === "sold_out" && " · AGOTADO"}
                    {event.cancelled_at && " · CANCELADA"}
                  </summary>
                  <PublishedEventForm event={event} />
                </details>
              </li>
            ))}
          </ul>
          <nav aria-label="Paginación" className="mt-6 flex gap-4 text-sm font-bold text-brand-soft">
            {page > 1 && <a href={link(page - 1)}>← Anterior</a>}
            {page * PAGE_SIZE < total && <a href={link(page + 1)}>Siguiente →</a>}
          </nav>
        </>
      )}
    </main>
  );
}

export default function Page({ searchParams }: { searchParams: Promise<Filters> }) {
  return (
    <Suspense fallback={<main className="p-10 text-center text-muted">Cargando…</main>}>
      <PublishedEvents searchParams={searchParams} />
    </Suspense>
  );
}
