"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { resolveSuggestions, type SuggestionActionState } from "./actions";
import { FIELD_LABELS, MAX_BULK_SUGGESTIONS, RESOLUTION_LABELS, RESULT_TITLES, isProvisionalValue, selectionLabel } from "@/lib/candidate-suggestions.mjs";

export type OpenSuggestion = {
  id: string;
  field: keyof typeof FIELD_LABELS;
  suggestedValue: string;
  currentValue: string | null;
  changedSinceSuggestion: boolean;
  provenance: string;
  identityStrength: string;
  runId: string | null;
  sourceUrl: string | null;
  createdAt: string;
  candidate: { id: string; label: string; when: string; venue: string; status: string } | null;
};

const initial: SuggestionActionState = { ok: false, message: "" };
const input = "mt-2 w-full rounded-xl border border-white/10 bg-[#0d0d15] px-4 py-3 text-white focus:outline-2 focus:outline-purple-400";
const when = (value: string) => new Date(value).toLocaleString("es-CL", { timeZone: "America/Santiago" });
const RESULT_STYLES: Record<string, string> = {
  success: "border-emerald-400/40 text-emerald-200",
  partial: "border-amber-400/40 text-amber-200",
  unchanged: "border-sky-400/40 text-sky-200",
  unconfirmed: "border-amber-400/40 text-amber-200",
  rejected: "border-rose-400/40 text-rose-200",
};

