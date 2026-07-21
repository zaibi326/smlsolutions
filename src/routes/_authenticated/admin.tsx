import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { CheckCircle2, Edit, RefreshCw, ShieldCheck, Trash2, UserPlus, Users, XCircle, AlertCircle } from "lucide-react";
import {
  createAdminUser,
  deleteAdminUser,
  listAdminUsers,
  updateAdminUser,
} from "@/lib/admin-users.functions";
import { getWhatsAppCloudStatus } from "@/lib/whatsapp-status.functions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";

const usersOpts = queryOptions({ queryKey: ["admin-users"], queryFn: () => listAdminUsers() });
const waStatusOpts = queryOptions({
  queryKey: ["admin-wa-cloud-status"],
  queryFn: () => getWhatsAppCloudStatus(),
  staleTime: 30_000,
});

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({ meta: [{ title: "Admin Panel — SML Solutions" }] }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(usersOpts),
      context.queryClient.ensureQueryData(waStatusOpts),
    ]),
  component: AdminPanel,
});

const ROLE_OPTIONS = ["admin", "manager", "sales", "support", "member"] as const;

type FormState = {
  user_id?: string;
  email: string;
  display_name: string;
  password: string;
  role: (typeof ROLE_OPTIONS)[number];
};

const emptyForm: FormState = {
  email: "",
  display_name: "",
  password: "",
  role: "member",
};

function roleBadge(role: string) {
  return <Badge variant={role === "admin" ? "default" : "outline"}>{role}</Badge>;
}

function WaStatusPill({ status }: { status: string }) {
  if (status === "CONNECTED") {
    return (
      <Badge className="border-0 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
        <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> CONNECTED
      </Badge>
    );
  }
  if (status === "PENDING") {
    return (
      <Badge className="border-0 bg-amber-500/15 text-amber-600 dark:text-amber-400">
        <AlertCircle className="mr-1 h-3.5 w-3.5" /> PENDING
      </Badge>
    );
  }
  if (status === "NOT_CONFIGURED") {
    return <Badge variant="outline">Not configured</Badge>;
  }
  return (
    <Badge className="border-0 bg-destructive/15 text-destructive">
      <XCircle className="mr-1 h-3.5 w-3.5" /> ERROR
    </Badge>
  );
}

function StatField({ label, value, mono }: { label: string; value: string | null; mono?: boolean }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`mt-1 text-sm font-medium break-all ${mono ? "font-mono text-xs" : ""}`}>
        {value ?? "—"}
      </p>
    </div>
  );
}

