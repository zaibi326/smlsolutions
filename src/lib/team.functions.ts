import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { getRequestHeader } from "@tanstack/react-start/server";

async function getSupabaseAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

const ROLES = ["admin", "manager", "sales", "support", "member"] as const;

// user_roles is platform-wide: an "admin" there can read every workspace. A team
// role must therefore never become a platform admin, nor remove one.
async function mirrorTeamRole(userId: string, role: Database["public"]["Enums"]["app_role"]) {
  const supabaseAdmin = await getSupabaseAdmin();
  await supabaseAdmin.from("user_roles").delete().eq("user_id", userId).neq("role", "admin");
  if (role !== "admin") await supabaseAdmin.from("user_roles").insert({ user_id: userId, role });
}

function originFromRequest(): string {
  const origin = getRequestHeader("origin") || getRequestHeader("referer") || "";
  if (origin) {
    try { return new URL(origin).origin; } catch { /* ignore */ }
  }
  // fallback to published URL
  return "https://smlsolutions.lovable.app";
}

export const listTeam = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const supabaseAdmin = await getSupabaseAdmin();
    // Members where current user is the workspace owner
    const [{ data: members }, { data: invites }, { data: myMemberships }] = await Promise.all([
      supabaseAdmin.from("team_members").select("id, role, created_at, member_user_id")
        .eq("workspace_owner_id", userId).order("created_at", { ascending: false }),
      supabaseAdmin.from("team_invites")
        .select("id, email, role, status, expires_at, created_at, token")
        .eq("workspace_owner_id", userId).order("created_at", { ascending: false }).limit(50),
      supabaseAdmin.from("team_members").select("workspace_owner_id, role, created_at")
        .eq("member_user_id", userId),
    ]);

    // Enrich members with email/display_name from auth + profiles
    const memberIds = (members ?? []).map((m) => m.member_user_id);
    let memberDetails: Record<string, { email?: string; display_name?: string }> = {};
    if (memberIds.length > 0) {
      const { data: profiles } = await supabaseAdmin.from("profiles")
        .select("id, display_name").in("id", memberIds);
      const profMap = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));
      // get emails via admin auth API (one call per id — acceptable for small teams)
      await Promise.all(memberIds.map(async (id) => {
        try {
          const { data } = await supabaseAdmin.auth.admin.getUserById(id);
          memberDetails[id] = { email: data.user?.email ?? "", display_name: profMap.get(id) ?? undefined };
        } catch {
          memberDetails[id] = { display_name: profMap.get(id) ?? undefined };
        }
      }));
    }

    return {
      members: (members ?? []).map((m) => ({ ...m, ...memberDetails[m.member_user_id] })),
      invites: invites ?? [],
      myMemberships: myMemberships ?? [],
    };
  });

export const inviteMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    email: z.string().email().max(255).transform((s) => s.trim().toLowerCase()),
    role: z.enum(ROLES).default("sales"),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const supabaseAdmin = await getSupabaseAdmin();

    // Revoke any old pending invites for the same email + workspace
    await supabaseAdmin.from("team_invites").update({ status: "revoked" })
      .eq("workspace_owner_id", userId)
      .eq("email", data.email)
      .eq("status", "pending");

    const { data: invite, error } = await supabaseAdmin.from("team_invites").insert({
      workspace_owner_id: userId,
      email: data.email,
      role: data.role,
      invited_by: userId,
    }).select("id, token, email, role").single();
    if (error) throw new Error(error.message);

    const origin = originFromRequest();
    const acceptUrl = `${origin}/accept-invite?token=${invite.token}`;

    // Send magic link / signup email via Supabase Admin (works for new + existing users)
    try {
      // For existing users: send magic link
      // For new users: send invite email
      const { data: existing } = await supabaseAdmin.auth.admin.listUsers();
      const userExists = existing?.users?.some((u) => u.email?.toLowerCase() === data.email);

      if (userExists) {
        await supabaseAdmin.auth.admin.generateLink({
          type: "magiclink",
          email: data.email,
          options: { redirectTo: acceptUrl },
        });
        // Supabase will email the magic link automatically (if SMTP is configured)
      } else {
        await supabaseAdmin.auth.admin.inviteUserByEmail(data.email, {
          redirectTo: acceptUrl,
          data: { invite_token: invite.token, invite_role: data.role },
        });
      }
    } catch (e) {
      // Don't fail the invite if email send fails — admin can copy the link
      console.error("[team] invite email failed:", e);
    }

    return { ok: true, invite_id: invite.id, accept_url: acceptUrl };
  });

export const revokeInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await getSupabaseAdmin();
    const { error } = await supabaseAdmin.from("team_invites")
      .update({ status: "revoked" })
      .eq("id", data.id)
      .eq("workspace_owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const removeMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ member_user_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await getSupabaseAdmin();
    const { data: gone, error } = await supabaseAdmin.from("team_members").delete()
      .eq("workspace_owner_id", context.userId)
      .eq("member_user_id", data.member_user_id).select("id");
    if (error) throw new Error(error.message);
    if (!gone?.length) throw new Error("This person is not in your team");
    await mirrorTeamRole(data.member_user_id, "member");
    return { ok: true };
  });

