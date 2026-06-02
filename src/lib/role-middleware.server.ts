// Server-side RBAC middleware. Composes with `requireSupabaseAuth` and enforces
// that the authenticated user holds at least one of the allowed roles.
// Use on sensitive mutations (team admin, prompts, settings, project approval)
// so client-side hiding is backed by a server-side check.
import { createMiddleware } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type AppRole = "admin" | "manager" | "sales" | "support" | "member";

async function getUserRoles(userId: string): Promise<AppRole[]> {
  const { data } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  const roles = (data ?? []).map((r: any) => r.role as AppRole);
  // Workspace owners with no row default to admin (matches getMyRole behaviour).
  return roles.length ? roles : ["admin"];
}

/**
 * Returns a middleware that throws Unauthorized unless the caller has one of
 * the allowed roles. Usage:
 *   .middleware([requireRole(["admin", "manager"])])
 */
export function requireRole(allowed: AppRole[]) {
  return createMiddleware({ type: "function" })
    .middleware([requireSupabaseAuth])
    .server(async ({ next, context }) => {
      const roles = await getUserRoles(context.userId);
      const ok = roles.some((r) => allowed.includes(r));
      if (!ok) {
        throw new Error(
          `Forbidden: requires role ${allowed.join(" or ")} (have: ${roles.join(", ") || "none"})`,
        );
      }
      return next({ context: { ...context, roles } });
    });
}

/** Convenience: admin-only. */
export const requireAdmin = requireRole(["admin"]);
/** Convenience: admin or manager. */
export const requireManager = requireRole(["admin", "manager"]);
