"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { updateEvent, type EventFormState } from "@/app/admin/eventos/actions";

export type PublishedEvent = {
  id: string; slug: string; updated_at: string; comedian: string; show: string; event_date: string; event_time: string;
  venue: string; venue_address: string | null; comuna: string; price_from: number | null; ticket_url: string | null;
  image_url: string | null; availability_status: string; featured: boolean; verified: boolean; archived_at: string | null;
  cancelled_at: string | null;
  manual_fields: string[];
};

const FIELDS = [
  ["comedian", "Comediante", "text"], ["show", "Espectáculo", "text"], ["event_date", "Fecha", "date"], ["event_time", "Hora", "time"],
  ["venue", "Recinto", "text"], ["venue_address", "Dirección", "text"], ["comuna", "Comuna", "text"], ["price_from", "Precio desde (CLP)", "number"],
  ["ticket_url", "Enlace de compra", "url"], ["image_url", "Imagen", "url"],
] as const;

const input = "mt-1 w-full rounded-xl border border-line bg-canvas px-3 py-2 text-foreground";

export default function PublishedEventForm({ event }: { event: PublishedEvent }) {
  const [state, action, pending] = useActionState(updateEvent, { ok: true, message: "" } as EventFormState);

  // Sin esto React reinicia el formulario y lo escrito se pierde cuando se rechaza el cambio.
  const submit = (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    const data = new FormData(submitEvent.currentTarget, (submitEvent.nativeEvent as SubmitEvent).submitter);
    startTransition(() => action(data));
  };

  return (
    <form key={event.updated_at} action={action} onSubmit={submit} className="mt-4 grid gap-3 md:grid-cols-2">
      <input type="hidden" name="original" value={JSON.stringify(event)} />
      {FIELDS.map(([name, label, type]) => (
        <label key={name} className="text-sm text-muted">
          {label}
          <input name={name} type={type} defaultValue={name === "event_time" ? event.event_time.slice(0, 5) : (event[name] ?? "")} className={input} />
        </label>
      ))}
      <label className="text-sm text-muted">
        Disponibilidad
        <select name="availability_status" defaultValue={event.availability_status} className={input}>
          <option value="unknown">Sin confirmar</option>
          <option value="available">Disponible</option>
          <option value="limited">Últimas entradas</option>
          <option value="sold_out">Agotado</option>
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm text-soft">
        <input type="checkbox" name="featured" defaultChecked={event.featured} /> Destacado
      </label>
      {event.manual_fields.length > 0 && (
        <label className="flex items-center gap-2 text-sm text-warning md:col-span-2">
          <input type="checkbox" name="release_automation" /> Devolver precio y disponibilidad a la verificación automática
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <button type="submit" name="intent" value="save" disabled={pending} className="rounded-xl bg-brand-strong px-5 py-3 text-sm font-bold text-white hover:bg-brand-deep disabled:opacity-50">
          {pending ? "Guardando…" : "Guardar cambios"}
        </button>
        <button type="submit" name="intent" value={event.verified ? "hide" : "restore"} disabled={pending} className="rounded-xl border border-line px-5 py-3 text-sm font-bold hover:bg-tint-strong disabled:opacity-50">
          {event.verified ? "Retirar de la web" : "Restaurar en la web"}
        </button>
        <button type="submit" name="intent" value={event.cancelled_at ? "uncancel" : "cancel"} disabled={pending} className="rounded-xl border border-line px-5 py-3 text-sm font-bold text-warning hover:bg-tint-strong disabled:opacity-50">
          {event.cancelled_at ? "Quitar cancelación" : "Marcar como cancelada"}
        </button>
        {state.message && <p role="status" className={`text-sm ${state.ok ? "text-success" : "text-danger"}`}>{state.message}</p>}
      </div>
    </form>
  );
}