export const updateMemberRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    member_user_id: z.string().uuid(),
    role: z.enum(ROLES),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await getSupabaseAdmin();
    const { data: changed, error } = await supabaseAdmin.from("team_members")
      .update({ role: data.role })
      .eq("workspace_owner_id", context.userId)
      .eq("member_user_id", data.member_user_id).select("id");
    if (error) throw new Error(error.message);
    if (!changed?.length) throw new Error("This person is not in your team");
    await mirrorTeamRole(data.member_user_id, data.role);
    return { ok: true };
  });

// Accept an invite — called from /accept-invite route after the user signs in
export const acceptInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ token: z.string().min(20).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const supabaseAdmin = await getSupabaseAdmin();
    // Look up the user's email
    const { data: userInfo } = await supabaseAdmin.auth.admin.getUserById(userId);
    const userEmail = userInfo.user?.email?.toLowerCase();
    if (!userEmail) throw new Error("Could not determine your email");

    const { data: invite, error } = await supabaseAdmin.from("team_invites")
      .select("*").eq("token", data.token).maybeSingle();
    if (error) throw new Error(error.message);
    if (!invite) throw new Error("Invite not found or expired");
    if (invite.status !== "pending") throw new Error(`Invite is ${invite.status}`);
    if (new Date(invite.expires_at) < new Date()) {
      await supabaseAdmin.from("team_invites").update({ status: "expired" }).eq("id", invite.id);
      throw new Error("This invite has expired");
    }
    if (invite.email.toLowerCase() !== userEmail) {
      throw new Error(`This invite was sent to ${invite.email}. Please sign in with that email.`);
    }

    // Create membership (idempotent via UNIQUE)
    await supabaseAdmin.from("team_members").upsert({
      workspace_owner_id: invite.workspace_owner_id,
      member_user_id: userId,
      role: invite.role,
    }, { onConflict: "workspace_owner_id,member_user_id" });

    await mirrorTeamRole(userId, invite.role);

    await supabaseAdmin.from("team_invites").update({
      status: "accepted",
      accepted_by: userId,
      accepted_at: new Date().toISOString(),
    }).eq("id", invite.id);

    return { ok: true, workspace_owner_id: invite.workspace_owner_id, role: invite.role };
  });

// Public lookup of invite metadata (so accept page can render before login)
export const getInviteInfo = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ token: z.string().min(20).max(100) }).parse(d))
  .handler(async ({ data }) => {
    const supabaseAdmin = await getSupabaseAdmin();
    const { data: invite } = await supabaseAdmin.from("team_invites")
      .select("email, role, status, expires_at, workspace_owner_id")
      .eq("token", data.token).maybeSingle();
    if (!invite) return { invite: null, inviter_name: null };
    const { data: prof } = await supabaseAdmin.from("profiles")
      .select("display_name").eq("id", invite.workspace_owner_id).maybeSingle();
    return { invite, inviter_name: prof?.display_name ?? null };
  });

// Agent performance for the analytics dashboard
export const getAgentPerformance = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const supabaseAdmin = await getSupabaseAdmin();
    const since = new Date(Date.now() - 30 * 86400000).toISOString();

    const { data: members } = await supabaseAdmin.from("team_members")
      .select("member_user_id, role").eq("workspace_owner_id", userId);

    const agentIds = [userId, ...(((members ?? []) as any[]).map((m: any) => m.member_user_id))];

    // For each agent count: contacts they're assigned, messages they sent as 'user', deals won
    const stats = await Promise.all(agentIds.map(async (agentId) => {
      const [{ count: assigned }, { count: replies }, { count: won }, profile] = await Promise.all([
        supabaseAdmin.from("contacts").select("*", { count: "exact", head: true })
          .eq("owner_id", userId).eq("assigned_agent", agentId),
        supabaseAdmin.from("messages").select("*", { count: "exact", head: true })
          .eq("owner_id", userId).eq("sender", "user").gte("created_at", since),
        supabaseAdmin.from("contacts").select("*", { count: "exact", head: true })
          .eq("owner_id", userId).eq("assigned_agent", agentId).eq("lead_stage", "won"),
        supabaseAdmin.auth.admin.getUserById(agentId).catch(() => null),
      ]);
      return {
        agent_id: agentId,
        name: profile?.data.user?.email ?? agentId.slice(0, 6),
        is_owner: agentId === userId,
        role: agentId === userId ? "admin" : ((members ?? []) as any[]).find((m: any) => m.member_user_id === agentId)?.role ?? "member",
        assigned_leads: assigned ?? 0,
        replies_sent: agentId === userId ? (replies ?? 0) : 0, // replies are owner-scoped; per-agent tracking needs message.sender_user_id (future)
        deals_won: won ?? 0,
      };
    }));

    return { agents: stats };
  });

// Phase E: workspace activity audit feed
export const listActivity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const supabaseAdmin = await getSupabaseAdmin();
    const { data } = await supabaseAdmin
      .from("lead_activities")
      .select("id, activity_type, description, metadata, created_at, contact_id")
      .eq("owner_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(50);
    return { activities: data ?? [] };
  });
