"use client";

import type { ReactNode } from "react";
import { ticketClickParams } from "@/lib/analytics.mjs";
import { trackEvent } from "./consent";

type TicketLinkProps = {
  href: string;
  eventId: string;
  provider: string | null;
  placement: "card" | "event_page";
  className?: string;
  children: ReactNode;
};

/** Enlace a la ticketera que registra `ticket_click` (solo con consentimiento). */
export default function TicketLink({
  href,
  eventId,
  provider,
  placement,
  className,
  children,
}: TicketLinkProps) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      onClick={() =>
        trackEvent(
          "ticket_click",
          ticketClickParams({ eventId, provider, url: href, placement }),
        )
      }
    >
      {children}
    </a>
  );
}
