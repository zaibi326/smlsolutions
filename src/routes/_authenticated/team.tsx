import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import {
  listTeam, inviteMember, revokeInvite, removeMember, updateMemberRole, listActivity,
} from "@/lib/team.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UserPlus, Trash2, Copy, Mail, Shield, CheckCircle2, Clock, XCircle, Activity } from "lucide-react";
import { toast } from "sonner";

const opts = queryOptions({ queryKey: ["team"], queryFn: () => listTeam() });
const activityOpts = queryOptions({ queryKey: ["team-activity"], queryFn: () => listActivity() });

export const Route = createFileRoute("/_authenticated/team")({
  head: () => ({ meta: [{ title: "Team — SML Solutions" }] }),
  loader: ({ context }) => Promise.all([
    context.queryClient.ensureQueryData(opts),
    context.queryClient.ensureQueryData(activityOpts),
  ]),
  component: TeamPage,
});

const ROLE_OPTIONS = [
  { value: "admin", label: "Admin", desc: "Full access" },
  { value: "manager", label: "Manager", desc: "Analytics + all leads" },
  { value: "sales", label: "Sales", desc: "Assigned leads + inbox" },
  { value: "support", label: "Support", desc: "Inbox + knowledge base" },
];

function roleBadge(role: string) {
  const map: Record<string, string> = {
    admin: "bg-primary/15 text-primary border-primary/30",
    manager: "bg-amber-500/15 text-amber-700 border-amber-500/30",
    sales: "bg-emerald-500/15 text-emerald-700 border-emerald-500/30",
    support: "bg-sky-500/15 text-sky-700 border-sky-500/30",
    member: "bg-muted text-muted-foreground border-border",
  };
  return <Badge variant="outline" className={map[role] ?? map.member}>{role}</Badge>;
}

