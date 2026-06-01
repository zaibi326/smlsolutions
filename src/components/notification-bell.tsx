import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { Bell, Check, CheckCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { listNotifications, markNotificationRead, markAllNotificationsRead } from "@/lib/notifications.functions";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const TYPE_ICON: Record<string, string> = {
  hot_lead: "🔥",
  new_lead: "✨",
  appointment_booked: "📅",
  appointment_missed: "⚠️",
  reminder_overdue: "⏰",
  workflow_failed: "❗",
  escalation: "🚨",
  system: "ℹ️",
};

function timeAgo(iso: string): string {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export function NotificationBell() {
  const fetchList = useServerFn(listNotifications);
  const markOne = useServerFn(markNotificationRead);
  const markAll = useServerFn(markAllNotificationsRead);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const q = useQuery({
    queryKey: ["notifications"],
    queryFn: () => fetchList(),
    refetchInterval: 30_000,
  });

  useEffect(() => {
    const channel = supabase
      .channel("notifications-feed")
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, () => {
        qc.invalidateQueries({ queryKey: ["notifications"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [qc]);

  const items = q.data?.notifications ?? [];
  const unread = q.data?.unread ?? 0;

  const handleMarkOne = async (id: string) => {
    await markOne({ data: { id } });
    qc.invalidateQueries({ queryKey: ["notifications"] });
  };
  const handleMarkAll = async () => {
    await markAll();
    qc.invalidateQueries({ queryKey: ["notifications"] });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative">
          <Bell className="h-5 w-5" />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <div className="text-sm font-semibold">Notifications</div>
          {unread > 0 && (
            <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={handleMarkAll}>
              <CheckCheck className="h-3 w-3" /> Mark all read
            </Button>
          )}
        </div>
        <div className="max-h-96 overflow-y-auto">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted-foreground">No notifications yet</div>
          ) : (
            items.map((n: any) => (
              <div
                key={n.id}
                className={cn(
                  "group flex gap-2 border-b px-3 py-2.5 text-sm last:border-0",
                  !n.read_at && "bg-primary/5",
                )}
              >
                <div className="text-base leading-tight">{TYPE_ICON[n.type] ?? "•"}</div>
                <div className="min-w-0 flex-1">
                  {n.link ? (
                    <Link to={n.link} onClick={() => { setOpen(false); if (!n.read_at) handleMarkOne(n.id); }} className="block font-medium hover:underline">
                      {n.title}
                    </Link>
                  ) : (
                    <div className="font-medium">{n.title}</div>
                  )}
                  {n.body && <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{n.body}</div>}
                  <div className="mt-1 text-[10px] uppercase tracking-wide text-muted-foreground">{timeAgo(n.created_at)} ago</div>
                </div>
                {!n.read_at && (
                  <button
                    title="Mark read"
                    className="opacity-0 transition group-hover:opacity-100"
                    onClick={() => handleMarkOne(n.id)}
                  >
                    <Check className="h-4 w-4 text-muted-foreground" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
