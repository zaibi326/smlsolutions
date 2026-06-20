// List workspaces the current user belongs to (own + memberships).
// The "active workspace" is persisted client-side in localStorage for now;
// future server fns can read this via a request header to scope queries.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function getSupabaseAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export type Workspace = {
  owner_id: string;
  name: string;
  role: string;
  is_owner: boolean;
};

export const listMyWorkspaces = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const supabaseAdmin = await getSupabaseAdmin();

    // Own workspace
    const ownPromise = supabaseAdmin
      .from("profiles")
      .select("id, display_name")
      .eq("id", userId)
      .maybeSingle();

    // Workspaces where I'm a member
    const membersPromise = supabaseAdmin
      .from("team_members")
      .select("workspace_owner_id, role")
      .eq("member_user_id", userId);

    const [{ data: me }, { data: memberships }] = await Promise.all([
      ownPromise,
      membersPromise,
    ]);

    const out: Workspace[] = [];
    out.push({
      owner_id: userId,
      name: me?.display_name ? `${me.display_name}'s workspace` : "My workspace",
      role: "admin",
      is_owner: true,
    });

    const ownerIds = (memberships ?? []).map((m) => m.workspace_owner_id);
    let ownerProfiles: Record<string, string> = {};
    if (ownerIds.length > 0) {
      const { data: profs } = await supabaseAdmin
        .from("profiles")
        .select("id, display_name")
        .in("id", ownerIds);
      ownerProfiles = Object.fromEntries(
        (profs ?? []).map((p) => [p.id, p.display_name ?? ""]),
      );
      // Get emails for any missing display names
      await Promise.all(
        ownerIds.map(async (id) => {
          if (!ownerProfiles[id]) {
            try {
              const { data } = await supabaseAdmin.auth.admin.getUserById(id);
              ownerProfiles[id] = data.user?.email ?? id.slice(0, 8);
            } catch {
              ownerProfiles[id] = id.slice(0, 8);
            }
          }
        }),
      );
    }

    for (const m of memberships ?? []) {
      out.push({
        owner_id: m.workspace_owner_id,
        name: `${ownerProfiles[m.workspace_owner_id] ?? "Workspace"} (shared)`,
        role: m.role as string,
        is_owner: false,
      });
    }

    return { workspaces: out };
  });