function TeamPage() {
  const { data } = useSuspenseQuery(opts);
  const { data: actData } = useSuspenseQuery(activityOpts);
  const qc = useQueryClient();
  const invite = useServerFn(inviteMember);
  const revoke = useServerFn(revokeInvite);
  const remove = useServerFn(removeMember);
  const updateRole = useServerFn(updateMemberRole);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState("sales");
  const [busy, setBusy] = useState(false);

  const onInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    try {
      const res = await invite({ data: { email: email.trim(), role: role as any } });
      toast.success("Invite sent — magic link emailed", {
        description: "Share the link below if email doesn't arrive.",
        action: { label: "Copy link", onClick: () => navigator.clipboard.writeText(res.accept_url) },
      });
      setEmail("");
      qc.invalidateQueries({ queryKey: ["team"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Invite failed");
    } finally { setBusy(false); }
  };

  const copyLink = (token: string) => {
    const url = `${window.location.origin}/accept-invite?token=${token}`;
    navigator.clipboard.writeText(url);
    toast.success("Invite link copied");
  };

  return (
    <div className="h-full overflow-auto p-6">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold">Team</h1>
          <p className="text-sm text-muted-foreground">Invite teammates and assign roles. Each role has scoped permissions.</p>
        </div>
      </div>

      {/* Invite form */}
      <Card className="mb-6 p-5">
        <div className="mb-3 flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-primary" />
          <h2 className="font-display text-base font-semibold">Invite a teammate</h2>
        </div>
        <form onSubmit={onInvite} className="grid gap-3 sm:grid-cols-[1fr_180px_auto]">
          <div>
            <Label htmlFor="email" className="sr-only">Email</Label>
            <Input id="email" type="email" required placeholder="teammate@company.com"
              value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="role" className="sr-only">Role</Label>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {ROLE_OPTIONS.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    <div><div className="font-medium">{r.label}</div><div className="text-xs text-muted-foreground">{r.desc}</div></div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={busy} className="gradient-brand border-0 text-white">
            <Mail className="mr-2 h-4 w-4" />{busy ? "Sending…" : "Send invite"}
          </Button>
        </form>
        <p className="mt-3 text-xs text-muted-foreground">
          Invitee gets a magic link email. Link is valid for 7 days. They sign in with that email to join your workspace.
        </p>
      </Card>

      {/* Members */}
      <Card className="mb-6 p-5">
        <div className="mb-3 flex items-center gap-2">
          <Shield className="h-4 w-4 text-primary" />
          <h2 className="font-display text-base font-semibold">Members ({data.members.length})</h2>
        </div>
        {data.members.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No teammates yet — invite your first one above.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Member</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.members.map((m: any) => (
                <TableRow key={m.id}>
                  <TableCell>
                    <div className="font-medium">{m.display_name || m.email || m.member_user_id.slice(0, 8)}</div>
                    {m.email && <div className="text-xs text-muted-foreground">{m.email}</div>}
                  </TableCell>
                  <TableCell>
                    <Select value={m.role} onValueChange={async (newRole) => {
                      try {
                        await updateRole({ data: { member_user_id: m.member_user_id, role: newRole as any } });
                        qc.invalidateQueries({ queryKey: ["team"] });
                        toast.success("Role updated");
                      } catch (e) { toast.error(e instanceof Error ? e.message : "Update failed"); }
                    }}>
                      <SelectTrigger className="h-7 w-32 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {ROLE_OPTIONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {new Date(m.created_at).toLocaleDateString()}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="ghost" onClick={async () => {
                      if (!confirm(`Remove ${m.email || "this member"} from the workspace?`)) return;
                      try {
                        await remove({ data: { member_user_id: m.member_user_id } });
                        qc.invalidateQueries({ queryKey: ["team"] });
                        toast.success("Member removed");
                      } catch (e) { toast.error(e instanceof Error ? e.message : "Remove failed"); }
                    }}><Trash2 className="h-4 w-4" /></Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* Invites */}
      <Card className="p-5">
        <div className="mb-3 flex items-center gap-2">
          <Clock className="h-4 w-4 text-primary" />
          <h2 className="font-display text-base font-semibold">Pending invites ({data.invites.filter((i: any) => i.status === "pending").length})</h2>
        </div>
        {data.invites.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No invites yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.invites.map((i: any) => (
                <TableRow key={i.id}>
                  <TableCell className="font-medium">{i.email}</TableCell>
                  <TableCell>{roleBadge(i.role)}</TableCell>
                  <TableCell>
                    {i.status === "pending" && <Badge variant="outline" className="bg-amber-500/15 text-amber-700 border-amber-500/30"><Clock className="mr-1 h-3 w-3" />Pending</Badge>}
                    {i.status === "accepted" && <Badge variant="outline" className="bg-emerald-500/15 text-emerald-700 border-emerald-500/30"><CheckCircle2 className="mr-1 h-3 w-3" />Accepted</Badge>}
                    {i.status === "revoked" && <Badge variant="outline" className="bg-muted text-muted-foreground"><XCircle className="mr-1 h-3 w-3" />Revoked</Badge>}
                    {i.status === "expired" && <Badge variant="outline" className="bg-muted text-muted-foreground">Expired</Badge>}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{new Date(i.expires_at).toLocaleDateString()}</TableCell>
                  <TableCell className="text-right">
                    {i.status === "pending" && (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => copyLink(i.token)} title="Copy invite link">
                          <Copy className="h-4 w-4" />
                        </Button>
                        <Button size="sm" variant="ghost" onClick={async () => {
                          if (!confirm("Revoke this invite?")) return;
                          await revoke({ data: { id: i.id } });
                          qc.invalidateQueries({ queryKey: ["team"] });
                          toast.success("Invite revoked");
                        }}><Trash2 className="h-4 w-4" /></Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* My memberships */}
      {data.myMemberships.length > 0 && (
        <Card className="mt-6 p-5">
          <h2 className="mb-3 font-display text-base font-semibold">Workspaces you belong to</h2>
          <div className="space-y-2 text-sm">
            {data.myMemberships.map((m: any, idx: number) => (
              <div key={idx} className="flex items-center justify-between rounded-md border border-border bg-muted/30 p-3">
                <span className="font-mono text-xs">{m.workspace_owner_id.slice(0, 12)}…</span>
                {roleBadge(m.role)}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Activity audit log */}
      <Card className="mt-6 p-5">
        <div className="mb-3 flex items-center gap-2">
          <Activity className="h-4 w-4 text-primary" />
          <h2 className="font-display text-base font-semibold">Recent activity</h2>
        </div>
        {actData.activities.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No activity yet.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {actData.activities.map((a: any) => (
              <li key={a.id} className="flex items-start justify-between gap-3 rounded-md border border-border bg-muted/30 p-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-[10px]">{a.activity_type}</Badge>
                  </div>
                  <div className="mt-1 truncate text-muted-foreground">{a.description || "—"}</div>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {new Date(a.created_at).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
