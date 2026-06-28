import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { getTeamSchedule } from "@/lib/manager.functions";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CalendarDays, ChevronLeft, ChevronRight, Loader2, Video, MapPin, User } from "lucide-react";

function startOfMonth(d: Date) { return new Date(d.getFullYear(), d.getMonth(), 1); }
function addMonths(d: Date, n: number) { return new Date(d.getFullYear(), d.getMonth() + n, 1); }
function ymd(d: Date) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }

const STATUS_COLOR: Record<string, string> = {
  confirmed: "bg-emerald-500",
  requested: "bg-amber-500",
  completed: "bg-slate-400",
};

export function TeamScheduleCalendar() {
  const fn = useServerFn(getTeamSchedule);
  const [cursor, setCursor] = useState(() => startOfMonth(new Date()));
  const [selected, setSelected] = useState<string>(() => ymd(new Date()));

  const q = useQuery({
    queryKey: ["team-schedule", 60],
    queryFn: () => fn({ data: { days: 60 } }),
    refetchInterval: 60_000,
  });

  const byDay = useMemo(() => {
    const m: Record<string, any[]> = {};
    for (const a of q.data?.items ?? []) {
      const key = ymd(new Date(a.scheduled_at));
      (m[key] ||= []).push(a);
    }
    return m;
  }, [q.data]);

  const grid = useMemo(() => {
    const first = startOfMonth(cursor);
    const startWeekday = first.getDay(); // 0=Sun
    const daysInMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
    const cells: { date: Date | null; key: string }[] = [];
    for (let i = 0; i < startWeekday; i++) cells.push({ date: null, key: `b${i}` });
    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(cursor.getFullYear(), cursor.getMonth(), d);
      cells.push({ date, key: ymd(date) });
    }
    while (cells.length % 7 !== 0) cells.push({ date: null, key: `e${cells.length}` });
    return cells;
  }, [cursor]);

  const selectedItems = byDay[selected] ?? [];
  const today = ymd(new Date());
  const monthLabel = cursor.toLocaleString(undefined, { month: "long", year: "numeric" });

  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-display text-base font-semibold flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-blue-500" /> Meeting schedule
          {q.data?.isManager && <Badge variant="secondary" className="text-[10px]">Team view</Badge>}
        </h2>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => setCursor(addMonths(cursor, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-[120px] text-center text-sm font-medium">{monthLabel}</div>
          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => setCursor(addMonths(cursor, 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="outline" className="ml-2 h-7 text-xs" onClick={() => { const n = new Date(); setCursor(startOfMonth(n)); setSelected(ymd(n)); }}>
            Today
          </Button>
        </div>
      </div>

      {q.isLoading ? (
        <div className="py-10 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
          {/* Calendar grid */}
          <div>
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {["S","M","T","W","T","F","S"].map((d, i) => <div key={i} className="py-1">{d}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {grid.map((c) => {
                if (!c.date) return <div key={c.key} className="aspect-square" />;
                const k = c.key;
                const items = byDay[k] ?? [];
                const isSel = k === selected;
                const isToday = k === today;
                return (
                  <button
                    key={k}
                    onClick={() => setSelected(k)}
                    className={`aspect-square rounded-md border p-1 text-left transition-colors ${
                      isSel ? "border-primary bg-primary/10" : isToday ? "border-primary/40 bg-muted" : "border-border hover:bg-muted"
                    }`}
                  >
                    <div className={`text-xs ${isToday ? "font-bold text-primary" : ""}`}>{c.date.getDate()}</div>
                    {items.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-0.5">
                        {items.slice(0, 3).map((a) => (
                          <span key={a.id} className={`h-1.5 w-1.5 rounded-full ${STATUS_COLOR[a.status] ?? "bg-blue-500"}`} />
                        ))}
                        {items.length > 3 && <span className="text-[9px] text-muted-foreground">+{items.length - 3}</span>}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-3 text-[10px] text-muted-foreground">
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Confirmed</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" /> Requested</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-slate-400" /> Completed</span>
            </div>
          </div>

          {/* Day detail */}
          <div>
            <div className="mb-2 text-sm font-semibold">
              {new Date(selected).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}
              <span className="ml-2 text-xs text-muted-foreground">{selectedItems.length} meeting{selectedItems.length === 1 ? "" : "s"}</span>
            </div>
            {selectedItems.length === 0 ? (
              <p className="text-sm text-muted-foreground">No meetings scheduled.</p>
            ) : (
              <ul className="space-y-2 max-h-[320px] overflow-auto pr-1">
                {selectedItems.map((a) => {
                  const dt = new Date(a.scheduled_at);
                  const time = dt.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
                  return (
                    <li key={a.id} className="rounded-md border border-border bg-background p-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{a.title || "Meeting"}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {time}{a.duration_min ? ` • ${a.duration_min}m` : ""} • {a.customer_name || "—"}
                          </div>
                        </div>
                        <Badge
                          variant={a.status === "confirmed" ? "default" : a.status === "requested" ? "secondary" : "outline"}
                          className="text-[10px] capitalize"
                        >
                          {a.status}
                        </Badge>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                        {a.assigned_agent_name && (
                          <span className="flex items-center gap-1"><User className="h-3 w-3" />{a.assigned_agent_name}</span>
                        )}
                        {a.location && (
                          <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{a.location}</span>
                        )}
                        {a.external_url && (
                          <a href={a.external_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-primary hover:underline">
                            <Video className="h-3 w-3" /> Join link
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
