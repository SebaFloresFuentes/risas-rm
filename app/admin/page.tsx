
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import LogoutButton from "@/components/admin/LogoutButton";
import {
  reviewCandidate,
  resolveWeakIdentity,
  createWeakIdentityCandidate,
} from "./actions";
import CandidateEditForm from "@/components/admin/CandidateEditForm";
import PublishButton from "@/components/admin/PublishButton";
import CreateCandidateForm from "@/components/admin/CreateCandidateForm";
import { hasInferredYear } from "@/lib/inferred-year.mjs";
import AutomationFreshness from "@/components/admin/AutomationFreshness";
import BulkPublishForm from "@/components/admin/BulkPublishForm";
import { sanitizeSearch, candidateSearchFilter } from "@/lib/admin-search.mjs";

type Candidate = {
  id: string;
  comedian: string | null;
  show: string | null;
  event_date: string | null;
  event_time: string | null;
  venue: string | null;
  venue_address: string | null;
  comuna: string | null;
  price_from: number | null;
  ticket_provider: string | null;
  ticket_url: string | null;
  source_url: string | null;
  editorial_notes: string | null;
  review_status: string;
};

function formatPrice(price: number | null) {
  if (price === null) return null;

  return new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0,
  }).format(price);
}

function needsReview(candidate: Candidate) {
  return /posible (duplicado|coincidencia)|possible_match|contradicci[óo]n de (hora|horario|fecha)/i.test(candidate.editorial_notes ?? "");
}

function CandidateActions({ candidate }: { candidate: Candidate }) {
  if (candidate.review_status !== "pending") return null;

  return (
    <div className="mt-5 flex flex-wrap items-center gap-3">
      {hasInferredYear(candidate.editorial_notes) && (
        <p className="w-full text-sm text-warning" role="alert">
          Año inferido: confírmalo en la fuente antes de aprobar.
        </p>
      )}
      {/posible (duplicado|coincidencia)|possible_match/i.test(candidate.editorial_notes ?? "") && (
        <p className="w-full text-sm text-warning" role="alert">
          Posible coincidencia: revisa las notas editoriales y la cartelera antes de aprobar.
        </p>
      )}
      <form action={reviewCandidate}>
        <input type="hidden" name="id" value={candidate.id} />
        <input type="hidden" name="status" value="rejected" />

        <button
          type="submit"
          className="rounded-xl border border-red-400/30 px-4 py-2 text-sm font-bold text-danger transition hover:bg-red-400/10"
        >
          Rechazar
        </button>
      </form>

      <form action={reviewCandidate}>
        <input type="hidden" name="id" value={candidate.id} />
        <input type="hidden" name="status" value="duplicate" />

        <button
          type="submit"
          className="rounded-xl border border-line px-4 py-2 text-sm font-bold text-soft transition hover:bg-tint-strong"
        >
          Marcar duplicado
        </button>
      </form>


      <PublishButton
        candidateId={candidate.id}
        comedian={candidate.comedian}
        show={candidate.show}
        eventDate={candidate.event_date}
        eventTime={candidate.event_time}
        venue={candidate.venue}
        comuna={candidate.comuna}
        sourceUrl={candidate.source_url}
        ticketUrl={candidate.ticket_url}
      />

    </div>
  );
}

