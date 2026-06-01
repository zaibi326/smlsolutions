import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { getContactTimeline } from "@/lib/timeline.functions";
import { ChannelBadge } from "@/components/channel-badge";
import {
  MessageSquare, ArrowDownLeft, ArrowUpRight, Bell, Calendar,
  FolderKanban, Zap, Activity,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";

const ICONS: Record<string, any> = {
  message_in: ArrowDownLeft,
  message_out: ArrowUpRight,
  activity: Activity,
  reminder: Bell,
  appointment: Calendar,
  project: FolderKanban,
  workflow_run: Zap,
};

const COLORS: Record<string, string> = {
  message_in: "text-blue-500",
  message_out: "text-emerald-500",
  activity: "text-muted-foreground",
  reminder: "text-amber-500",
  appointment: "text-purple-500",
  project: "text-indigo-500",
  workflow_run: "text-pink-500",
};

interface Props {
  contactId: string | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

export function ContactTimelineSheet({ contactId, open, onOpenChange }: Props) {
  const fetchTimeline = useServerFn(getContactTimeline);
  const { data, isLoading } = useQuery({
    queryKey: ["contact-timeline", contactId],
    queryFn: () => fetchTimeline({ data: { contactId: contactId!, limit: 150 } }),
    enabled: !!contactId && open,
    staleTime: 15_000,
  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-xl flex flex-col p-0">
        <SheetHeader className="px-6 py-4 border-b">
          <SheetTitle className="flex items-center gap-2">
            {data?.contact?.name || data?.contact?.phone || "Contact"}
            {data?.contact?.channel && <ChannelBadge channel={data.contact.channel} />}
          </SheetTitle>
          <SheetDescription className="flex flex-wrap gap-3 text-xs">
            {data?.contact?.phone && <span>{data.contact.phone}</span>}
            {data?.contact?.email && <span>{data.contact.email}</span>}
            {data?.contact?.lead_stage && (
              <Badge variant="secondary" className="text-[10px]">{data.contact.lead_stage}</Badge>
            )}
            {data?.contact?.lead_priority && data.contact.lead_priority !== "normal" && (
              <Badge variant="outline" className="text-[10px] uppercase">{data.contact.lead_priority}</Badge>
            )}
          </SheetDescription>
        </SheetHeader>

        {data?.stats && (
          <div className="grid grid-cols-5 gap-2 px-6 py-3 border-b bg-muted/30 text-center text-xs">
            <Stat label="Msgs" value={data.stats.messages} />
            <Stat label="Acts" value={data.stats.activities} />
            <Stat label="Reminds" value={data.stats.reminders} />
            <Stat label="Appts" value={data.stats.appointments} />
            <Stat label="Projs" value={data.stats.projects} />
          </div>
        )}

        <ScrollArea className="flex-1">
          <div className="px-6 py-4 space-y-3">
            {isLoading && Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
            {!isLoading && (data?.items?.length ?? 0) === 0 && (
              <div className="text-sm text-muted-foreground text-center py-12">No activity yet for this contact.</div>
            )}
            {data?.items?.map((it) => {
              const Icon = ICONS[it.kind] ?? MessageSquare;
              return (
                <div key={it.id} className="flex gap-3 group">
                  <div className={`mt-0.5 flex-shrink-0 rounded-full bg-muted p-1.5 ${COLORS[it.kind] ?? ""}`}>
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="font-medium text-sm capitalize">{it.title.replace(/_/g, " ")}</span>
                      <span className="text-[10px] text-muted-foreground">
                        {formatDistanceToNow(new Date(it.at), { addSuffix: true })}
                      </span>
                    </div>
                    {it.body && <p className="text-xs text-muted-foreground mt-0.5 break-words">{it.body}</p>}
                  </div>
                </div>
              );
            })}
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="font-semibold text-sm">{value}</div>
      <div className="text-[10px] text-muted-foreground uppercase tracking-wide">{label}</div>
    </div>
  );
}