export default function SuggestionsForm({ suggestions }: { suggestions: OpenSuggestion[] }) {
  const [state, action, pending] = useActionState(resolveSuggestions, initial);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [confirmBulk, setConfirmBulk] = useState(false);
  const [seenState, setSeenState] = useState(state);
  // Tras una operación con cambios se limpian la nota y la confirmación; ante un
  // rechazo se conserva todo para corregir y reenviar. Las resueltas desaparecen
  // de la lista y por tanto de la selección visible.
  if (state !== seenState) {
    setSeenState(state);
    if (state.kind && state.kind !== "rejected") { setNote(""); setConfirmBulk(false); }
  }
  const visible = new Set(suggestions.map((s) => s.id));
  const chosen = [...selected].filter((id) => visible.has(id));
  const toggle = (id: string) => setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const allChosen = suggestions.length > 0 && chosen.length === Math.min(suggestions.length, MAX_BULK_SUGGESTIONS);

  // Envío controlado: sin el reinicio automático del formulario de React, las
  // casillas, el contador y los botones salen siempre del mismo estado.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const data = new FormData();
    for (const id of chosen) data.append("ids", id);
    data.set("decision", submitter?.value ?? "");
    data.set("note", note);
    if (confirmBulk && chosen.length > 1) data.set("confirm_bulk", "on");
    startTransition(() => action(data));
  }

  return <form onSubmit={submit} className="mt-6 space-y-5" aria-busy={pending}>
    {state.message && <div id="suggestions-result" role="status" aria-live="polite" className={`scroll-mt-24 rounded-xl border p-4 text-sm ${RESULT_STYLES[state.kind ?? "rejected"]}`}>
      <p className="font-semibold">{RESULT_TITLES[state.kind ?? "rejected"]}</p>
      <p className="mt-1">{state.message}</p>
      {state.items && state.items.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs">{state.items.map((item) => <li key={item.id}>{item.id.slice(0, 8)}: {RESOLUTION_LABELS[item.status as keyof typeof RESOLUTION_LABELS] ?? item.status}</li>)}</ul>}
    </div>}
    {suggestions.length === 0 ? <p className="text-zinc-300">No hay sugerencias abiertas.</p> : <>
      <div className="flex flex-wrap items-center gap-4 text-sm text-zinc-200">
        <label className="flex items-center gap-2"><input type="checkbox" checked={allChosen} onChange={() => setSelected(allChosen ? new Set() : new Set(suggestions.slice(0, MAX_BULK_SUGGESTIONS).map((s) => s.id)))} aria-label={`Seleccionar ${suggestions.length > MAX_BULK_SUGGESTIONS ? `las primeras ${MAX_BULK_SUGGESTIONS}` : "todas"} las sugerencias abiertas`} /> Seleccionar {suggestions.length > MAX_BULK_SUGGESTIONS ? `las primeras ${MAX_BULK_SUGGESTIONS}` : "todas"}</label>
      </div>
      <ul className="space-y-3">
        {suggestions.map((s) => {
          const provisional = isProvisionalValue(s.field, s.currentValue);
          return <li key={s.id} className={`rounded-xl border p-4 text-sm ${s.changedSinceSuggestion ? "border-amber-400/40" : "border-white/10"}`}>
            <label className="flex gap-3">
              <input type="checkbox" checked={selected.has(s.id)} onChange={() => toggle(s.id)} className="mt-1 h-5 w-5 shrink-0" aria-label={selectionLabel(s)} aria-describedby={`s-${s.id}`} />
              <span id={`s-${s.id}`} className="block space-y-1 text-zinc-200">
                <span className="block font-semibold text-white">{s.candidate ? `${s.candidate.label} · ${s.candidate.when} · ${s.candidate.venue}` : "Candidata no disponible"}</span>
                <span className="block">{FIELD_LABELS[s.field]}: <strong className="text-emerald-200">{s.suggestedValue}</strong> · valor actual: {provisional ? <span><em className="text-zinc-300">{s.currentValue}</em> <span className="rounded bg-sky-400/15 px-1.5 py-0.5 text-xs text-sky-200">provisional: aceptar lo reemplaza</span></span> : s.currentValue ? <span>{s.currentValue}</span> : <em className="text-zinc-400">vacío</em>}</span>
                {s.changedSinceSuggestion && <span role="note" className="block text-amber-300">El campo cambió desde la sugerencia: aceptar no lo sobrescribirá y la marcará como superada.</span>}
                {s.candidate && s.candidate.status !== "pending" && <span role="note" className="block text-amber-300">La candidata ya no está pendiente ({s.candidate.status}); aceptar no tendrá efecto.</span>}
                <span className="block text-xs text-zinc-400">Procedencia: {s.provenance} · Identidad: {s.identityStrength === "source_record" ? "registro de la fuente" : "clave de descubrimiento (identidad débil, revisa la función)"} · Registrada: {when(s.createdAt)}{s.runId ? ` · Ejecución: ${s.runId}` : ""}{s.sourceUrl ? <> · <a className="text-purple-300 hover:underline" href={s.sourceUrl} target="_blank" rel="noreferrer noopener">fuente</a></> : null}</span>
              </span>
            </label>
          </li>;
        })}
      </ul>
      <label className="block text-sm text-zinc-200">Nota para el historial (opcional, máximo 500 caracteres)
        <textarea name="note" maxLength={500} rows={2} className={input} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <p className="text-xs text-zinc-400">Aceptar solo completa el campo de una candidata pendiente; no cambia su estado de revisión ni publica. Cada sugerencia se resuelve por separado y queda registrada con responsable y fecha.</p>
      <div className="sticky bottom-0 z-10 -mx-2 space-y-3 rounded-xl border border-white/10 bg-[#181720]/95 p-3 backdrop-blur sm:-mx-3">
        <p className="text-sm text-zinc-200" aria-live="polite">{chosen.length} seleccionada{chosen.length === 1 ? "" : "s"}</p>
        {state.message && <p data-testid="result-summary" className={`text-xs ${RESULT_STYLES[state.kind ?? "rejected"].split(" ").find((c) => c.startsWith("text-"))}`}>Último resultado: {RESULT_TITLES[state.kind ?? "rejected"]} — {state.message} <a href="#suggestions-result" className="underline">ver detalle</a></p>}
        {chosen.length > 1 && <label className="flex gap-3 text-sm text-zinc-200"><input type="checkbox" checked={confirmBulk} onChange={(e) => setConfirmBulk(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0" /> Confirmo la aceptación en bloque: cada valor se copiará a su candidata pendiente si el campo no cambió.</label>}
        <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap">
          <button type="submit" value="accept" aria-label="Aceptar seleccionadas" disabled={pending || chosen.length === 0} className="rounded-xl bg-emerald-500 px-3 py-3 text-sm font-bold text-black disabled:opacity-40 sm:px-5">Aceptar<span className="hidden sm:inline"> seleccionadas</span></button>
          <button type="submit" value="dismiss" aria-label="Descartar seleccionadas" disabled={pending || chosen.length === 0} className="rounded-xl border border-white/20 px-3 py-3 text-sm font-bold text-white disabled:opacity-40 sm:px-5">Descartar<span className="hidden sm:inline"> seleccionadas</span></button>
        </div>
      </div>
    </>}
  </form>;
}
