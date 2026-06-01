import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  listReminders,
  createReminder,
  completeReminder,
  deleteReminder,
} from "@/lib/crm.functions";
import { listContacts } from "@/lib/contacts.functions";
import { listStaleLeads } from "@/lib/ai-suggestions.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { Bell, Check, Trash2, Plus, Snowflake, MessageSquare } from "lucide-react";

const remOpts = queryOptions({ queryKey: ["reminders"], queryFn: () => listReminders() });
const contactsOpts = queryOptions({ queryKey: ["contacts"], queryFn: () => listContacts() });
const staleOpts = queryOptions({ queryKey: ["stale-leads"], queryFn: () => listStaleLeads(), refetchInterval: 60000 });

export const Route = createFileRoute("/_authenticated/reminders")({
  head: () => ({ meta: [{ title: "Reminders — Inboxly" }] }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(remOpts),
      context.queryClient.ensureQueryData(contactsOpts),
    ]),
  component: RemindersPage,
});

function RemindersPage() {
  const { data } = useSuspenseQuery(remOpts);
  const { data: c } = useSuspenseQuery(contactsOpts);
  const qc = useQueryClient();
  const doneFn = useServerFn(completeReminder);
  const delFn = useServerFn(deleteReminder);

  useEffect(() => {
    const ch = supabase
      .channel("reminders-rt")
      .on("postgres_changes", { event: "*", schema: "public", table: "lead_reminders" },
        () => qc.invalidateQueries({ queryKey: ["reminders"] }))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [qc]);

  const now = Date.now();
  const overdue = data.reminders.filter(
    (r: any) => r.status === "pending" && new Date(r.due_at).getTime() < now,
  );
  const upcoming = data.reminders.filter(
    (r: any) => r.status === "pending" && new Date(r.due_at).getTime() >= now,
  );
  const done = data.reminders.filter((r: any) => r.status === "done");

  const handle = async (fn: any, id: string, msg: string) => {
    try {
      await fn({ data: { id } });
      qc.invalidateQueries({ queryKey: ["reminders"] });
      toast.success(msg);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <header className="shrink-0 flex items-center justify-between border-b border-border bg-card px-6 py-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Follow-up Reminders</h1>
          <p className="text-sm text-muted-foreground">
            {overdue.length} overdue · {upcoming.length} upcoming
          </p>
        </div>
        <NewReminderDialog contacts={c.contacts} />
      </header>

      <Tabs defaultValue="reminders" className="flex min-h-0 flex-1 flex-col">
        <div className="shrink-0 border-b border-border bg-card px-6">
          <TabsList className="bg-transparent">
            <TabsTrigger value="reminders" className="gap-2">
              <Bell className="h-3.5 w-3.5" /> Reminders
            </TabsTrigger>
            <TabsTrigger value="stale" className="gap-2">
              <Snowflake className="h-3.5 w-3.5" /> Stale leads
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="reminders" className="scrollbar-thin min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-6 pb-24 m-0">
          <Section
            title="Overdue"
            tone="destructive"
            items={overdue}
            onDone={(id: string) => handle(doneFn, id, "Marked done")}
            onDel={(id: string) => handle(delFn, id, "Deleted")}
          />
          <Section
            title="Upcoming"
            tone="primary"
            items={upcoming}
            onDone={(id: string) => handle(doneFn, id, "Marked done")}
            onDel={(id: string) => handle(delFn, id, "Deleted")}
          />
          <Section
            title="Completed"
            tone="muted"
            items={done}
            onDel={(id: string) => handle(delFn, id, "Deleted")}
          />
        </TabsContent>

        <TabsContent value="stale" className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain p-6 pb-24 m-0">
          <StaleLeadsPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function StaleLeadsPanel() {
  const staleQ = useQuery(staleOpts);
  const contacts = staleQ.data?.contacts ?? [];
  return (
    <div className="rounded-xl border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border p-4">
        <Snowflake className="h-4 w-4 text-primary" />
        <h2 className="font-display text-lg font-semibold">Leads with no contact in 48h+</h2>
        <Badge variant="secondary">{contacts.length}</Badge>
      </div>
      {staleQ.isLoading ? (
        <div className="p-6 text-sm text-muted-foreground">Loading…</div>
      ) : contacts.length === 0 ? (
        <div className="p-6 text-sm text-muted-foreground">No stale leads — everyone has been touched recently. 🎉</div>
      ) : (
        <ul className="divide-y divide-border">
          {contacts.map((c: any) => (
            <li key={c.id} className="flex items-center gap-3 p-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium truncate">{c.name || c.phone}</span>
                  <Badge variant="outline" className="capitalize text-[10px] h-4">{c.lead_stage}</Badge>
                  {c.qualification && (
                    <Badge variant="outline" className="capitalize text-[10px] h-4">{c.qualification}</Badge>
                  )}
                  {typeof c.lead_score === "number" && c.lead_score > 0 && (
                    <Badge variant="secondary" className="text-[10px] h-4">score {c.lead_score}</Badge>
                  )}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  Last contacted{" "}
                  {c.last_contacted_at
                    ? new Date(c.last_contacted_at).toLocaleString()
                    : "never"}
                </div>
              </div>
              <Link to="/contacts" search={{ q: c.phone } as any}>
                <Button size="sm" variant="outline">
                  <MessageSquare className="h-3 w-3 mr-1" /> Open
                </Button>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}


function Section({ title, tone, items, onDone, onDel }: any) {
  if (items.length === 0) return null;
  return (
    <div className="rounded-xl border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border p-4">
        <Bell
          className={`h-4 w-4 ${tone === "destructive" ? "text-destructive" : tone === "primary" ? "text-primary" : "text-muted-foreground"}`}
        />
        <h2 className="font-display text-lg font-semibold">{title}</h2>
        <Badge variant="secondary">{items.length}</Badge>
      </div>
      <ul className="divide-y divide-border">
        {items.map((r: any) => (
          <li key={r.id} className="flex items-center gap-3 p-4">
            <div className="flex-1">
              <div className="font-medium">{r.title}</div>
              <div className="text-xs text-muted-foreground">
                {r.contacts?.name || r.contacts?.phone || "—"} · Due{" "}
                {new Date(r.due_at).toLocaleString()}
              </div>
              {r.note && <div className="mt-1 text-sm text-muted-foreground">{r.note}</div>}
            </div>
            {onDone && (
              <Button size="sm" variant="outline" onClick={() => onDone(r.id)}>
                <Check className="h-3 w-3" />
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => onDel(r.id)}>
              <Trash2 className="h-3 w-3" />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NewReminderDialog({ contacts }: { contacts: any[] }) {
  const [open, setOpen] = useState(false);
  const [contactId, setContactId] = useState("");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [due, setDue] = useState("");
  const fn = useServerFn(createReminder);
  const qc = useQueryClient();
  const save = async () => {
    if (!contactId || !title || !due) {
      toast.error("Contact, title and due date required");
      return;
    }
    try {
      await fn({
        data: {
          contact_id: contactId,
          title,
          note: note || null,
          due_at: new Date(due).toISOString(),
        },
      });
      qc.invalidateQueries({ queryKey: ["reminders"] });
      toast.success("Reminder created");
      setOpen(false);
      setTitle("");
      setNote("");
      setDue("");
      setContactId("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="gradient-brand border-0 text-white">
          <Plus className="mr-1 h-4 w-4" />
          New reminder
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New follow-up reminder</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Contact</Label>
            <Select value={contactId} onValueChange={setContactId}>
              <SelectTrigger>
                <SelectValue placeholder="Select contact" />
              </SelectTrigger>
              <SelectContent>
                {contacts.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name || c.phone}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Title</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Call back about pricing"
            />
          </div>
          <div>
            <Label>Due</Label>
            <Input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
          </div>
          <div>
            <Label>Note (optional)</Label>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
          </div>
          <Button onClick={save} className="w-full gradient-brand border-0 text-white">
            Create
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