function AdminPanel() {
  const { data } = useSuspenseQuery(usersOpts);
  const { data: waStatus } = useSuspenseQuery(waStatusOpts);
  const qc = useQueryClient();
  const createUser = useServerFn(createAdminUser);
  const updateUser = useServerFn(updateAdminUser);
  const deleteUser = useServerFn(deleteAdminUser);
  const refreshWa = useServerFn(getWhatsAppCloudStatus);
  const [waBusy, setWaBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);

  const editing = Boolean(form.user_id);

  const reset = () => {
    setForm(emptyForm);
    setOpen(false);
  };

  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-users"] });

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editing && form.user_id) {
        await updateUser({
          data: {
            user_id: form.user_id,
            email: form.email,
            display_name: form.display_name,
            password: form.password,
            role: form.role,
          },
        });
        toast.success("User updated");
      } else {
        await createUser({ data: form });
        toast.success("User created");
      }
      reset();
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (user: any) => {
    setForm({
      user_id: user.id,
      email: user.email,
      display_name: user.display_name ?? "",
      password: "",
      role: user.role ?? "member",
    });
    setOpen(true);
  };

  return (
    <div className="h-full overflow-auto p-6">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold">Admin Panel</h1>
          <p className="text-sm text-muted-foreground">
            Signup users yahan show honge; admin yahan se users add, edit aur delete kar sakta hai.
          </p>
        </div>
        <Button onClick={() => { setForm(emptyForm); setOpen(true); }} className="gradient-brand border-0 text-white">
          <UserPlus className="mr-2 h-4 w-4" /> Add user
        </Button>
      </div>

      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <Users className="h-5 w-5 text-primary" />
            <div>
              <p className="text-sm text-muted-foreground">Total users</p>
              <p className="font-display text-2xl font-semibold">{data.users.length}</p>
            </div>
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <div>
              <p className="text-sm text-muted-foreground">Admins</p>
              <p className="font-display text-2xl font-semibold">
                {data.users.filter((u: any) => u.role === "admin").length}
              </p>
            </div>
          </div>
        </Card>
        <Card className="p-5">
          <p className="text-sm text-muted-foreground">Email confirmation</p>
          <p className="mt-1 text-sm font-medium">Signup email verification enabled</p>
        </Card>
      </div>

      <Card className="mb-6 p-5">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold">WhatsApp Cloud API status</h2>
            <p className="text-xs text-muted-foreground">
              Live check against Meta Graph API for the configured phone number & WABA.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <WaStatusPill status={waStatus.status} />
            <Button
              size="sm"
              variant="outline"
              disabled={waBusy}
              onClick={async () => {
                setWaBusy(true);
                try {
                  await refreshWa();
                  await qc.invalidateQueries({ queryKey: ["admin-wa-cloud-status"] });
                  toast.success("Status refreshed");
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Refresh failed");
                } finally {
                  setWaBusy(false);
                }
              }}
            >
              <RefreshCw className={`mr-2 h-3.5 w-3.5 ${waBusy ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </div>

        {waStatus.status === "NOT_CONFIGURED" ? (
          <p className="text-sm text-muted-foreground">
            Meta WhatsApp Cloud credentials abhi set nahi hain. Settings → Communication → Meta WhatsApp Cloud mein token,
            Phone Number ID aur WABA ID daalein.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <StatField label="Display phone" value={waStatus.display_phone_number} />
            <StatField label="Verified name" value={waStatus.verified_name} />
            <StatField label="Phone Number ID" value={waStatus.phone_number_id} mono />
            <StatField label="WABA ID" value={waStatus.waba_id} mono />
            <StatField label="Code verification" value={waStatus.code_verification_status} />
            <StatField label="Quality rating" value={waStatus.quality_rating} />
            <StatField label="Platform" value={waStatus.platform_type} />
            <StatField
              label="Webhook (messages)"
              value={
                waStatus.webhook_subscribed === null
                  ? "unknown"
                  : waStatus.webhook_subscribed
                  ? "subscribed"
                  : "not subscribed"
              }
            />
            <StatField
              label="Last tested"
              value={waStatus.last_tested_at ? new Date(waStatus.last_tested_at).toLocaleString() : "never"}
            />
            <StatField
              label="Last inbound"
              value={waStatus.last_inbound_at ? new Date(waStatus.last_inbound_at).toLocaleString() : "none"}
            />
            {waStatus.last_error && (
              <div className="md:col-span-2 lg:col-span-3">
                <p className="text-xs text-muted-foreground">Last error</p>
                <p className="mt-1 whitespace-pre-wrap break-all rounded-md bg-destructive/10 p-2 text-xs text-destructive">
                  {waStatus.last_error}
                </p>
              </div>
            )}
          </div>
        )}
      </Card>



      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-base font-semibold">Users</h2>
          <span className="text-xs text-muted-foreground">Latest signups included</span>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Joined</TableHead>
              <TableHead>Last login</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.users.map((user: any) => (
              <TableRow key={user.id}>
                <TableCell>
                  <div className="font-medium">{user.display_name || user.email}</div>
                  {user.is_current_user && <div className="text-xs text-muted-foreground">Current admin</div>}
                </TableCell>
                <TableCell>{roleBadge(user.role)}</TableCell>
                <TableCell>
                  <div className="text-sm">{user.email}</div>
                  <div className="text-xs text-muted-foreground">
                    {user.email_confirmed_at ? "Verified" : "Not verified"}
                  </div>
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {new Date(user.created_at).toLocaleDateString()}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {user.last_sign_in_at ? new Date(user.last_sign_in_at).toLocaleDateString() : "Never"}
                </TableCell>
                <TableCell className="text-right">
                  <Button size="sm" variant="ghost" onClick={() => startEdit(user)}>
                    <Edit className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={user.is_current_user}
                    onClick={async () => {
                      if (!confirm(`Delete ${user.email}?`)) return;
                      try {
                        await deleteUser({ data: { user_id: user.id } });
                        toast.success("User deleted");
                        refresh();
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : "Delete failed");
                      }
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit user" : "Add user"}</DialogTitle>
            <DialogDescription>
              {editing ? "Update user email, name, password or role." : "Create a user directly from admin panel."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="grid gap-2">
              <Label>Email</Label>
              <Input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              />
            </div>
            <div className="grid gap-2">
              <Label>Name</Label>
              <Input
                value={form.display_name}
                onChange={(e) => setForm((f) => ({ ...f, display_name: e.target.value }))}
              />
            </div>
            <div className="grid gap-2">
              <Label>{editing ? "New password (optional)" : "Password"}</Label>
              <Input
                type="password"
                required={!editing}
                minLength={editing ? undefined : 6}
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              />
            </div>
            <div className="grid gap-2">
              <Label>Role</Label>
              <Select value={form.role} onValueChange={(role) => setForm((f) => ({ ...f, role: role as FormState["role"] }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ROLE_OPTIONS.map((role) => <SelectItem key={role} value={role}>{role}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={reset}>Cancel</Button>
              <Button type="submit" disabled={busy} className="gradient-brand border-0 text-white">
                {busy ? "Saving…" : "Save"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}