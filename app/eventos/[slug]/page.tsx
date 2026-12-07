import { Suspense } from "react";
import { connection } from "next/server";
import EventPageClient from "./EventPageClient";

type PageProps = {
  params: Promise<{ slug: string }>;
};

// La ficha (y su generateMetadata) depende de la hora actual y de datos sin
// caché: se resuelve en cada petición a propósito. Este marcador lo declara
// explícitamente, como exige Cache Components para generateMetadata.
async function Connection() {
  await connection();
  return null;
}

export default function EventPage({ params }: PageProps) {
  return (
    <>
      <EventPageClient params={params} />
      <Suspense fallback={null}>
        <Connection />
      </Suspense>
    </>
  );
}
