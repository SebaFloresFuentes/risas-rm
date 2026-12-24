
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Suspense } from "react";
import CandidateImportForm from "./CandidateImportForm";

type PageProps = {
  searchParams: Promise<{
    importResult?: string;
    inserted?: string;
    skipped?: string;
  }>;
};


async function ImportDashboard({
    searchParams,
  }: PageProps) {
  await connection();

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/admin/login");
  }

  const { data: admin } = await supabase
    .from("admin_users")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!admin) {
    redirect("/admin");
  }

  const params = await searchParams;

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-6 py-16 text-foreground">
      <a
        href="/admin"
        className="text-sm text-brand-soft hover:underline"
      >
        ← Volver al panel
      </a>

      <h1 className="mt-8 text-3xl font-bold">
        Importación de espectáculos
      </h1>

      <p className="mt-4 text-muted">
        Comprueba duplicados e importa nuevos espectáculos
        como candidatos pendientes de revisión.
      </p>



  <CandidateImportForm />


    {params.importResult && (
      <div
        role="status"
        className="mt-6 rounded-xl border border-line bg-tint p-4 text-sm"
      >
        {params.importResult === "empty"
          ? "No hay candidatos nuevos para importar."
          : params.importResult === "completed"
          ? `Importación finalizada. Insertados: ${params.inserted ?? 0}. Omitidos: ${params.skipped ?? 0}.`
          : params.importResult === "too_many"
          ? "Se permiten como máximo 20 candidatos."
          : params.importResult === "invalid"
          ? "El servidor rechazó el JSON por datos inválidos."
          : "No se pudo completar la importación. Revisa los registros del servidor."}
      </div>
    )}


    </main>
  );
}

export default function ImportPage({
    searchParams,
  }: PageProps) {
    return (
      <Suspense
        fallback={
          <main className="mx-auto min-h-screen max-w-3xl px-6 py-16 text-foreground">
            <p className="text-muted">
              Cargando panel de importación...
            </p>
          </main>
        }
      >
        <ImportDashboard searchParams={searchParams} />
      </Suspense>
    );
  }
