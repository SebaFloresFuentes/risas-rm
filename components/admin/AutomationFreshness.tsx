import { createClient } from "@/lib/supabase/server";
import { todayInChile } from "@/lib/chile-date";
import { commercialFreshness } from "@/lib/automation-freshness.mjs";

// C.3: frescura de la verificación comercial. Solo lectura, con la sesión
// del administrador; se renderiza después de comprobar el acceso al panel.
const STYLES = {
  ok: "border-emerald-400/30 text-emerald-300",
  stale: "border-amber-400/40 text-amber-300",
  critical: "border-red-400/40 text-red-300",
  unknown: "border-amber-400/40 text-amber-300",
} as const;

export default async function AutomationFreshness() {
  const supabase = await createClient();
  const today = todayInChile();
  const upcoming = () =>
    supabase.from("events").select("id", { count: "exact", head: true }).is("archived_at", null).gte("event_date", today);
  const latest = (column: "availability_last_attempt_at" | "availability_verified_at") =>
    supabase.from("events").select(column).not(column, "is", null).order(column, { ascending: false }).limit(1).maybeSingle();

  const [attempt, verified, total, unknown] = await Promise.all([
    latest("availability_last_attempt_at"),
    latest("availability_verified_at"),
    upcoming(),
    upcoming().eq("availability_status", "unknown"),
  ]);

  if (attempt.error || verified.error || total.error || unknown.error) {
    return (
      <section className={`mt-8 rounded-2xl border bg-[#181720] p-5 text-sm ${STYLES.unknown}`} role="status">
        No se pudo consultar la frescura de la verificación comercial. No se asume que la automatización esté funcionando.
      </section>
    );
  }

  const row = (value: unknown, column: string) =>
    value && typeof value === "object" ? ((value as Record<string, unknown>)[column] as string | null) : null;
  const status = commercialFreshness({
    latestAttemptAt: row(attempt.data, "availability_last_attempt_at"),
    latestVerifiedAt: row(verified.data, "availability_verified_at"),
    upcomingEvents: total.count,
    upcomingUnknown: unknown.count,
  });

  return (
    <section
      className={`mt-8 rounded-2xl border bg-[#181720] p-5 text-sm ${STYLES[status.level]}`}
      role={status.level === "ok" ? "status" : "alert"}
    >
      <h2 className="font-bold text-white">Automatización comercial</h2>
      <p className="mt-2">{status.message}</p>
      <p className="mt-1 text-zinc-400">
        Última confirmación de disponibilidad:{" "}
        {status.hoursSinceVerified === null ? "sin registro" : `hace ${status.hoursSinceVerified} h`}
        {status.upcomingEvents !== null &&
          ` · Funciones próximas: ${status.upcomingEvents}, sin disponibilidad confirmada (unknown): ${status.upcomingUnknown ?? "?"}`}
      </p>
      <p className="mt-1 text-xs text-zinc-500">
        Los cron de GitHub pueden retrasarse varias horas; Healthchecks avisa por correo si un ciclo no llega.
      </p>
    </section>
  );
}
