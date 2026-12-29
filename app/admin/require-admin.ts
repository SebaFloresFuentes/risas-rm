import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function requireAdmin() {
  const supabase = await createClient();
  const { data: auth, error } = await supabase.auth.getClaims();
  if (error || !auth?.claims?.sub) redirect("/admin/login");
  const { data: admin, error: adminError } = await supabase.from("admin_users").select("user_id").eq("user_id", auth.claims.sub).maybeSingle();
  if (adminError || !admin) redirect("/admin/login?error=unauthorized");
  return supabase;
}
