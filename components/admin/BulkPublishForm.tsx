"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { publishCandidates, type BulkPublishState } from "@/app/admin/actions";

const initial: BulkPublishState = { message: "", failures: [] };

// Las casillas de cada ficha se asocian a este formulario con form="bulk-publish".
export default function BulkPublishForm() {
  const [state, action, pending] = useActionState(publishCandidates, initial);
  // React reinicia el formulario tras una acción y borraría la selección al fallar una validación.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  };

  return (
    <form id="bulk-publish" action={action} onSubmit={submit} className="mt-6 rounded-2xl border border-line bg-card p-5">
      <h2 className="text-lg font-bold text-foreground">Aprobación por lote</h2>
      <label className="mt-3 flex items-center gap-2 text-sm text-soft">
        <input
          type="checkbox"
          onChange={(change) => {
            const boxes = document.querySelectorAll<HTMLInputElement>('input[type=checkbox][form="bulk-publish"][name="id"]');
            Array.from(boxes).slice(0, 25).forEach((box) => { box.checked = change.target.checked; });
          }}
        />
        Seleccionar las fichas de esta página (máximo 25)
      </label>
      <label className="mt-3 flex items-start gap-2 text-sm text-soft">
        <input type="checkbox" name="confirmed" value="yes" className="mt-1" />
        Revisé las fuentes de las fichas seleccionadas, incluidas las de año inferido.
      </label>
      <button type="submit" disabled={pending} className="mt-4 rounded-xl bg-brand-strong px-5 py-3 text-sm font-bold text-white hover:bg-brand-deep disabled:opacity-50">
        {pending ? "Publicando…" : "Publicar seleccionadas"}
      </button>
      {state.message && <p role="status" className="mt-3 text-sm text-foreground">{state.message}</p>}
      {state.failures.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-sm text-warning">
          {state.failures.map((failure) => <li key={failure}>{failure}</li>)}
        </ul>
      )}
    </form>
  );
}
