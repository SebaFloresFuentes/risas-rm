"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { saveCandidate, type SaveCandidateState } from "@/app/admin/actions";
import { createSaveGuard } from "@/lib/candidate-save.mjs";

const initialState: SaveCandidateState = { ok: false, message: "" };

export default function CandidateEditForm({
  candidateId,
  missing,
  children,
}: {
  candidateId: string;
  missing: (string | null)[];
  children: ReactNode;
}) {
  const [guard] = useState(() => createSaveGuard(saveCandidate));
  const [state, action, pending] = useActionState<SaveCandidateState, FormData>(guard.run, initialState);
  const formRef = useRef<HTMLFormElement>(null);

  // Solo tras guardar bien se vuelven a mostrar los valores del servidor.
  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  // Envío controlado: React no reinicia el formulario, así que ante un fallo se
  // conserva lo escrito.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!guard.begin()) return;
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }

  return (
    <form ref={formRef} method="post" onSubmit={submit} aria-busy={pending} className="mt-5">
      <fieldset disabled={pending} className="grid gap-4 md:grid-cols-2">
        <p className="text-sm text-muted md:col-span-2">Puedes guardar datos parciales. Para publicar es obligatorio completar artista, espectáculo, fecha, hora, recinto, comuna y enlaces.</p>
        {missing.length > 0 && <p className="text-sm text-warning md:col-span-2">Pendiente para publicar: {missing.join(", ")}.</p>}
        <input type="hidden" name="id" value={candidateId} />

        {children}

        <div className="md:col-span-2">
          <button
            type="submit"
            disabled={pending}
            className="rounded-xl bg-brand-strong px-6 py-3 text-sm font-bold text-white transition hover:bg-brand-deep disabled:cursor-not-allowed disabled:opacity-40"
          >
            {pending ? "Guardando…" : "Guardar cambios"}
          </button>
          {state.message && !pending && (
            <p role={state.ok ? "status" : "alert"} className={`mt-3 text-sm ${state.ok ? "text-success" : "text-danger"}`}>
              {state.message}
            </p>
          )}
        </div>
      </fieldset>
    </form>
  );
}
