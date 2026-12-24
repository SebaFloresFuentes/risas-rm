import { Suspense } from "react";
import { requireAdmin } from "../require-admin";
import { evaluateShadow } from "./actions";

type Row = { evaluated_on: string; comedian: string | null; event_date: string | null; review_status: string; reasons: string[]; would_publish: boolean; would_publish_if_year_accepted: boolean };

const REASONS: Record<string, string> = {
  missing_fields: "faltan datos", show_not_identified: "show genérico", not_upcoming: "no es futura", unofficial_link: "enlace no oficial",
  stale_source: "fuente sin revisar en 24 h", year_inferred: "año inferido", review_flag: "contradicción", history_match: "historial",
  possible_duplicate: "posible duplicado", slot_already_published: "horario ya publicado", not_independently_verified: "sin verificación independiente",
};

// Sin fuentes verificadas de forma independiente casi nada pasa la regla completa;
// estas lecturas permiten comparar el resto de las condiciones con tus decisiones.
const PENDING_PROOF = new Set(["not_independently_verified", "year_inferred"]);
// Regla propuesta «ticketera oficial» (sin decidir): además admite un show genérico
// cuando el comediante está identificado. La lectura independiente sigue siendo obligatoria.
const OFFICIAL_SOURCE = new Set([...PENDING_PROOF, "show_not_identified"]);
function verdict(row: Row) {
  if (row.would_publish) return "Se habría publicado.";
  if (row.would_publish_if_year_accepted) return "Se habría publicado si se aceptara el año inferido.";
  if (row.reasons.every((reason) => PENDING_PROOF.has(reason))) return "Cumple el resto de las condiciones; falta verificación independiente.";
  if (row.comedian && row.reasons.every((reason) => OFFICIAL_SOURCE.has(reason))) return "Cumpliría la regla propuesta de ticketera oficial (show genérico); falta verificación independiente.";
  return "No se habría publicado.";
}

async function ShadowReport() {
  const supabase = await requireAdmin();
  const { data, error } = await supabase.rpc("radarrisas_admin_shadow_report_v1");
  const rows = (data ?? []) as Row[];
  const summary = new Map<string, number>();
  for (const row of rows) summary.set(verdict(row), (summary.get(verdict(row)) ?? 0) + 1);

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
        <>
        <p className="mt-6 text-sm text-muted">Últimas {rows.length} evaluaciones{rows.length === 500 ? " (máximo mostrado)" : ""}.</p>
        <ul className="mt-2 list-disc pl-5 text-sm text-soft">
          {[...summary].map(([label, total]) => <li key={label}><strong className="text-foreground">{total}</strong> — {label}</li>)}
        </ul>
        <ul className="mt-6 space-y-2 text-sm">
          {rows.map((row, index) => (
            <li key={index} className="rounded-xl border border-line bg-card p-4 text-soft">
              <strong className="text-foreground">{row.comedian ?? "Sin nombre"}</strong> · {row.event_date} · evaluada {row.evaluated_on} · decisión actual: {row.review_status}
              <p className="mt-1 text-muted">
                {verdict(row)}
                {row.reasons.length > 0 && ` Motivos: ${row.reasons.map((reason) => REASONS[reason] ?? reason).join(", ")}.`}
              </p>
            </li>
          ))}
        </ul>
        </>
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
