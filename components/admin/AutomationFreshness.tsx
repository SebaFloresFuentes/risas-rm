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
  // Columnas literales: el comprobador de promoción las contrasta con las
  // migraciones aplicadas en producción (202611250001).
  const [attempt, verified, total, unknown] = await Promise.all([
    supabase.from("events").select("availability_last_attempt_at")
      .not("availability_last_attempt_at", "is", null)
      .order("availability_last_attempt_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("events").select("availability_verified_at")
      .not("availability_verified_at", "is", null)
      .order("availability_verified_at", { ascending: false }).limit(1).maybeSingle(),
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

  const status = commercialFreshness({
    latestAttemptAt: attempt.data?.availability_last_attempt_at ?? null,
    latestVerifiedAt: verified.data?.availability_verified_at ?? null,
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
        {status.verifiedLabel ?? "sin registro"}
        {status.upcomingEvents !== null &&
          ` · Funciones próximas: ${status.upcomingEvents}, sin disponibilidad confirmada (unknown): ${status.upcomingUnknown ?? "?"}`}
      </p>
      <p className="mt-1 text-xs text-zinc-500">
        Los ciclos programados de GitHub pueden retrasarse varias horas. Los avisos automáticos por correo de
        Healthchecks aún no están validados: si la tarjeta no está en verde, revisa GitHub Actions.
      </p>
    </section>
  );
}
