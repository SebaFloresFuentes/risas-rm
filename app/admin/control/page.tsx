import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ConfigForm, SimulationForm, StopForm } from "./ControlForms";

const sources = ["Ticketplus", "PuntoTicket", "Comedy Pass", "Club San Miguel", "Ticketealo", "Palermo Teatro Bar"];
const card = "rounded-3xl border border-white/10 bg-[#181720] p-6 sm:p-7";

async function Dashboard() {
  await connection();
  const supabase = await createClient();
  const auth = await supabase.auth.getClaims();
  if (auth.error || !auth.data?.claims?.sub) redirect("/admin/login");
  const admin = await supabase.from("admin_users").select("user_id").eq("user_id", auth.data.claims.sub).maybeSingle();
  if (admin.error || !admin.data) redirect("/admin/login?error=unauthorized");
  const [configuration, history, candidates, pending, lock] = await Promise.all([
    supabase.from("automatic_publishing_config").select("mode,enabled,policy_version,authorized_sources,revision,changed_at,changed_by").eq("singleton", true).maybeSingle(),
    supabase.from("automatic_publishing_config_history").select("revision,mode,enabled,policy_version,authorized_sources,changed_at,changed_by").order("revision", { ascending: false }).limit(20),
    supabase.from("event_candidates").select("id,comedian,show").eq("review_status", "pending").order("created_at", { ascending: false }).limit(100),
    supabase.from("event_candidates").select("id", { count: "exact", head: true }).eq("review_status", "pending"),
    supabase.rpc("radarrisas_engine_lock_status_v1"),
  ]);
  // Solo una migración autorizada (v1.1) puede abrir el cerrojo; sin respuesta fiable se considera cerrado.
  const unlocked = !lock.error && lock.data?.released === true;
  const config = configuration.data;
  return <main className="mx-auto max-w-7xl px-6 py-14">
    <header><Link className="text-sm font-semibold text-purple-300 hover:underline" href="/admin">← Volver a administración</Link><p className="mt-6 text-sm font-bold uppercase tracking-widest text-purple-400">Panel privado</p><h1 className="mt-3 text-4xl font-black text-white">Centro de control</h1><p className="mt-3 max-w-3xl text-zinc-400">Estado y controles de publicación. La configuración no sustituye la revisión de seguridad ni autoriza un despliegue a producción.</p></header>
    <div className="mt-8 grid gap-6 lg:grid-cols-2">
      <section className={card} aria-labelledby="state-title"><h2 id="state-title" className="text-xl font-bold text-white">Estado efectivo</h2>
        {configuration.error || !config ? <p role="alert" className="mt-4 text-amber-300">No se pudo consultar el estado efectivo. No se puede confirmar si el motor está activo o desactivado.</p> : <div className="mt-4 space-y-2 text-sm text-zinc-300">
          <p>Interruptor: <strong className={config.enabled ? "text-amber-300" : "text-emerald-300"}>{config.enabled ? "Habilitado" : "Apagado"}</strong></p><p>Modo: {config.mode}</p><p>Política: {config.policy_version} · Revisión: {config.revision}</p><p>Último cambio: {new Date(config.changed_at).toLocaleString("es-CL", { timeZone: "America/Santiago" })}</p><p>Responsable: {config.changed_by || "No registrado"}</p>
          <p>Fuentes autorizadas: {Object.entries(config.authorized_sources ?? {}).filter(([, enabled]) => enabled === true).map(([name]) => name).join(", ") || "ninguna"}</p>
        </div>}
        <p className="mt-4 text-xs text-zinc-500">Lectura obtenida al cargar la página. Si falla una operación o la conexión, el estado actual es desconocido hasta volver a consultarlo.</p>
        <p className="mt-5 text-sm text-zinc-400">Candidatos pendientes: {pending.error ? "no disponible" : pending.count ?? "no disponible"}. Elegibles, en revisión y bloqueados: no hay conteos actuales verificados; consulta una simulación individual.</p>
      </section>
      <section className={`${card} border-red-400/20`} aria-labelledby="stop-title"><h2 id="stop-title" className="text-xl font-bold text-white">Desactivación de emergencia</h2><StopForm /></section>
      <section className={card} aria-labelledby="config-title"><h2 id="config-title" className="text-xl font-bold text-white">Configuración administrativa</h2>{config && !configuration.error ? (unlocked ? <ConfigForm config={config} /> : <p role="status" className="mt-4 text-sm text-amber-200" data-testid="engine-locked">La activación automática está bloqueada en v1.0: el motor permanece en MANUAL, apagado y sin fuentes. La aprobación editorial manual y la desactivación de emergencia siguen disponibles.</p>) : <p className="mt-4 text-amber-300">No se puede configurar sin conocer el estado actual.</p>}</section>
      <section className={card} aria-labelledby="simulate-title"><h2 id="simulate-title" className="text-xl font-bold text-white">Simulación informativa</h2>{candidates.error ? <p role="alert" className="mt-4 text-amber-300">No se pudo consultar la lista de candidatos.</p> : <><SimulationForm candidates={candidates.data ?? []} /><p className="mt-4 text-xs text-zinc-500">Se muestran hasta 100 candidatos pendientes; consulta la bandeja para los demás.</p></>}</section>
    </div>
    <section className={`${card} mt-6`}><h2 className="text-xl font-bold text-white">Fuentes de descubrimiento</h2><p className="mt-2 text-sm text-zinc-400">Las seis tienen integración y verificador independiente en el código. Su funcionamiento actual y preparación efectiva requieren comprobación; autorizar no equivale a estar listo para publicar.</p><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{sources.map(source => <div key={source} className="rounded-xl border border-white/10 p-4"><p className="font-bold text-white">{source === "Ticketealo" ? "Ticketéalo" : source}</p><p className="mt-2 text-sm text-zinc-400">Descubrimiento: integrado · Extracción: sin comprobar · Verificador: implementado, funcionamiento sin comprobar · Autorización: {configuration.error || !config ? "desconocida" : config.authorized_sources?.[source] === true ? "autorizada" : "no autorizada"} · Preparación para publicar: sin confirmar</p></div>)}</div></section>
    <section className={`${card} mt-6`}><h2 className="text-xl font-bold text-white">Historial de configuración</h2>{history.error ? <p role="alert" className="mt-4 text-amber-300">No se pudo consultar el historial.</p> : !history.data?.length ? <p className="mt-4 text-zinc-400">No hay cambios registrados.</p> : <ol className="mt-4 space-y-3">{history.data.map(item => <li key={item.revision} className="rounded-xl border border-white/10 p-4 text-sm text-zinc-300">Revisión {item.revision} · {item.mode} · {item.enabled ? "habilitado" : "apagado"} · {item.policy_version}<br />{new Date(item.changed_at).toLocaleString("es-CL", { timeZone: "America/Santiago" })} · Responsable: {item.changed_by || "no registrado"}<br />Fuentes: {Object.entries(item.authorized_sources ?? {}).filter(([, enabled]) => enabled === true).map(([name]) => name).join(", ") || "ninguna"}</li>)}</ol>}</section>
  </main>;
}

export default function ControlPage() {
  return <Suspense fallback={<main className="p-10 text-center text-zinc-400">Cargando centro de control…</main>}><Dashboard /></Suspense>;
}
