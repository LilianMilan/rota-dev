import { supabaseAdmin } from "./_supabase.js";
import { getVerifiedEmail } from "./_auth.js";

const LIFETIME = { is_pro: true, plan_type: "lifetime" };

/**
 * Libera o Pro vitalício. Se o cadastro não chegou a ser salvo no banco, cria
 * a partir do Clerk.
 *
 * Devolve false quando não há pra quem liberar (tentar de novo não resolve).
 * Lança erro em falhas temporárias (banco ou Clerk fora do ar).
 */
export async function grantLifetime(clerkId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("users")
    .update(LIFETIME)
    .eq("clerk_id", clerkId)
    .select("id");
  if (error) throw new Error(error.message);
  if (data.length > 0) return true;

  let email: string | null;
  try {
    email = await getVerifiedEmail(clerkId);
  } catch (err) {
    // Conta não existe (mais) no Clerk.
    if ((err as { status?: number } | null)?.status === 404) return false;
    throw err;
  }
  if (!email) return false;

  const { error: upsertError } = await supabaseAdmin
    .from("users")
    .upsert({ clerk_id: clerkId, email, ...LIFETIME }, { onConflict: "clerk_id" });
  // 23505 = e-mail já pertence a outro cadastro; precisa de análise manual.
  if (upsertError?.code === "23505") return false;
  if (upsertError) throw new Error(upsertError.message);
  return true;
}
