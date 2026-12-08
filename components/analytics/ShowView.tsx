"use client";

import { useEffect } from "react";
import { showViewParams } from "@/lib/analytics.mjs";
import { trackShowView } from "./consent";
import { useConsent } from "./Analytics";

type ShowViewProps = {
  id: string;
  comedian: string;
  show: string;
  venue: string;
};

/** Registra `view_show` una vez por ficha cuando hay consentimiento. */
export default function ShowView({ id, comedian, show, venue }: ShowViewProps) {
  const granted = useConsent() === "granted";
  useEffect(() => {
    if (!granted) return;
    trackShowView(showViewParams({ id, comedian, show, venue }));
  }, [granted, id, comedian, show, venue]);
  return null;
}