function CandidateEditor({ candidate }: { candidate: Candidate }) {
  if (candidate.review_status !== "pending") return null;

  const missing = [
    ["comediante", candidate.comedian], ["espectáculo", candidate.show],
    ["fecha", candidate.event_date], ["hora", candidate.event_time],
    ["recinto", candidate.venue], ["comuna", candidate.comuna],
    ["fuente", candidate.source_url], ["entradas", candidate.ticket_url],
  ].filter(([, value]) => !value).map(([label]) => label);

  const inputClass =
    "mt-2 w-full rounded-xl border border-line bg-canvas px-4 py-3 text-foreground outline-none focus:border-brand-soft";

  return (
    <details className="mt-5 rounded-2xl border border-line p-4">
      <summary className="cursor-pointer text-sm font-bold text-brand-soft">
        Editar información
      </summary>

      <CandidateEditForm candidateId={candidate.id} missing={missing}>
        <label className="text-sm text-soft">
          Comediante *
          <input
            name="comedian"
            maxLength={200}
            defaultValue={candidate.comedian ?? ""}
            className={inputClass}
          />
        </label>

        <label className="text-sm text-soft">
          Espectáculo *
          <input
            name="show"
            maxLength={200}
            defaultValue={candidate.show ?? ""}
            className={inputClass}
          />
        </label>

        <label className="text-sm text-soft">
          Fecha
          <input
            name="event_date"
            type="date"
            defaultValue={candidate.event_date ?? ""}
            className={inputClass}
          />
        </label>

        <label className="text-sm text-soft">
          Hora
          <input
            name="event_time"
            type="time"
            defaultValue={candidate.event_time?.slice(0, 5) ?? ""}
            className={inputClass}
          />
        </label>

        <label className="text-sm text-soft">
          Recinto *
          <input
            name="venue"
            maxLength={200}
            defaultValue={candidate.venue ?? ""}
            className={inputClass}
          />
        </label>

        <label className="text-sm text-soft">
          Comuna *
          <input
            name="comuna"
            maxLength={120}
            defaultValue={candidate.comuna ?? ""}
            className={inputClass}
          />
        </label>

        <label className="text-sm text-soft md:col-span-2">
          Dirección del recinto
          <input
            name="venue_address"
            defaultValue={candidate.venue_address ?? ""}
            className={inputClass}
          />
        </label>

        <label className="text-sm text-soft">
          Precio desde (CLP)
          <input
            name="price_from"
            type="number"
            min="0"
            step="1"
            defaultValue={candidate.price_from ?? ""}
            className={inputClass}
          />
        </label>

        <label className="text-sm text-soft">
          Ticketera
          <input
            name="ticket_provider"
            defaultValue={candidate.ticket_provider ?? ""}
            className={inputClass}
          />
        </label>

        <label className="text-sm text-soft md:col-span-2">
          Enlace de entradas
          <input
            name="ticket_url"
            type="url"
            defaultValue={candidate.ticket_url ?? ""}
            className={inputClass}
          />
        </label>

        <label className="text-sm text-soft md:col-span-2">
          Fuente oficial
          <input
            name="source_url"
            type="url"
            defaultValue={candidate.source_url ?? ""}
            className={inputClass}
          />
        </label>

        <label className="text-sm text-soft md:col-span-2">
          Notas editoriales
          <textarea
            name="editorial_notes"
            rows={3}
            defaultValue={candidate.editorial_notes ?? ""}
            className={inputClass}
          />
        </label>
      </CandidateEditForm>
    </details>
  );
}


type AdminFilters = {
  status?: string | string[];
  q?: string | string[];
  page?: string | string[];
};

