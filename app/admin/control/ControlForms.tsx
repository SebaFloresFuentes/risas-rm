"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { diagnose, emergencyStop, updateConfig } from "./actions";

type Config = { revision: number; mode: string; enabled: boolean; policy_version: string; authorized_sources: Record<string, boolean> };
type Candidate = { id: string; comedian: string | null; show: string | null };
const initial: { ok: boolean; message: string; result?: unknown; conflict?: boolean } = { ok: false, message: "" };
const sources = ["Ticketplus", "PuntoTicket", "Comedy Pass", "Club San Miguel", "Ticketealo", "Palermo Teatro Bar"];
const input = "mt-2 w-full rounded-xl border border-white/10 bg-[#0d0d15] px-4 py-3 text-white focus:outline-2 focus:outline-purple-400";

function Message({ state }: { state: { ok: boolean; message: string } }) {
  return state.message ? <p role="status" className={`mt-4 text-sm ${state.ok ? "text-emerald-300" : "text-amber-300"}`}>{state.message}</p> : null;
}

export function ConfigForm({ config }: { config: Config }) {
  const [state, action, pending] = useActionState(updateConfig, initial);
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const refreshed = useRef<typeof state | null>(null);
  useEffect(() => { if (state.ok && refreshed.current !== state) { refreshed.current = state; router.refresh(); } }, [state, router]);
  useEffect(() => { if (state.ok) formRef.current?.reset(); }, [config.revision, state.ok]);
  return <form ref={formRef} action={action} onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); startTransition(() => action(data)); }} className="mt-5 space-y-5">
    <input type="hidden" name="revision" value={config.revision} />
    <label className="block text-sm text-zinc-300">Modo de publicación
      <select name="mode" defaultValue={config.mode} className={input}>
        <option value="MANUAL">Manual</option><option value="HYBRID">Híbrido</option><option value="EXTENDED">Extendido</option>
      </select>
    </label>
    <p className="text-sm text-zinc-400">Manual exige aprobación. Actualmente Híbrido y Extendido aplican los mismos criterios informativos; una simulación no autoriza publicaciones.</p>
    <label className="block text-sm text-zinc-300">Versión de política
      <input className={input} name="policy" value={config.policy_version} readOnly />
    </label>
    <p className="text-sm text-zinc-400">El motor actual solo admite la política a2-v1; otras versiones requieren implementación y validación por separado.</p>
    <label className="flex gap-3 text-sm text-zinc-200"><input type="checkbox" name="enabled" defaultChecked={config.enabled} /> Motor habilitado</label>
    <fieldset><legend className="font-semibold text-white">Autorización individual de fuentes</legend>
      <p className="mt-1 text-sm text-zinc-400">Autorizar no significa que la fuente esté preparada ni que pueda publicar.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">{sources.map(source => <label key={source} className="flex gap-3 text-sm text-zinc-200"><input type="checkbox" name="sources" value={source} defaultChecked={config.authorized_sources[source] === true} />{source === "Ticketealo" ? "Ticketéalo" : source}</label>)}</div>
    </fieldset>
    <label className="flex gap-3 text-sm text-amber-200"><input type="checkbox" name="confirm_change" required /> Confirmo el cambio de configuración y política.</label>
    <label className="flex gap-3 text-sm text-amber-200"><input type="checkbox" name="confirm_enable" /> Si habilito el motor, confirmo expresamente su activación.</label>
    <button disabled={pending} className="rounded-xl bg-purple-400 px-5 py-3 font-bold text-purple-950 disabled:opacity-50">{pending ? "Guardando…" : "Guardar configuración"}</button>
    <Message state={state} />
    {state.conflict && <button type="button" className="rounded-xl border border-purple-400/40 px-5 py-3 text-sm font-bold text-purple-200" onClick={() => { const confirm = formRef.current?.querySelector<HTMLInputElement>('input[name="confirm_change"]'); if (confirm) confirm.checked = false; router.refresh(); }}>Actualizar estado sin borrar mi edición</button>}
  </form>;
}

