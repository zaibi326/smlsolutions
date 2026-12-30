import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Calendar, Plus, Trash2, ExternalLink, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import {
  getCalendarSettings, saveCalendarSettings,
  listAppointments, saveAppointment, deleteAppointment,
} from "@/lib/calendar.functions";

export const Route = createFileRoute("/_authenticated/appointments")({
  head: () => ({ meta: [{ title: "Appointments — SML Solutions" }] }),
  ssr: false,
  component: AppointmentsPage,
});

const STATUS_COLOR: Record<string, string> = {
  requested: "bg-amber-500/15 text-amber-600 border-amber-500/30",
  confirmed: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30",
  completed: "bg-blue-500/15 text-blue-600 border-blue-500/30",
  cancelled: "bg-muted text-muted-foreground",
  no_show: "bg-destructive/15 text-destructive border-destructive/30",
};

function AppointmentsPage() {
  const getCal = useServerFn(getCalendarSettings);
  const saveCal = useServerFn(saveCalendarSettings);
  const listAppt = useServerFn(listAppointments);
  const saveAppt = useServerFn(saveAppointment);
  const delAppt = useServerFn(deleteAppointment);

  const [cal, setCal] = useState<any>({
    provider: "calendly", booking_url: "", slot_minutes: 30,
    booking_instructions: "", ask_for_fields: "name,email,phone,preferred_time", auto_offer: true,
  });
  const [appts, setAppts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<any | null>(null);
  const [open, setOpen] = useState(false);

  const OUTCOMES = ["won", "lost", "needs_follow_up", "rescheduled", "no_decision"] as const;

  const load = async () => {
    setLoading(true);
    try {
      const [{ settings }, { appointments }] = await Promise.all([getCal(), listAppt()]);
      if (settings) setCal({ ...cal, ...settings });
      setAppts(appointments);
    } catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const persistCal = async () => {
    try {
      await saveCal({ data: {
        provider: cal.provider, booking_url: cal.booking_url || "",
        slot_minutes: Number(cal.slot_minutes) || 30,
        booking_instructions: cal.booking_instructions || "",
        ask_for_fields: cal.ask_for_fields || "name,email,phone,preferred_time",
        auto_offer: !!cal.auto_offer,
      }});
      toast.success("Calendar settings saved");
    } catch (e: any) { toast.error(e.message); }
  };

  const openNew = () => {
    setEditing({
      customer_name: "", customer_email: "", customer_phone: "",
      title: "", notes: "", scheduled_at: "", duration_minutes: 30,
      status: "requested", source: "manual", external_url: "",
    });
    setOpen(true);
  };

  const persistAppt = async () => {
    try {
      const payload: any = { ...editing };
      payload.duration_minutes = Number(payload.duration_minutes) || 30;
      if (payload.scheduled_at) payload.scheduled_at = new Date(payload.scheduled_at).toISOString();
      await saveAppt({ data: payload });
      toast.success(editing.id ? "Appointment updated" : "Appointment created");
      setOpen(false); setEditing(null); load();
    } catch (e: any) { toast.error(e.message); }
  };

  const remove = async (id: string) => {
    if (!confirm("Delete this appointment?")) return;
    try { await delAppt({ data: { id } }); toast.success("Deleted"); load(); }
    catch (e: any) { toast.error(e.message); }
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold flex items-center gap-2">
            <Calendar className="h-6 w-6" /> Appointments
          </h1>
          <p className="text-sm text-muted-foreground">Connect a booking link and track meetings the Agent books for you.</p>
        </div>
        <Button onClick={openNew}><Plus className="h-4 w-4 mr-2" />New appointment</Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Booking link</CardTitle>
          <CardDescription>The Agent shares this link whenever a customer asks for a meeting or demo.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div>
            <Label>Provider</Label>
            <Select value={cal.provider} onValueChange={(v) => setCal({ ...cal, provider: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="calendly">Calendly</SelectItem>
                <SelectItem value="cal.com">Cal.com</SelectItem>
                <SelectItem value="google">Google Calendar (link)</SelectItem>
                <SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Slot length (minutes)</Label>
            <Input type="number" value={cal.slot_minutes} onChange={(e) => setCal({ ...cal, slot_minutes: e.target.value })} />
          </div>
          <div className="md:col-span-2">
            <Label>Booking URL</Label>
            <Input placeholder="https://calendly.com/your-handle/30min" value={cal.booking_url ?? ""} onChange={(e) => setCal({ ...cal, booking_url: e.target.value })} />
          </div>
          <div className="md:col-span-2">
            <Label>Fields to ask before booking (comma-separated)</Label>
            <Input value={cal.ask_for_fields} onChange={(e) => setCal({ ...cal, ask_for_fields: e.target.value })} />
          </div>
          <div className="md:col-span-2">
            <Label>Extra booking instructions for the Agent</Label>
            <Textarea rows={3} value={cal.booking_instructions ?? ""} onChange={(e) => setCal({ ...cal, booking_instructions: e.target.value })}
              placeholder="e.g. only book Mon-Fri 10am-5pm, confirm timezone, mention $99 consult fee..." />
          </div>
          <div className="md:col-span-2 flex items-center justify-between rounded-md border border-border p-3">
            <div>
              <div className="font-medium text-sm">Auto-offer booking link</div>
              <div className="text-xs text-muted-foreground">Agent will proactively share the link when a meeting intent is detected.</div>
            </div>
            <Switch checked={!!cal.auto_offer} onCheckedChange={(v) => setCal({ ...cal, auto_offer: v })} />
          </div>
          <div className="md:col-span-2 flex justify-end">
            <Button onClick={persistCal}><Save className="h-4 w-4 mr-2" />Save settings</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>All appointments</CardTitle>
          <CardDescription>{loading ? "Loading…" : `${appts.length} record${appts.length === 1 ? "" : "s"}`}</CardDescription>
        </CardHeader>
        <CardContent>
          {appts.length === 0 && !loading && (
            <div className="text-sm text-muted-foreground text-center py-10">No appointments yet. Click "New appointment" to add one manually.</div>
          )}
          <div className="space-y-2">
            {appts.map((a) => (
              <div key={a.id} className="flex items-start justify-between rounded-md border border-border p-3 hover:bg-accent/30">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="font-medium text-sm truncate">{a.customer_name || a.customer_phone || a.customer_email || "Unknown"}</div>
                    <Badge variant="outline" className={STATUS_COLOR[a.status] || ""}>{a.status}</Badge>
                    <span className="text-xs text-muted-foreground">{a.source}</span>
                    {a.outcome && <Badge variant="secondary" className="text-[10px] capitalize">{a.outcome.replace(/_/g, " ")}</Badge>}
                    {a.followup_sent_at && <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-600">↻ follow-up sent</Badge>}
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {a.scheduled_at ? new Date(a.scheduled_at).toLocaleString() : "No time set"} · {a.duration_minutes} min
                  </div>
                  {a.title && <div className="text-sm mt-1">{a.title}</div>}
                  {a.notes && <div className="text-xs text-muted-foreground mt-1 line-clamp-2">{a.notes}</div>}
                </div>
                <div className="flex items-center gap-1">
                  {a.external_url && (
                    <a href={a.external_url} target="_blank" rel="noreferrer" className="p-2 rounded hover:bg-accent" title="Open">
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  )}
                  <button onClick={() => { setEditing(a); setOpen(true); }} className="text-xs px-2 py-1 rounded hover:bg-accent">Edit</button>
                  <button onClick={() => remove(a.id)} className="p-2 rounded hover:bg-destructive/10 text-destructive" title="Delete">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setEditing(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{editing?.id ? "Edit appointment" : "New appointment"}</DialogTitle></DialogHeader>
          {editing && (
            <div className="grid gap-3">
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Name</Label><Input value={editing.customer_name ?? ""} onChange={(e) => setEditing({ ...editing, customer_name: e.target.value })} /></div>
                <div><Label>Phone</Label><Input value={editing.customer_phone ?? ""} onChange={(e) => setEditing({ ...editing, customer_phone: e.target.value })} /></div>
              </div>
              <div><Label>Email</Label><Input type="email" value={editing.customer_email ?? ""} onChange={(e) => setEditing({ ...editing, customer_email: e.target.value })} /></div>
              <div><Label>Title</Label><Input value={editing.title ?? ""} onChange={(e) => setEditing({ ...editing, title: e.target.value })} placeholder="Demo call, consultation..." /></div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Date & time</Label>
                  <Input type="datetime-local" value={editing.scheduled_at ? new Date(editing.scheduled_at).toISOString().slice(0, 16) : ""}
                    onChange={(e) => setEditing({ ...editing, scheduled_at: e.target.value })} />
                </div>
                <div><Label>Duration (min)</Label><Input type="number" value={editing.duration_minutes} onChange={(e) => setEditing({ ...editing, duration_minutes: e.target.value })} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Status</Label>
                  <Select value={editing.status} onValueChange={(v) => setEditing({ ...editing, status: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {["requested","confirmed","completed","cancelled","no_show"].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div><Label>External URL</Label><Input value={editing.external_url ?? ""} onChange={(e) => setEditing({ ...editing, external_url: e.target.value })} placeholder="Calendly event link" /></div>
              </div>
              {editing.status === "completed" && (
                <div className="rounded-md border border-border bg-secondary/30 p-3 space-y-3">
                  <div className="text-xs font-semibold uppercase text-muted-foreground">Meeting outcome</div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Outcome</Label>
                      <Select value={editing.outcome ?? ""} onValueChange={(v) => setEditing({ ...editing, outcome: v })}>
                        <SelectTrigger><SelectValue placeholder="Select outcome" /></SelectTrigger>
                        <SelectContent>
                          {OUTCOMES.map((o) => <SelectItem key={o} value={o}>{o.replace(/_/g, " ")}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div>
                    <Label>Outcome notes</Label>
                    <Textarea rows={2} value={editing.outcome_notes ?? ""} onChange={(e) => setEditing({ ...editing, outcome_notes: e.target.value })} placeholder="Next steps, deal size, blockers..." />
                  </div>
                </div>
              )}
              <div><Label>Notes</Label><Textarea rows={3} value={editing.notes ?? ""} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} /></div>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={persistAppt}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
