import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const ROLES = ["admin", "manager", "sales", "support", "member"] as const;

async function getSupabaseAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function assertAdmin(context: any) {
  const { data: roles, error } = await context.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId);
  if (error) throw new Error(error.message);
  if ((roles ?? []).length === 0) return; // legacy workspace owners default to admin
  if (!(roles ?? []).some((r: any) => r.role === "admin")) {
    throw new Error("Forbidden: admin access required");
  }
}

function displayNameFromUser(user: any) {
  return (
    user.user_metadata?.display_name ||
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    user.email?.split("@")[0] ||
    ""
  );
}

export const listAdminUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const supabaseAdmin = await getSupabaseAdmin();

    const { data: authData, error } = await supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });
    if (error) throw new Error(error.message);

    const users = authData.users ?? [];
    const ids = users.map((u) => u.id);

    const [{ data: profiles }, { data: roles }] = await Promise.all([
      ids.length
        ? supabaseAdmin.from("profiles").select("id, display_name, created_at").in("id", ids)
        : Promise.resolve({ data: [] as any[] }),
      ids.length
        ? supabaseAdmin.from("user_roles").select("user_id, role").in("user_id", ids)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    const profileMap = new Map((profiles ?? []).map((p: any) => [p.id, p]));
    const roleMap = new Map((roles ?? []).map((r: any) => [r.user_id, r.role]));

    return {
      users: users.map((user) => {
        const profile = profileMap.get(user.id);
        return {
          id: user.id,
          email: user.email ?? "",
          display_name: profile?.display_name || displayNameFromUser(user),
          role: roleMap.get(user.id) ?? "member",
          created_at: user.created_at,
          last_sign_in_at: user.last_sign_in_at,
          email_confirmed_at: user.email_confirmed_at,
          is_current_user: user.id === context.userId,
        };
      }),
    };
  });

export const createAdminUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    email: z.string().email().max(255).transform((s) => s.trim().toLowerCase()),
    display_name: z.string().max(120).optional().default(""),
    password: z.string().min(6).max(128),
    role: z.enum(ROLES).default("member"),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const supabaseAdmin = await getSupabaseAdmin();
    const displayName = data.display_name.trim() || data.email.split("@")[0];

    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: { display_name: displayName },
    });
    if (error) throw new Error(error.message);
    const userId = created.user?.id;
    if (!userId) throw new Error("User was not created");

    await supabaseAdmin.from("profiles").upsert({ id: userId, display_name: displayName });
    await supabaseAdmin.from("user_roles").delete().eq("user_id", userId);
    await supabaseAdmin.from("user_roles").insert({ user_id: userId, role: data.role });

    return { ok: true, user_id: userId };
  });

export const updateAdminUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    user_id: z.string().uuid(),
    email: z.string().email().max(255).optional(),
    display_name: z.string().max(120).optional().default(""),
    password: z.string().min(6).max(128).optional().or(z.literal("")),
    role: z.enum(ROLES),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    if (data.user_id === context.userId && data.role !== "admin") {
      throw new Error("You cannot remove your own admin role");
    }

    const supabaseAdmin = await getSupabaseAdmin();
    const displayName = data.display_name.trim();
    const attrs: Record<string, any> = {
      user_metadata: { display_name: displayName },
    };
    if (data.email) attrs.email = data.email.trim().toLowerCase();
    if (data.password) attrs.password = data.password;

    const { error } = await supabaseAdmin.auth.admin.updateUserById(data.user_id, attrs);
    if (error) throw new Error(error.message);

    await supabaseAdmin.from("profiles").upsert({ id: data.user_id, display_name: displayName });
    await supabaseAdmin.from("user_roles").delete().eq("user_id", data.user_id);
    await supabaseAdmin.from("user_roles").insert({ user_id: data.user_id, role: data.role });

    return { ok: true };
  });

export const deleteAdminUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ user_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    if (data.user_id === context.userId) throw new Error("You cannot delete your own account here");

    const supabaseAdmin = await getSupabaseAdmin();
    await supabaseAdmin.from("team_members").delete().or(`workspace_owner_id.eq.${data.user_id},member_user_id.eq.${data.user_id}`);
    await supabaseAdmin.from("user_roles").delete().eq("user_id", data.user_id);
    await supabaseAdmin.from("profiles").delete().eq("id", data.user_id);
    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.user_id);
    if (error) throw new Error(error.message);

    return { ok: true };
  });