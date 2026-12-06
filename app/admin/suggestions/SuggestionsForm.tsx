"use client";

import { useActionState, useState } from "react";
import { resolveSuggestions, type SuggestionActionState } from "./actions";
import { FIELD_LABELS, MAX_BULK_SUGGESTIONS, RESOLUTION_LABELS } from "@/lib/candidate-suggestions.mjs";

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

export default function SuggestionsForm({ suggestions }: { suggestions: OpenSuggestion[] }) {
  const [state, action, pending] = useActionState(resolveSuggestions, initial);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const visible = new Set(suggestions.map((s) => s.id));
  const chosen = [...selected].filter((id) => visible.has(id));
  const toggle = (id: string) => setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const allChosen = suggestions.length > 0 && chosen.length === Math.min(suggestions.length, MAX_BULK_SUGGESTIONS);
  return <form action={action} className="mt-6 space-y-5">
    <div className="flex flex-wrap items-center gap-4 text-sm text-zinc-300">
      <label className="flex items-center gap-2"><input type="checkbox" checked={allChosen} onChange={() => setSelected(allChosen ? new Set() : new Set(suggestions.slice(0, MAX_BULK_SUGGESTIONS).map((s) => s.id)))} /> Seleccionar {suggestions.length > MAX_BULK_SUGGESTIONS ? `las primeras ${MAX_BULK_SUGGESTIONS}` : "todas"}</label>
      <span>{chosen.length} seleccionada{chosen.length === 1 ? "" : "s"}</span>
    </div>
    <ul className="space-y-3">
      {suggestions.map((s) => <li key={s.id} className={`rounded-xl border p-4 text-sm ${s.changedSinceSuggestion ? "border-amber-400/40" : "border-white/10"}`}>
        <label className="flex gap-3">
          <input type="checkbox" name="ids" value={s.id} checked={selected.has(s.id)} onChange={() => toggle(s.id)} className="mt-1" aria-describedby={`s-${s.id}`} />
          <span id={`s-${s.id}`} className="block space-y-1 text-zinc-300">
            <span className="block font-semibold text-white">{s.candidate ? `${s.candidate.label} · ${s.candidate.when} · ${s.candidate.venue}` : "Candidata no disponible"}</span>
            <span className="block">{FIELD_LABELS[s.field]}: <strong className="text-emerald-200">{s.suggestedValue}</strong> · valor actual: {s.currentValue ? <span>{s.currentValue}</span> : <em className="text-zinc-500">vacío</em>}</span>
            {s.changedSinceSuggestion && <span role="note" className="block text-amber-300">El campo cambió desde la sugerencia: aceptar no lo sobrescribirá y la marcará como superada.</span>}
            {s.candidate && s.candidate.status !== "pending" && <span role="note" className="block text-amber-300">La candidata ya no está pendiente ({s.candidate.status}); aceptar no tendrá efecto.</span>}
            <span className="block text-xs text-zinc-500">Procedencia: {s.provenance} · Identidad: {s.identityStrength === "source_record" ? "registro de la fuente" : "clave de descubrimiento (identidad débil, revisa la función)"} · Registrada: {when(s.createdAt)}{s.runId ? ` · Ejecución: ${s.runId}` : ""}{s.sourceUrl ? <> · <a className="text-purple-300 hover:underline" href={s.sourceUrl} target="_blank" rel="noreferrer noopener">fuente</a></> : null}</span>
          </span>
        </label>
      </li>)}
    </ul>
    <label className="block text-sm text-zinc-300">Nota para el historial (opcional, máximo 500 caracteres)
      <textarea name="note" maxLength={500} rows={2} className={input} />
    </label>
    {chosen.length > 1 && <label className="flex gap-3 text-sm text-zinc-200"><input type="checkbox" name="confirm_bulk" /> Confirmo la aceptación en bloque: cada valor se copiará a su candidata pendiente si el campo no cambió.</label>}
    <div className="flex flex-wrap gap-3">
      <button type="submit" name="decision" value="accept" disabled={pending || chosen.length === 0} className="rounded-xl bg-emerald-500 px-5 py-3 text-sm font-bold text-black disabled:opacity-40">Aceptar seleccionadas</button>
      <button type="submit" name="decision" value="dismiss" disabled={pending || chosen.length === 0} className="rounded-xl border border-white/20 px-5 py-3 text-sm font-bold text-white disabled:opacity-40">Descartar seleccionadas</button>
    </div>
    <p className="text-xs text-zinc-500">Aceptar solo completa el campo de una candidata pendiente; no cambia su estado de revisión ni publica. Cada sugerencia se resuelve por separado y queda registrada con responsable y fecha.</p>
    {state.message && <div role="status" className={`text-sm ${state.ok ? "text-emerald-300" : "text-amber-300"}`}>
      <p>{state.message}</p>
      {state.items && state.items.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs">{state.items.map((item) => <li key={item.id}>{item.id.slice(0, 8)}: {RESOLUTION_LABELS[item.status as keyof typeof RESOLUTION_LABELS] ?? item.status}</li>)}</ul>}
    </div>}
  </form>;
}