export function StopForm() {
  const [state, action, pending] = useActionState(emergencyStop, initial);
  const router = useRouter();
  const refreshed = useRef<typeof state | null>(null);
  useEffect(() => { if (state.ok && refreshed.current !== state) { refreshed.current = state; router.refresh(); } }, [state, router]);
  return <form action={action} className="mt-4 space-y-4">
    <p className="text-sm text-zinc-300">Solicita MANUAL, motor apagado y ninguna fuente autorizada. Esto no ejecuta la migración SQL de emergencia.</p>
    <label className="flex gap-3 text-sm text-zinc-200"><input type="checkbox" name="confirm_stop" required /> Confirmo la desactivación.</label>
    <button disabled={pending} className="rounded-xl border border-red-400/50 px-5 py-3 font-bold text-red-200 hover:bg-red-400/10 disabled:opacity-50">{pending ? "Desactivando…" : "Desactivar publicación automática"}</button>
    <Message state={state} />
  </form>;
}

export function SimulationForm({ candidates }: { candidates: Candidate[] }) {
  const [state, action, pending] = useActionState(diagnose, initial);
  const value = state.result as { evaluation?: { classification?: string; reasons?: string[] }; context?: Record<string, unknown>; verification?: { result?: string; checked_at?: string; expires_at?: string } | null; evaluated_at?: string } | undefined;
  const expires = value?.verification?.expires_at ? Date.parse(value.verification.expires_at) : NaN;
  const evaluated = value?.evaluated_at ? Date.parse(value.evaluated_at) : NaN;
  const freshness = Number.isFinite(expires) && Number.isFinite(evaluated) ? (expires > evaluated ? "vigente por fecha" : "vencida") : "vigencia desconocida";
  return <form action={action} className="mt-5 space-y-4">
    <p className="text-sm text-zinc-400">Consulta sin escrituras. Solo se evalúan observaciones vinculadas; la falta de vinculación puede impedir una evaluación completa.</p>
    <label className="block text-sm text-zinc-300">Candidato pendiente
      <select name="candidate_id" required className={input} defaultValue=""><option value="" disabled>Selecciona una ficha</option>{candidates.map(c => <option value={c.id} key={c.id}>{c.comedian || "Artista sin confirmar"} — {c.show || "Espectáculo sin confirmar"}</option>)}</select>
    </label>
    <label className="block text-sm text-zinc-300">Modo hipotético<select name="mode" className={input} defaultValue="HYBRID"><option value="MANUAL">Manual</option><option value="HYBRID">Híbrido</option><option value="EXTENDED">Extendido</option></select></label>
    <button disabled={pending || candidates.length === 0} className="rounded-xl border border-purple-400/40 px-5 py-3 font-bold text-purple-200 disabled:opacity-50">{pending ? "Consultando…" : "Simular sin publicar"}</button>
    <Message state={state} />
    {value && <div className="rounded-xl border border-white/10 bg-black/20 p-4 text-sm text-zinc-300" aria-live="polite">
      <p className="font-bold text-white">Resultado informativo: {value.evaluation?.classification ?? "desconocido"}</p>
      <p className="mt-2">Motivos: {value.evaluation?.reasons?.join(", ") || "ninguno informado"}</p>
      <p className="mt-2">Fecha: {String(value.context?.date_status ?? "sin evidencia")}; identidad: {String(value.context?.identity ?? "desconocida")}; historial: {String(value.context?.history ?? "desconocido")}.</p>
      <p className="mt-2">Verificación independiente: {value.verification?.result ?? "sin información"}; {freshness}{value.verification?.expires_at ? `; vencimiento ${new Date(value.verification.expires_at).toLocaleString("es-CL", { timeZone: "America/Santiago" })}` : ""}.</p>
      <p className="mt-2 text-amber-200">La elegibilidad no comprueba por sí sola el interruptor, la fuente autorizada ni todos los controles de publicación.</p>
      <details className="mt-3"><summary className="cursor-pointer text-purple-300">Ver evidencia técnica</summary><pre className="mt-2 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(value, null, 2)}</pre></details>
    </div>}
  </form>;
}
