"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { useRouter, useSearchParams } from "next/navigation";
import { messageForErrorParam, resolveLoginOutcome } from "@/lib/admin-login.mjs";

const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

export default function AdminLoginPage() {
  return (
    <Suspense fallback={<AdminLogin errorParam={null} />}>
      <AdminLoginWithParams />
    </Suspense>
  );
}

function AdminLoginWithParams() {
  return <AdminLogin errorParam={useSearchParams().get("error")} />;
}

function AdminLogin({ errorParam }: { errorParam: string | null }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [paramDismissed, setParamDismissed] = useState(false);
  const shownError = error || (paramDismissed ? "" : messageForErrorParam(errorParam));

  // El servidor redirige aquí con ?error=unauthorized cuando la sesión es
  // válida pero la cuenta no está en admin_users. Se cierra solo la sesión
  // de este navegador para poder entrar con otra cuenta y se libera el botón.
  useEffect(() => {
    if (errorParam !== "unauthorized") return;
    let active = true;
    supabase.auth.signOut({ scope: "local" }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [errorParam]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setParamDismissed(true);

    try {
      const { data, error: loginError } =
        await supabase.auth.signInWithPassword({
          email,
          password,
        });

      // Comprobación anticipada solo para informar; /admin vuelve a exigir
      // la pertenencia en el servidor y RLS limita la lectura a la propia fila.
      const membership = loginError || !data.user
        ? null
        : await supabase
            .from("admin_users")
            .select("user_id")
            .eq("user_id", data.user.id)
            .maybeSingle();

      const outcome = resolveLoginOutcome({
        loginError: loginError ?? (data.user ? null : "sin usuario"),
        membership,
      });

      if (outcome.kind !== "ok") {
        if (outcome.signOut) await supabase.auth.signOut({ scope: "local" });
        setError(outcome.message);
        setLoading(false);
        return;
      }

      router.replace("/admin");
      router.refresh();
    } catch {
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
      setError(resolveLoginOutcome({ membership: null }).message);
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-[75vh] items-center justify-center px-6 py-16">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#181720] p-8 shadow-2xl">
        <div className="mb-8 text-center">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-purple-400">
            RadarRisas
          </p>
          <h1 className="mt-3 text-3xl font-black text-white">
            Administración
          </h1>
          <p className="mt-3 text-sm text-zinc-400">
            Ingresa con tu cuenta autorizada.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label htmlFor="email" className="mb-2 block text-sm text-zinc-300">
              Correo electrónico
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#0d0d15] px-4 py-3 text-white outline-none focus:border-purple-400"
            />
          </div>

          <div>
            <label htmlFor="password" className="mb-2 block text-sm text-zinc-300">
              Contraseña
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#0d0d15] px-4 py-3 text-white outline-none focus:border-purple-400"
            />
          </div>

          {shownError && (
            <p role="alert" className="text-sm text-red-400">
              {shownError}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-purple-400 px-5 py-3 font-bold text-purple-950 transition hover:bg-purple-300 disabled:opacity-50"
          >
            {loading ? "Ingresando..." : "Iniciar sesión"}
          </button>
        </form>
      </div>
    </main>
  );
}
