
"use client";

import { useActionState, useState } from "react";
import type { FormEvent } from "react";

import {
  publishCandidate,
  type PublishState,
} from "@/app/admin/actions";

type PublishButtonProps = {
  candidateId: string;
  comedian: string | null;
  show: string | null;
  eventDate: string | null;
  eventTime: string | null;
  venue: string | null;
  comuna: string | null;
  sourceUrl: string | null;
  ticketUrl: string | null;
};

const initialState: PublishState = {
  success: false,
  message: "",
};

export default function PublishButton({
  candidateId,
  comedian,
  show,
  eventDate,
  eventTime,
  venue,
  comuna,
  sourceUrl,
  ticketUrl,
}: PublishButtonProps) {
  const [state, formAction, pending] = useActionState(
    publishCandidate,
    initialState
  );

  const [showConfirmation, setShowConfirmation] = useState(false);
  const [verified, setVerified] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (!verified) {
      event.preventDefault();
      return;
    }

    const confirmed = window.confirm(
      "¿Confirmas que verificaste este espectáculo y quieres publicarlo en RadarRisas?"
    );

    if (!confirmed) {
      event.preventDefault();
    }
  }

  return (
    <div className="w-full">
      <button
        type="button"
        onClick={() => setShowConfirmation((value) => !value)}
        className="rounded-xl bg-brand-strong px-5 py-2 text-sm font-black text-white transition hover:bg-brand-deep"
      >
        {showConfirmation
          ? "Ocultar confirmación"
          : "Aprobar y publicar"}
      </button>

      {showConfirmation && (
        <div className="mt-5 rounded-2xl border border-brand/30 bg-brand-strong/[0.05] p-5">
          <h4 className="text-lg font-bold text-foreground">
            Confirmar publicación
          </h4>

          <p className="mt-2 text-sm text-muted">
            Revisa cuidadosamente la información antes de
            agregar este espectáculo a la cartelera pública.
          </p>

          <dl className="mt-5 space-y-3 text-sm">
            {[
              ["Comediante", comedian],
              ["Espectáculo", show],
              ["Fecha", eventDate],
              ["Hora", eventTime?.slice(0, 5)],
              ["Recinto", venue],
              ["Comuna", comuna],
            ].map(([label, value]) => (
              <div
                key={label}
                className="flex flex-wrap justify-between gap-2 border-b border-line pb-2"
              >
                <dt className="text-muted">{label}</dt>
                <dd className="font-semibold text-foreground">
                  {value || "Sin confirmar"}
                </dd>
              </div>
            ))}
          </dl>

          <div className="mt-5 space-y-3 text-sm">
            <div>
              <p className="text-muted">
                Fuente de información
              </p>
              {sourceUrl ? (
                <a
                  href={sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all text-brand-soft underline"
                >
                  Revisar fuente ↗
                </a>
              ) : (
                <p className="text-danger">
                  Sin fuente registrada
                </p>
              )}
            </div>

            <div>
              <p className="text-muted">
                Venta de entradas
              </p>
              {ticketUrl ? (
                <a
                  href={ticketUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all text-brand-soft underline"
                >
                  Revisar venta ↗
                </a>
              ) : (
                <p className="text-danger">
                  Sin enlace de entradas
                </p>
              )}
            </div>
          </div>

          <form
            action={formAction}
            onSubmit={handleSubmit}
            className="mt-6"
          >
            <input
              type="hidden"
              name="id"
              value={candidateId}
            />

            <input
              type="hidden"
              name="confirmed"
              value={verified ? "yes" : "no"}
            />

            <label className="flex cursor-pointer items-start gap-3 text-sm text-soft">
              <input
                type="checkbox"
                checked={verified}
                onChange={(event) =>
                  setVerified(event.target.checked)
                }
                className="mt-1 h-4 w-4 accent-[#c9002c]"
              />

              <span>
                Confirmo que revisé la información,
                comprobé la fuente y verifiqué
                el enlace de entradas de este espectáculo.
              </span>
            </label>

            <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm text-soft">
              <input type="checkbox" name="duplicate_reviewed" value="yes" className="mt-1 h-4 w-4 accent-brand-soft" />
              <span>Si existe una posible coincidencia, confirmo que la revisé y que esta función no duplica una publicación existente.</span>
            </label>

            <button
              type="submit"
              disabled={!verified || pending || state.success}
              className="mt-5 rounded-xl bg-brand-strong px-6 py-3 text-sm font-black text-white transition hover:bg-brand-deep disabled:cursor-not-allowed disabled:opacity-40"
            >
              {pending
                ? "Publicando..."
                : state.success
                  ? "Publicado"
                  : "Confirmar publicación"}
            </button>
          </form>
        </div>
      )}

      {state.message && (
        <p
          role="status"
          aria-live="polite"
          className={`mt-3 text-sm ${
            state.success ? "text-success" : "text-danger"
          }`}
        >
          {state.message}
        </p>
      )}
    </div>
  );
}
