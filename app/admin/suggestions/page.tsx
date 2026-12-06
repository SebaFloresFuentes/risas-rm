import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { FIELD_LABELS, responsibleLabel, suggestionsUnavailable } from "@/lib/candidate-suggestions.mjs";
import SuggestionsForm, { type OpenSuggestion } from "./SuggestionsForm";

const card = "rounded-3xl border border-white/10 bg-[#181720] p-6 sm:p-7";
const OPEN_LIMIT = 200;
type Field = keyof typeof FIELD_LABELS;
type Candidate = { id: string; comedian: string | null; show: string | null; event_date: string | null; event_time: string | null; venue: string | null; venue_address: string | null; comuna: string | null; ticket_url: string | null; review_status: string };
const when = (value: string) => new Date(value).toLocaleString("es-CL", { timeZone: "America/Santiago" });
const STATUS_LABELS: Record<string, string> = { accepted: "Aceptada", dismissed: "Descartada", superseded: "Superada" };
const RESOLUTION_REASONS: Record<string, string> = { editorial_change: "el campo cambió desde la sugerencia", candidate_not_pending: "la candidata ya no estaba pendiente", other_value_accepted: "se aceptó otro valor para el campo" };

async function Dashboard() {
  await connection();
  const supabase = await createClient();
  const auth = await supabase.auth.getClaims();
  if (auth.error || !auth.data?.claims?.sub) redirect("/admin/login");
  const currentUser = auth.data.claims.sub;
  const admin = await supabase.from("admin_users").select("user_id").eq("user_id", currentUser).maybeSingle();
  if (admin.error || !admin.data) redirect("/admin/login?error=unauthorized");

  const [open, openCount, resolved] = await Promise.all([
    supabase.from("event_candidate_suggestions").select("id,candidate_id,field,suggested_value,baseline_value,provenance,identity_strength,run_id,source_url,created_at").eq("status", "open").order("created_at", { ascending: true }).limit(OPEN_LIMIT),
    supabase.from("event_candidate_suggestions").select("id", { count: "exact", head: true }).eq("status", "open"),
    supabase.from("event_candidate_suggestions").select("id,candidate_id,field,suggested_value,status,resolution,resolved_at,resolved_by").neq("status", "open").order("resolved_at", { ascending: false }).limit(50),
  ]);
  const header = <header><Link className="text-sm font-semibold text-purple-300 hover:underline" href="/admin">← Volver a administración</Link><p className="mt-6 text-sm font-bold uppercase tracking-widest text-purple-400">Panel privado</p><h1 className="mt-3 text-4xl font-black text-white">Sugerencias de enriquecimiento</h1><p className="mt-3 max-w-3xl text-zinc-300">Valores con evidencia confirmada para completar campos vacíos de candidatas pendientes. La automatización solo propone; aceptar no aprueba ni publica.</p></header>;
  if (open.error) {
    return <main className="mx-auto max-w-5xl px-6 py-14">{header}<section className={`${card} mt-8`}><p role="alert" className="text-amber-300">{suggestionsUnavailable(open.error) ? "Las sugerencias no están instaladas en este entorno (migración 202612070001 no aplicada)." : "No se pudieron consultar las sugerencias. Recarga antes de decidir."}</p></section></main>;
  }

  const ids = [...new Set([...(open.data ?? []), ...(resolved.data ?? [])].map((s) => s.candidate_id))];
  const candidates = ids.length ? await supabase.from("event_candidates").select("id,comedian,show,event_date,event_time,venue,venue_address,comuna,ticket_url,review_status").in("id", ids) : { data: [] as Candidate[], error: null };
  const byId = new Map(((candidates.data ?? []) as Candidate[]).map((c) => [c.id, c]));
  const label = (c: Candidate) => [c.comedian, c.show].filter(Boolean).join(" — ") || "Sin comediante ni espectáculo";
  const suggestions: OpenSuggestion[] = (open.data ?? []).map((s) => {
    const c = byId.get(s.candidate_id);
    const field = s.field as Field;
    const current = c ? (c[field] ?? null) : null;
    return {
      id: s.id, field, suggestedValue: s.suggested_value, currentValue: current,
      changedSinceSuggestion: Boolean(c) && (current ?? null) !== (s.baseline_value ?? null),
      provenance: s.provenance, identityStrength: s.identity_strength, runId: s.run_id, sourceUrl: s.source_url, createdAt: s.created_at,
      candidate: c ? { id: c.id, label: label(c), when: [c.event_date, c.event_time?.slice(0, 5)].filter(Boolean).join(" ") || "sin fecha", venue: c.venue || "recinto sin confirmar", status: c.review_status } : null,
    };
  });

  return <main className="mx-auto max-w-5xl px-6 py-14">
    {header}
    <section className={`${card} mt-8`} aria-labelledby="open-title">
      <h2 id="open-title" className="text-xl font-bold text-white">Abiertas ({openCount.error ? "conteo no disponible" : openCount.count ?? 0})</h2>
      {candidates.error && <p role="alert" className="mt-4 text-amber-300">No se pudieron consultar las candidatas; el valor actual de cada campo es desconocido. La base igualmente rechazará aceptar si el campo cambió.</p>}
      <SuggestionsForm suggestions={suggestions} />
      {(openCount.count ?? 0) > OPEN_LIMIT && <p className="mt-4 text-xs text-zinc-400">Se muestran las {OPEN_LIMIT} más antiguas.</p>}
    </section>
    <section className={`${card} mt-6`} aria-labelledby="history-title">
      <h2 id="history-title" className="text-xl font-bold text-white">Historial reciente</h2>
      {resolved.error ? <p role="alert" className="mt-4 text-amber-300">No se pudo consultar el historial.</p> : !resolved.data?.length ? <p className="mt-4 text-zinc-400">Todavía no hay sugerencias resueltas.</p> :
        <ol className="mt-4 space-y-3">{resolved.data.map((s) => {
          const c = byId.get(s.candidate_id);
          return <li key={s.id} className="rounded-xl border border-white/10 p-4 text-sm text-zinc-300">
            <strong className="text-white">{STATUS_LABELS[s.status] ?? s.status}</strong> · {FIELD_LABELS[s.field as Field] ?? s.field}: {s.suggested_value}<br />
            {c ? `${label(c)} · ${c.event_date ?? "sin fecha"}` : "Candidata no disponible"}<br />
            <span className="text-xs text-zinc-400">{s.resolved_at ? when(s.resolved_at) : "sin fecha"} · Responsable: {responsibleLabel(s.resolved_by, currentUser)}{s.resolution ? ` · ${RESOLUTION_REASONS[s.resolution] ?? `Nota: ${s.resolution}`}` : ""}</span>
          </li>;
        })}</ol>}
    </section>
    <p className="mt-8"><Link className="text-sm font-semibold text-purple-300 hover:underline" href="/admin">← Volver a administración</Link></p>
  </main>;
}

export default function SuggestionsPage() {
  return <Suspense fallback={<main className="p-10 text-center text-zinc-400">Cargando sugerencias…</main>}><Dashboard /></Suspense>;
}
