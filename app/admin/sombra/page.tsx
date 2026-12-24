import { Suspense } from "react";
import { requireAdmin } from "../require-admin";
import { evaluateShadow } from "./actions";

type Row = { evaluated_on: string; comedian: string | null; event_date: string | null; review_status: string; reasons: string[]; would_publish: boolean; would_publish_if_year_accepted: boolean };

const REASONS: Record<string, string> = {
  missing_fields: "faltan datos", show_not_identified: "show genérico", not_upcoming: "no es futura", unofficial_link: "enlace no oficial",
  stale_source: "fuente sin revisar en 24 h", year_inferred: "año inferido", review_flag: "contradicción", history_match: "historial",
  possible_duplicate: "posible duplicado", slot_already_published: "horario ya publicado", not_independently_verified: "sin verificación independiente",
};

async function ShadowReport() {
  const supabase = await requireAdmin();
  const { data, error } = await supabase.rpc("radarrisas_admin_shadow_report_v1");
  const rows = (data ?? []) as Row[];

  return (
    <main className="mx-auto max-w-5xl px-6 py-14">
      <a href="/admin" className="text-sm font-bold text-brand-soft">← Panel</a>
      <h1 className="mt-3 text-3xl font-black text-foreground">Publicación automática en sombra</h1>
      <p className="mt-2 text-sm text-muted">Registra qué se habría publicado para compararlo con tus decisiones. No publica nada.</p>
      <form action={evaluateShadow} className="mt-5">
        <button type="submit" className="rounded-xl bg-brand-strong px-5 py-3 text-sm font-bold text-white hover:bg-brand-deep">Evaluar pendientes ahora</button>
      </form>
      {error ? (
        <p className="mt-6 text-danger">No se pudo consultar. Verifica que la migración v1.0.1 esté aplicada.</p>
      ) : (
        <ul className="mt-6 space-y-2 text-sm">
          {rows.map((row, index) => (
            <li key={index} className="rounded-xl border border-line bg-card p-4 text-soft">
              <strong className="text-foreground">{row.comedian ?? "Sin nombre"}</strong> · {row.event_date} · evaluada {row.evaluated_on} · decisión actual: {row.review_status}
              <p className="mt-1 text-muted">
                {row.would_publish ? "Se habría publicado." : row.would_publish_if_year_accepted ? "Se habría publicado si se aceptara el año inferido." : "No se habría publicado."}
                {row.reasons.length > 0 && ` Motivos: ${row.reasons.map((reason) => REASONS[reason] ?? reason).join(", ")}.`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<main className="p-10 text-center text-muted">Cargando…</main>}>
      <ShadowReport />
    </Suspense>
  );
}