async function AdminDashboard({
  searchParams,
}: {
  searchParams: Promise<AdminFilters>;
}) {
  await connection();

  const params = await searchParams;

  const rawStatus =
    typeof params.status === "string"
      ? params.status
      : "all";

  const allowedStatuses = [
    "pending",
    "approved",
    "rejected",
    "duplicate",
  ];

  const status = allowedStatuses.includes(rawStatus)
    ? rawStatus
    : "all";

  const rawSearch =
    typeof params.q === "string" ? params.q : "";

  const search = sanitizeSearch(rawSearch);


  const rawPage =
  typeof params.page === "string"
    ? Number(params.page)
    : 1;

  const page =
  Number.isSafeInteger(rawPage) &&
  rawPage >= 1 &&
  rawPage <= 10000
    ? rawPage
    : 1;

  // Los pendientes se revisan y aprueban por lote: hasta 25 por página.
  const pageSize = status === "pending" ? 25 : 10;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;


  const supabase = await createClient();


  const { data: auth, error: authError } =
    await supabase.auth.getClaims();

  if (authError || !auth?.claims?.sub) {
    redirect("/admin/login");
  }

  const { data: admin, error: adminError } = await supabase
    .from("admin_users")
    .select("user_id")
    .eq("user_id", auth.claims.sub)
    .maybeSingle();

  if (adminError || !admin) {
    redirect("/admin/login?error=unauthorized");
  }

  // Contadores globales independientes de los filtros
  const statuses = [
    "pending",
    "approved",
    "rejected",
    "duplicate",
  ] as const;

  let query = supabase
    .from("event_candidates")
    .select(`
      id,
      comedian,
      show,
      event_date,
      event_time,
      venue,
      venue_address,
      comuna,
      price_from,
      ticket_provider,
      ticket_url,
      source_url,
      editorial_notes,
      review_status
    `, { count: "exact" });

  if (status !== "all") {
    query = query.eq("review_status", status);
  }

  if (search) {
    query = query.or(candidateSearchFilter(search));
  }



  // Contadores, identidades y bandeja se consultan a la vez.
  const [statsResults, identityResult, listResult] = await Promise.all([
    Promise.all(
      statuses.map((item) =>
        supabase
          .from("event_candidates")
          .select("id", { count: "exact", head: true })
          .eq("review_status", item)
      )
    ),
    supabase
      .from('candidate_identity_review')
      .select('id,source_namespace,source_record_id,source_url,original_title,event_date,event_time,venue,reason')
      .eq('review_status', 'pending')
      .order('created_at', { ascending: true })
      .limit(50),
    query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to),
  ]);
  const { data: identityReviews, error: identityReviewError } = identityResult;
  const { data, error, count } = listResult;

  const stats = {
    pending: statsResults[0].count ?? 0,
    approved: statsResults[1].count ?? 0,
    rejected: statsResults[2].count ?? 0,
    duplicate: statsResults[3].count ?? 0,
  };

  const statsError = statsResults.some(
    (result) => result.error !== null
  );

  const candidates = (data ?? []) as Candidate[];

  const totalPages = Math.max(
    1,
    Math.ceil((count ?? 0) / pageSize)
  );

  function pageUrl(targetPage: number) {
    const urlParams = new URLSearchParams();

    if (search) urlParams.set("q", search);
    if (status !== "all") urlParams.set("status", status);

    urlParams.set("page", String(targetPage));

    return `/admin?${urlParams.toString()}`;
  }



