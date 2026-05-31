// Current user identity + role lookup, used by client to gate UI by permission.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type AppRole = "admin" | "manager" | "sales" | "support" | "member";

export const getMyRole = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const { data: roles } = await supabaseAdmin
      .from("user_roles").select("role").eq("user_id", userId);
    const list = (roles ?? []).map((r) => r.role as AppRole);
    // Highest privilege wins
    const order: AppRole[] = ["admin", "manager", "sales", "support", "member"];
    const top = order.find((r) => list.includes(r)) ?? "member";
    return { userId, roles: list, role: top };
  });
