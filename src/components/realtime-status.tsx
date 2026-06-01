import { Wifi, WifiOff } from "lucide-react";
import { cn } from "@/lib/utils";

export function RealtimeStatus({ connected, className }: { connected: boolean; className?: string }) {
  return (
    <span
      title={connected ? "Live updates connected" : "Reconnecting to live updates…"}
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium",
        connected
          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
          : "bg-destructive/10 text-destructive animate-pulse",
        className,
      )}
    >
      {connected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
      {connected ? "Live" : "Offline"}
    </span>
  );
}