return (
<main className="mx-auto max-w-7xl px-6 py-14">

      <header className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <p className="text-sm font-bold uppercase tracking-widest text-brand-soft">
            Panel privado
          </p>

          <h1 className="mt-3 text-4xl font-black text-foreground">
            Administración RadarRisas
          </h1>

          <p className="mt-3 text-muted">
            Revisa y administra los espectáculos antes de publicarlos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <a href="/admin/eventos" className="rounded-xl border border-brand-soft/40 px-4 py-2 text-sm font-bold text-brand-soft hover:bg-tint">Publicados</a>
          <a href="/admin/sombra" className="rounded-xl border border-brand-soft/40 px-4 py-2 text-sm font-bold text-brand-soft hover:bg-tint">Modo sombra</a>
          <a href="/admin/control" className="rounded-xl border border-brand-soft/40 px-4 py-2 text-sm font-bold text-brand-soft hover:bg-tint">Centro de control</a>
          <a href="/admin/suggestions" className="rounded-xl border border-brand-soft/40 px-4 py-2 text-sm font-bold text-brand-soft hover:bg-tint">Sugerencias</a>
          <LogoutButton />
        </div>
      </header>

      <AutomationFreshness />

{identityReviewError && <p className="mt-6 text-sm text-warning">No se pudo consultar la revisión de identidades ambiguas.</p>}
{!identityReviewError && (identityReviews?.length ?? 0) > 0 && (
  <section className="mt-8 rounded-2xl border border-amber-400/30 bg-card p-6">
    <h2 className="text-xl font-bold text-foreground">Identidades por verificar</h2>
    <p className="mt-2 text-sm text-muted">Estas observaciones no son candidatos publicados. Contrasta la fuente y el historial; si corresponde, crea o completa la ficha manualmente antes de marcar la revisión.</p>
    <ul className="mt-4 space-y-4">
      {(identityReviews ?? []).map(item => <li key={item.id} className="rounded-xl border border-line p-4 text-sm text-soft">
        <p className="font-bold text-foreground">{item.original_title}</p>
        <p>{item.source_namespace} · {item.event_date ?? 'Fecha por confirmar'} · {item.event_time?.slice(0, 5) ?? 'Hora por confirmar'} · {item.venue ?? 'Recinto por confirmar'}</p>
        {item.source_record_id && <p className="mt-1 text-muted">ID de origen: {item.source_record_id}</p>}
        <p className="mt-2 text-warning">{item.reason}</p>
        <a className="mt-2 inline-block text-brand-soft underline" href={item.source_url} target="_blank" rel="noopener noreferrer">Revisar fuente ↗</a>
        <div className="mt-3 flex flex-wrap gap-3">
          <form action={createWeakIdentityCandidate}><input type="hidden" name="id" value={item.id} /><button className="rounded-xl bg-brand-strong px-3 py-2 font-bold text-white hover:bg-brand-deep" type="submit">Crear candidata pendiente</button></form>
          <form action={resolveWeakIdentity}><input type="hidden" name="id" value={item.id} /><button className="rounded-xl border border-line px-3 py-2 font-bold hover:bg-tint-strong" type="submit">Marcar revisión realizada</button></form>
        </div>
      </li>)}
    </ul>
  </section>
)}


<section className="mt-10">
  <h2 className="mb-5 text-xl font-bold text-foreground">
    Resumen de candidatos
  </h2>

  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    {[
      {
        label: "Pendientes",
        value: stats.pending,
        color: "text-warning",
      },
      {
        label: "Aprobados",
        value: stats.approved,
        color: "text-success",
      },
      {
        label: "Rechazados",
        value: stats.rejected,
        color: "text-danger",
      },
      {
        label: "Duplicados",
        value: stats.duplicate,
        color: "text-brand-soft",
      },
    ].map((item) => (
      <div
        key={item.label}
        className="rounded-2xl border border-line bg-card p-6"
      >
        <p className="text-sm text-muted">
          {item.label}
        </p>
        <p className={`mt-3 text-3xl font-black ${item.color}`}>
          {statsError ? "—" : item.value}
        </p>
      </div>
    ))}
  </div>

  {statsError && (
    <p className="mt-3 text-sm text-danger">
      No se pudieron consultar todas las estadísticas.
    </p>
  )}
</section>


      {/* Formulario para agregar nuevos espectáculos */}
      <CreateCandidateForm />


<section className="mt-8 rounded-3xl border border-line bg-card p-7">
  <h2 className="text-xl font-bold text-foreground">
    Buscar espectáculos
  </h2>

  <form
    action="/admin"
    method="GET"
    className="mt-5 grid gap-4 md:grid-cols-[1fr_220px_auto]"
  >
    <input
      name="q"
      type="search"
      maxLength={80}
      defaultValue={search}
      placeholder="Buscar comediante o show..."
      className="w-full rounded-xl border border-line bg-canvas px-4 py-3 text-foreground outline-none focus:border-brand-soft"
    />

    <select
      name="status"
      defaultValue={status}
      className="rounded-xl border border-line bg-canvas px-4 py-3 text-foreground"
    >
      <option value="all">Todos los estados</option>
      <option value="pending">Pendientes</option>
      <option value="approved">Aprobados</option>
      <option value="rejected">Rechazados</option>
      <option value="duplicate">Duplicados</option>
    </select>

    <button
      type="submit"
      className="rounded-xl bg-brand-strong px-6 py-3 font-bold text-white hover:bg-brand-deep"
    >
      Buscar
    </button>
  </form>

  <a
    href="/admin"
    className="mt-4 inline-block text-sm text-muted hover:text-foreground"
  >
    Limpiar filtros
  </a>

  <p className="mt-4 text-sm text-muted">
    {error
      ? "No se pudieron consultar los resultados."
      : `${count ?? 0} coincidencias. Mostrando hasta ${pageSize} registros por página.`}  </p>
</section>


      <section className="mt-8 rounded-3xl border border-line bg-card p-7">
        <h2 className="text-2xl font-bold text-foreground">
          Bandeja de revisión
        </h2>


        {error ? (
          <p className="mt-5 text-danger">
            No se pudo cargar la bandeja de eventos.
          </p>
        ) : candidates.length === 0 ? (
          <p className="mt-5 text-muted">
            Todavía no hay eventos pendientes de revisión.
          </p>
        ) : (
          <div className="mt-6 space-y-4">
            {candidates.map((candidate) => (
              <article
                key={candidate.id}
                className="rounded-2xl border border-line bg-tint p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-foreground">
                      {candidate.comedian ||
                        "Comediante por confirmar"}
                    </h3>

                    <p className="mt-1 text-sm text-soft">
                      {candidate.show ||
                        "Espectáculo por confirmar"}
                    </p>

                    <p className="mt-2 text-sm text-muted">
                      {candidate.event_date || "Sin fecha"}
                      {" · "}
                      {candidate.event_time?.slice(0, 5) ||
                        "Sin hora"}
                      {" · "}
                      {candidate.venue || "Sin recinto"}
                      {" · "}
                      {candidate.comuna || "Sin comuna"}
                    </p>

                    {candidate.price_from !== null && (
                      <p className="mt-2 text-sm text-muted">
                        Precio desde:{" "}
                        {formatPrice(candidate.price_from)}
                      </p>
                    )}
                  </div>

                  <span className="rounded-full border border-brand/20 bg-brand-strong/10 px-3 py-1 text-xs font-semibold text-brand-soft">
                    {candidate.review_status}
                  </span>
                </div>

                {candidate.source_url && (
                  <a
                    href={candidate.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 inline-block text-sm font-semibold text-brand-soft hover:underline"
                  >
                    Revisar fuente ↗
                  </a>
                )}

                {candidate.review_status === "pending" && (
                  <div className="mt-4 flex flex-wrap gap-5 text-sm text-soft">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" form="bulk-publish" name="id" value={candidate.id} />
                      Incluir en el lote
                    </label>
                    {/* Siempre disponible: la base puede detectar coincidencias que las notas no mencionan. */}
                    <label className={`flex items-center gap-2 ${needsReview(candidate) ? "text-warning" : "text-muted"}`}>
                      <input type="checkbox" form="bulk-publish" name="reviewed" value={candidate.id} />
                      Revisé coincidencias y contradicciones
                    </label>
                  </div>
                )}

                <CandidateActions candidate={candidate} />
                <CandidateEditor candidate={candidate} />
              </article>
            ))}
          </div>
        )}
      </section>

      {!error && (status === "pending" || status === "all") && <BulkPublishForm />}

      {!error && (
        <nav
          aria-label="Paginación de candidatos"
          className="mt-6 flex flex-wrap items-center justify-between gap-4"
        >
          <p className="text-sm text-muted">
            Página {page} de {totalPages}
            {" · "}
            {count ?? 0} coincidencias
          </p>

          <div className="flex items-center gap-3">
            {page > 1 ? (
              <a
                href={pageUrl(page - 1)}
                className="rounded-xl border border-line px-5 py-3 text-sm font-bold text-foreground hover:bg-tint-strong"
              >
                ← Anterior
              </a>
            ) : (
              <span className="rounded-xl border border-line px-5 py-3 text-sm text-muted">
                ← Anterior
              </span>
            )}

            {page < totalPages ? (
              <a
                href={pageUrl(page + 1)}
                className="rounded-xl bg-brand-strong px-5 py-3 text-sm font-bold text-white hover:bg-brand-deep"
              >
                Siguiente →
              </a>
            ) : (
              <span className="rounded-xl border border-line px-5 py-3 text-sm text-muted">
                Siguiente →
              </span>
            )}
          </div>
        </nav>
      )}

    </main>
  );
}


export default function AdminPage({
  searchParams,
}: {
  searchParams: Promise<AdminFilters>;
}) {
  return (
    <Suspense
      fallback={
        <main className="p-10 text-center text-muted">
          Cargando administración...
        </main>
      }
    >
      <AdminDashboard searchParams={searchParams} />
    </Suspense>
  );
}
